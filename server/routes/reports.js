import express from "express";
import LostReport from "../models/LostReport.js";
import Item from "../models/Item.js";
import auth, { memberAuth } from "../middleware/auth.js";
import { imageUpload, removeFile } from "../middleware/upload.js";
import { wrap, checkId, str, parseDob } from "../utils.js";
import { matchesForReport, reportsForItem } from "../match.js";
import { notifyAdmins } from "../notify.js";

const router = express.Router();

const STATUSES = ["open", "found", "closed"];
const ITEM_FIELDS = "title image images category description locationFound dateFound status createdAt";

// Available items, loaded once per request and matched in memory
const availableItems = () => Item.find({ status: "available" }).select(ITEM_FIELDS).lean();

const withMatches = (reports, items) =>
  reports.map((r) => ({ ...r, matches: r.status === "open" ? matchesForReport(r, items) : [] }));

// ===================== Students & faculty =====================

// Report a lost item. Multipart: title, category, description, locationLost, dateLost, image (optional)
router.post("/", memberAuth, imageUpload.single("image"), wrap(async (req, res) => {
  const image = req.file ? `/uploads/${req.file.filename}` : "";
  try {
    const b = req.body || {};
    const dateLost = parseDob(b.dateLost);
    if (!dateLost) {
      removeFile(image);
      return res.status(400).json({ message: "Enter the date you lost it (not in the future)" });
    }
    const { type, doc, ref } = req.member;
    const report = await LostReport.create({
      ownerType: type, ...ref, ownerName: doc.name, ownerId: doc.registerNo || doc.facultyId,
      title: b.title, category: b.category || undefined, description: b.description,
      locationLost: b.locationLost, dateLost, image,
    });
    // Tell them straight away if something already handed in looks like it
    const matches = matchesForReport(report.toObject(), await availableItems());
    await notifyAdmins({
      type: "new_report",
      title: `New lost report: "${report.title}"`,
      body: `${doc.name} (${report.ownerId}) lost it${report.locationLost ? ` at ${report.locationLost}` : ""}. ${matches.length ? `${matches.length} possible match(es) already.` : "No matches yet."}`,
    });
    res.status(201).json({ ...report.toObject(), matches });
  } catch (err) {
    removeFile(image);
    throw err;
  }
}));

// My reports (newest first), each open one with its possible matches
router.get("/mine", memberAuth, wrap(async (req, res) => {
  const [reports, items] = await Promise.all([
    LostReport.find(req.member.ref).sort({ createdAt: -1 }).lean(),
    availableItems(),
  ]);
  res.json(withMatches(reports, items));
}));

// "Not mine" — stop suggesting this item for this report. Body: { itemId }
router.post("/:id/dismiss", memberAuth, checkId, wrap(async (req, res) => {
  const itemId = str(req.body?.itemId, 30);
  if (!/^[0-9a-f]{24}$/i.test(itemId)) return res.status(400).json({ message: "Invalid item" });
  const report = await LostReport.findOneAndUpdate(
    { _id: req.params.id, ...req.member.ref },
    { $addToSet: { dismissed: itemId } },
    { new: true }
  );
  if (!report) return res.status(404).json({ message: "Report not found" });
  res.json({ message: "We won't suggest that item again" });
}));

// Close my report (found it elsewhere / no longer looking)
router.post("/:id/close", memberAuth, checkId, wrap(async (req, res) => {
  const report = await LostReport.findOneAndUpdate(
    { _id: req.params.id, ...req.member.ref, status: "open" },
    { status: "closed", closedAt: new Date() },
    { new: true }
  );
  if (!report) return res.status(409).json({ message: "Only your own open reports can be closed" });
  res.json(report);
}));

// ===================== Admin =====================

// All reports (?status=open|found|closed|all, default open) with owner details and matches
router.get("/", auth, wrap(async (req, res) => {
  const status = str(req.query.status) || "open";
  const filter = STATUSES.includes(status) ? { status } : {};
  const [reports, items] = await Promise.all([
    LostReport.find(filter)
      .populate({ path: "student", select: "registerNo name department year email phone active" })
      .populate({ path: "faculty", select: "facultyId name department designation email phone active" })
      .populate({ path: "foundItem", select: "title image category" })
      .sort({ createdAt: -1 })
      .lean(),
    availableItems(),
  ]);
  res.json(withMatches(reports, items));
}));

// Open reports that a found item may belong to ("possible owners")
router.get("/for-item/:id", auth, checkId, wrap(async (req, res) => {
  const item = await Item.findById(req.params.id).lean();
  if (!item) return res.status(404).json({ message: "Item not found" });
  const reports = await LostReport.find({ status: "open" })
    .populate({ path: "student", select: "registerNo name department year email phone" })
    .populate({ path: "faculty", select: "facultyId name department designation email phone" })
    .lean();
  res.json(reportsForItem(item, reports));
}));

export default router;
