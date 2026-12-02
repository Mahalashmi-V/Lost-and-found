import express from "express";
import multer from "multer";
import Faculty from "../models/Faculty.js";
import Claim from "../models/Claim.js";
import Item from "../models/Item.js";
import auth, { requireRecentAuth } from "../middleware/auth.js";
import { audit } from "../audit.js";
import { wrap, escapeRegex, checkId, str, parseCsv, parseDob } from "../utils.js";

const router = express.Router();
router.use(auth); // everything here is admin-only

const FIELDS = ["facultyId", "name", "department", "designation", "email", "phone"];

// ---------- List ----------
// ?q= (name / faculty ID / email / phone / department / designation), ?department=,
// ?source=admin|self, ?active=true|false, ?page=1&limit=50
router.get("/", wrap(async (req, res) => {
  const filter = {};
  const q = str(req.query.q);
  if (q) {
    const re = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ name: re }, { facultyId: re }, { email: re }, { phone: re }, { department: re }, { designation: re }];
  }
  const department = str(req.query.department, 60);
  if (department) filter.department = department;
  const source = str(req.query.source);
  if (["admin", "self"].includes(source)) filter.source = source;
  const active = str(req.query.active);
  if (active === "true" || active === "false") filter.active = active === "true";

  const limit = Math.min(Math.max(parseInt(req.query.limit) || 50, 1), 200);
  const page = Math.max(parseInt(req.query.page) || 1, 1);

  const [people, total] = await Promise.all([
    Faculty.find(filter).sort({ facultyId: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    Faculty.countDocuments(filter),
  ]);

  const counts = await Claim.aggregate([
    { $match: { faculty: { $in: people.map((p) => p._id) } } },
    { $group: { _id: "$faculty", total: { $sum: 1 }, pending: { $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] } } } },
  ]);
  const byId = Object.fromEntries(counts.map((c) => [String(c._id), c]));
  res.json({
    total, page, limit,
    faculty: people.map((p) => ({
      ...p,
      claims: byId[String(p._id)]?.total || 0,
      pendingClaims: byId[String(p._id)]?.pending || 0,
    })),
  });
}));

router.get("/departments", wrap(async (req, res) => {
  const list = await Faculty.distinct("department");
  res.json(list.filter(Boolean).sort());
}));

// ---------- One faculty member + their claims ----------
router.get("/:id", checkId, wrap(async (req, res) => {
  const person = await Faculty.findById(req.params.id).lean();
  if (!person) return res.status(404).json({ message: "Faculty member not found" });
  const claims = await Claim.find({ faculty: person._id })
    .populate({ path: "item", select: "title image category status" })
    .sort({ createdAt: -1 })
    .lean();
  res.json({ ...person, claimList: claims });
}));

// ---------- Add ----------
router.post("/", wrap(async (req, res) => {
  const b = req.body || {};
  const dob = parseDob(b.dob);
  if (!dob) return res.status(400).json({ message: "Enter a valid date of birth" });
  const data = Object.fromEntries(FIELDS.map((f) => [f, b[f]]));
  if (await Faculty.exists({ facultyId: str(b.facultyId, 30).toUpperCase() }))
    return res.status(409).json({ message: "A faculty member with this ID already exists" });
  const person = await Faculty.create({ ...data, dob, source: "admin" });
  audit(req, "faculty.create", { targetType: "faculty", targetId: person._id, summary: `Added faculty ${person.name} (${person.facultyId})` });
  res.status(201).json(person);
}));

// ---------- Edit ----------
router.put("/:id", checkId, wrap(async (req, res) => {
  const person = await Faculty.findById(req.params.id);
  if (!person) return res.status(404).json({ message: "Faculty member not found" });
  const b = req.body || {};
  for (const f of FIELDS) if (b[f] !== undefined) person[f] = b[f];
  if (b.dob !== undefined) {
    const dob = parseDob(b.dob);
    if (!dob) return res.status(400).json({ message: "Enter a valid date of birth" });
    person.dob = dob;
  }
  if (typeof b.active === "boolean") person.active = b.active;

  if (person.isModified("facultyId") && (await Faculty.exists({ facultyId: person.facultyId, _id: { $ne: person._id } })))
    return res.status(409).json({ message: "Another faculty member already has this ID" });

  const changed = person.modifiedPaths();
  await person.save();
  audit(req, "faculty.update", { targetType: "faculty", targetId: person._id,
    summary: changed.includes("active") ? `${person.active ? "Activated" : "Deactivated"} faculty ${person.name} (${person.facultyId})` : `Edited faculty ${person.name} (${person.facultyId})`,
    meta: { changed } });
  res.json(person);
}));

// ---------- Delete ----------
// Claims stay as history; pending ones are rejected, approved ones cancelled (item freed).
router.delete("/:id", requireRecentAuth, checkId, wrap(async (req, res) => {
  const person = await Faculty.findByIdAndDelete(req.params.id);
  if (!person) return res.status(404).json({ message: "Faculty member not found" });
  const now = new Date();
  const note = "Faculty account was deleted";
  await Claim.updateMany({ faculty: person._id, status: "pending" }, { status: "rejected", adminNote: note, reviewedAt: now });
  const approved = await Claim.find({ faculty: person._id, status: "approved" });
  await Claim.updateMany(
    { faculty: person._id, status: "approved" },
    { status: "cancelled", cancelledBy: "admin", cancelledAt: now, adminNote: note }
  );
  await Item.updateMany(
    { _id: { $in: approved.map((c) => c.item) }, status: "reserved" },
    { status: "available", $unset: { claimedBy: 1 } }
  );
  audit(req, "faculty.delete", { targetType: "faculty", targetId: person._id, summary: `Deleted faculty ${person.name} (${person.facultyId})` });
  res.json({ message: "Deleted" });
}));

// ---------- CSV import ----------
// Columns (header row required, any order, case-insensitive):
//   faculty id, name, department, dob (required), designation, email, phone
const csvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) =>
    /\.csv$/i.test(file.originalname) ? cb(null, true) : cb(new Error("Please upload a .csv file")),
});

const HEADER_ALIASES = {
  facultyid: "facultyId", staffid: "facultyId", employeeid: "facultyId", empid: "facultyId", id: "facultyId",
  name: "name", facultyname: "name", fullname: "name",
  department: "department", dept: "department",
  dob: "dob", dateofbirth: "dob", birthdate: "dob",
  designation: "designation", title: "designation", position: "designation", role: "designation",
  email: "email", emailid: "email", mail: "email",
  phone: "phone", mobile: "phone", phoneno: "phone", mobileno: "phone", contact: "phone",
};

router.post("/import", requireRecentAuth, csvUpload.single("file"), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ message: "No file uploaded" });
  const update = req.query.update === "true";
  const rows = parseCsv(req.file.buffer.toString("utf8").replace(/^﻿/, ""));
  if (rows.length < 2) return res.status(400).json({ message: "The file needs a header row and at least one faculty member" });

  const header = rows[0].map((h) => HEADER_ALIASES[h.toLowerCase().replace(/[^a-z]/g, "")]);
  for (const need of ["facultyId", "name", "department", "dob"])
    if (!header.includes(need))
      return res.status(400).json({ message: `Missing column: ${need === "facultyId" ? "faculty id" : need}` });
  if (rows.length - 1 > 5000) return res.status(400).json({ message: "Import at most 5000 people per file" });

  const result = { added: 0, updated: 0, skipped: 0, errors: [] };
  const seen = new Set();

  for (let i = 1; i < rows.length; i++) {
    const line = i + 1;
    const rec = {};
    header.forEach((key, idx) => { if (key) rec[key] = (rows[i][idx] || "").trim(); });
    const facultyId = (rec.facultyId || "").toUpperCase();

    if (seen.has(facultyId)) { result.errors.push({ line, id: facultyId, message: "Duplicate in file" }); continue; }
    seen.add(facultyId);

    const dob = parseDob(rec.dob);
    if (!dob) { result.errors.push({ line, id: facultyId, message: `Invalid date of birth "${rec.dob || ""}"` }); continue; }

    try {
      const existing = await Faculty.findOne({ facultyId });
      if (existing && !update) { result.skipped++; continue; }
      if (existing) {
        for (const f of FIELDS) if (rec[f] !== undefined && rec[f] !== "") existing[f] = rec[f];
        existing.dob = dob;
        await existing.save();
        result.updated++;
      } else {
        await Faculty.create({ ...rec, facultyId, dob, source: "admin" });
        result.added++;
      }
    } catch (err) {
      const message = err.name === "ValidationError"
        ? Object.values(err.errors).map((e) => e.message).join("; ")
        : "Could not save";
      result.errors.push({ line, id: facultyId, message });
    }
  }
  audit(req, "faculty.import", { targetType: "faculty", summary: `Imported faculty from CSV: ${result.added} added, ${result.updated} updated, ${result.skipped} skipped, ${result.errors.length} errors` });
  res.json(result);
}));

export default router;
