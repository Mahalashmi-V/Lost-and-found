import express from "express";
import { audit } from "../audit.js";
import mongoose from "mongoose";
import Claim from "../models/Claim.js";
import Item from "../models/Item.js";
import Student from "../models/Student.js";
import Faculty from "../models/Faculty.js";
import LostReport from "../models/LostReport.js";
import { notifyMember, notifyAdmins, claimOwner } from "../notify.js";
import { getSettings } from "../models/Setting.js";
import { dueDate } from "./cleanup.js";
import auth, { memberAuth } from "../middleware/auth.js";
import { wrap, checkId, str } from "../utils.js";

const router = express.Router();

// Workflow:
//   student requests  -> claim "pending"
//   admin approves    -> claim "approved",  item "reserved"  (other pending claims rejected)
//   admin hands over  -> claim "collected", item "claimed"   (shown as "Returned")
//   admin rejects     -> claim "rejected"
//   student cancels a pending request / admin cancels an approval (no-show) -> claim "cancelled"

const STATUSES = ["pending", "approved", "collected", "rejected", "cancelled"];

// ===================== Student =====================

// Send a request for an available item. Body: { itemId, proof }
// Name, register number and contact details come from the student's account.
router.post("/", memberAuth, wrap(async (req, res) => {
  const { itemId, proof, reportId } = req.body || {};
  if (!mongoose.isValidObjectId(itemId)) return res.status(400).json({ message: "Invalid item" });

  const item = await Item.findById(itemId);
  if (!item) return res.status(404).json({ message: "Item not found" });
  if (item.status !== "available")
    return res.status(409).json({ message: "This item is no longer available to request" });

  const { type, doc, ref } = req.member;
  const existing = await Claim.findOne({ item: itemId, ...ref, status: "pending" });
  if (existing)
    return res.status(409).json({ message: "You already have a pending request for this item" });

  // Link to one of my own open lost reports, if the request came from a suggested match
  let report;
  if (reportId && mongoose.isValidObjectId(reportId))
    report = (await LostReport.exists({ _id: reportId, ...ref, status: "open" }))?._id;

  await Claim.create({
    item: itemId, claimantType: type, ...ref, report, name: doc.name,
    studentId: doc.registerNo || doc.facultyId,
    email: doc.email, phone: doc.phone, proof,
  });
  await notifyAdmins({
    type: "new_request",
    title: `New request for "${item.title}"`,
    body: `${doc.name} (${doc.registerNo || doc.facultyId}${type === "faculty" ? ", faculty" : ""}) says it's theirs.`,
  });
  res.status(201).json({
    message: "Request sent. The Admin Office will review it — follow it on your dashboard.",
  });
}));

// My own requests, newest first
router.get("/mine", memberAuth, wrap(async (req, res) => {
  const claims = await Claim.find(req.member.ref)
    .populate({ path: "item", select: "title image images category locationFound status" })
    .select("-email -phone")
    .sort({ createdAt: -1 });
  res.json(claims);
}));

// Withdraw my own pending request
router.post("/:id/cancel", memberAuth, checkId, wrap(async (req, res) => {
  const claim = await Claim.findOneAndUpdate(
    { _id: req.params.id, ...req.member.ref, status: "pending" },
    { status: "cancelled", cancelledAt: new Date(), cancelledBy: "student" },
    { new: true }
  );
  if (!claim) return res.status(409).json({ message: "Only your own pending requests can be cancelled" });
  res.json(claim);
}));

// ===================== Admin =====================

// Dashboard numbers
router.get("/stats", auth, wrap(async (req, res) => {
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const [itemCounts, claimCounts, returnedThisMonth, students, activeStudents, selfRegistered, faculty, activeFaculty, openReports] =
    await Promise.all([
      Item.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
      Claim.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
      Item.countDocuments({ status: "claimed", "claimedBy.claimedAt": { $gte: monthStart } }),
      Student.countDocuments(),
      Student.countDocuments({ active: true }),
      Student.countDocuments({ source: "self" }),
      Faculty.countDocuments(),
      Faculty.countDocuments({ active: true }),
      LostReport.countDocuments({ status: "open" }),
    ]);
  const { retentionDays } = await getSettings();
  const availableItems = await Item.find({ status: "available" }).select("dateFound createdAt keepUntil").lean();
  const overdue = availableItems.filter((i) => dueDate(i, retentionDays) <= Date.now()).length;
  const toObj = (rows, keys) => Object.fromEntries(keys.map((k) => [k, rows.find((r) => r._id === k)?.n || 0]));
  res.json({
    items: { ...toObj(itemCounts, ["available", "reserved", "claimed", "disposed"]), overdue },
    claims: toObj(claimCounts, STATUSES),
    returnedThisMonth,
    students: { total: students, active: activeStudents, selfRegistered },
    faculty: { total: faculty, active: activeFaculty },
    reports: { open: openReports },
  });
}));

// List claims (?status=pending|approved|collected|rejected|cancelled|all, default pending)
router.get("/", auth, wrap(async (req, res) => {
  const status = str(req.query.status) || "pending";
  const filter = STATUSES.includes(status) ? { status } : {};
  const oldestFirst = status === "pending" || status === "approved"; // work queues
  const claims = await Claim.find(filter)
    .populate({ path: "item", select: "+privateNotes" })
    .populate({ path: "student", select: "registerNo name department year email phone active avatar" })
    .populate({ path: "faculty", select: "facultyId name department designation email phone active avatar" })
    .sort({ [status === "approved" ? "reviewedAt" : "createdAt"]: oldestFirst ? 1 : -1 });
  res.json(claims);
}));

// Approve or reject a pending claim. Body: { action: "approve" | "reject", adminNote? }
router.patch("/:id", auth, checkId, wrap(async (req, res) => {
  const { action } = req.body || {};
  if (!["approve", "reject"].includes(action))
    return res.status(400).json({ message: "action must be approve or reject" });

  const claim = await Claim.findById(req.params.id);
  if (!claim) return res.status(404).json({ message: "Claim not found" });
  if (claim.status !== "pending")
    return res.status(409).json({ message: `Claim was already ${claim.status}` });

  const now = new Date();
  const adminNote = str(req.body.adminNote, 500);

  if (action === "reject") {
    Object.assign(claim, { status: "rejected", adminNote, reviewedAt: now });
    await claim.save();
    const it = await Item.findById(claim.item).select("title").lean();
    await notifyMember(claimOwner(claim), {
      type: "claim_rejected",
      title: `Your request for "${it?.title || "an item"}" was not approved`,
      body: adminNote || "Contact the Admin Office if you think this is a mistake.",
    });
    audit(req, "claim.reject", { targetType: "claim", targetId: claim._id, summary: `Rejected ${claim.name} (${claim.studentId})'s request for "${it?.title}"`, meta: { note: adminNote } });
    return res.json(claim);
  }

  // Approve -> reserve the item. Only succeeds if it's still available (guards against double approval).
  const item = await Item.findOneAndUpdate(
    { _id: claim.item, status: "available" },
    {
      status: "reserved",
      claimedBy: { name: claim.name, studentId: claim.studentId, email: claim.email, phone: claim.phone, reservedAt: now },
    },
    { new: true }
  );
  if (!item) return res.status(409).json({ message: "Item is no longer available" });

  Object.assign(claim, { status: "approved", adminNote, reviewedAt: now });
  await claim.save();

  await notifyMember(claimOwner(claim), {
    type: "claim_approved",
    title: `"${item.title}" is ready to collect`,
    body: "Your request was approved. Bring your ID card to the Admin Office to collect it." + (adminNote ? ` Note: ${adminNote}` : ""),
  });

  // Any other pending claims on this item are now moot
  const others = await Claim.find({ item: claim.item, status: "pending", _id: { $ne: claim._id } });
  await Claim.updateMany(
    { _id: { $in: others.map((o) => o._id) } },
    { status: "rejected", adminNote: "The item was approved for another student", reviewedAt: now }
  );
  for (const o of others)
    await notifyMember(claimOwner(o), {
      type: "claim_rejected",
      title: `Your request for "${item.title}" was not approved`,
      body: "The item was approved for someone else.",
    });
  audit(req, "claim.approve", { targetType: "claim", targetId: claim._id, summary: `Approved ${claim.name} (${claim.studentId})'s request for "${item.title}"`, meta: { autoRejected: others.length } });
  res.json(claim);
}));

// Hand the item over to the approved student. Body: { idVerified: true, note? }
router.post("/:id/handover", auth, checkId, wrap(async (req, res) => {
  if (req.body?.idVerified !== true)
    return res.status(400).json({ message: "Check the student's ID card before handing over" });

  const claim = await Claim.findById(req.params.id);
  if (!claim) return res.status(404).json({ message: "Claim not found" });
  if (claim.status !== "approved")
    return res.status(409).json({ message: `Only approved claims can be handed over (this one is ${claim.status})` });

  const now = new Date();
  const admin = req.user.username || "admin";
  const item = await Item.findOneAndUpdate(
    { _id: claim.item, status: "reserved" },
    {
      status: "claimed",
      "claimedBy.claimedAt": now,
      "claimedBy.handedOverBy": admin,
      "claimedBy.idVerified": true,
    },
    { new: true }
  );
  if (!item) return res.status(409).json({ message: "The item is not reserved for this claim any more" });

  Object.assign(claim, {
    status: "collected", handedOverAt: now, handedOverBy: admin, idVerified: true,
    handoverNote: str(req.body.note, 500),
  });
  await claim.save();
  if (claim.report)
    await LostReport.updateOne({ _id: claim.report, status: "open" }, { status: "found", foundItem: claim.item, closedAt: now });
  await notifyMember(claimOwner(claim), {
    type: "handed_over",
    title: `You collected "${item.title}"`,
    body: "Glad it's back with you! This request is now complete.",
  });
  audit(req, "claim.handover", { targetType: "claim", targetId: claim._id, summary: `Handed "${item.title}" to ${claim.name} (${claim.studentId}), ID checked` });
  res.json({ claim, item });
}));

// Cancel an approval (e.g. the student never came). The item becomes available again.
// Body: { note? }
router.post("/:id/cancel-approval", auth, checkId, wrap(async (req, res) => {
  const claim = await Claim.findOneAndUpdate(
    { _id: req.params.id, status: "approved" },
    {
      status: "cancelled", cancelledAt: new Date(), cancelledBy: "admin",
      adminNote: str(req.body?.note, 500) || "Approval cancelled by the Admin Office",
    },
    { new: true }
  );
  if (!claim) return res.status(409).json({ message: "Only approved claims can be cancelled" });
  await Item.updateOne({ _id: claim.item, status: "reserved" }, { status: "available", $unset: { claimedBy: 1 } });
  const it = await Item.findById(claim.item).select("title").lean();
  await notifyMember(claimOwner(claim), {
    type: "approval_cancelled",
    title: `Your approval for "${it?.title || "an item"}" was cancelled`,
    body: claim.adminNote,
  });
  audit(req, "claim.cancel_approval", { targetType: "claim", targetId: claim._id, summary: `Cancelled the approval for ${claim.name} (${claim.studentId}) on "${it?.title}"` });
  res.json(claim);
}));

export default router;
