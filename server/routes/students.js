import express from "express";
import multer from "multer";
import Student from "../models/Student.js";
import Claim from "../models/Claim.js";
import Item from "../models/Item.js";
import auth, { requireRecentAuth } from "../middleware/auth.js";
import { audit } from "../audit.js";
import { wrap, escapeRegex, checkId, str, parseDob, parseCsv } from "../utils.js";

const router = express.Router();
router.use(auth); // everything here is admin-only

const FIELDS = ["registerNo", "name", "department", "year", "email", "phone"];

// ---------- List ----------
// ?q= (name / reg no / email / phone / department), ?department=, ?source=admin|self,
// ?active=true|false, ?page=1&limit=50
router.get("/", wrap(async (req, res) => {
  const filter = {};
  const q = str(req.query.q);
  if (q) {
    const re = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ name: re }, { registerNo: re }, { email: re }, { phone: re }, { department: re }];
  }
  const department = str(req.query.department, 60);
  if (department) filter.department = department;
  const source = str(req.query.source);
  if (["admin", "self"].includes(source)) filter.source = source;
  const active = str(req.query.active);
  if (active === "true" || active === "false") filter.active = active === "true";

  const limit = Math.min(Math.max(parseInt(req.query.limit) || 50, 1), 200);
  const page = Math.max(parseInt(req.query.page) || 1, 1);

  const [students, total] = await Promise.all([
    Student.find(filter).sort({ registerNo: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    Student.countDocuments(filter),
  ]);

  // Claim counts per student (total and pending)
  const counts = await Claim.aggregate([
    { $match: { student: { $in: students.map((s) => s._id) } } },
    { $group: { _id: "$student", total: { $sum: 1 }, pending: { $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] } } } },
  ]);
  const byId = Object.fromEntries(counts.map((c) => [String(c._id), c]));
  res.json({
    total, page, limit,
    students: students.map((s) => ({
      ...s,
      claims: byId[String(s._id)]?.total || 0,
      pendingClaims: byId[String(s._id)]?.pending || 0,
    })),
  });
}));

// Distinct departments, for the filter dropdown
router.get("/departments", wrap(async (req, res) => {
  const list = await Student.distinct("department");
  res.json(list.filter(Boolean).sort());
}));

// ---------- One student + their claims ----------
router.get("/:id", checkId, wrap(async (req, res) => {
  const student = await Student.findById(req.params.id).lean();
  if (!student) return res.status(404).json({ message: "Student not found" });
  const claims = await Claim.find({ student: student._id })
    .populate({ path: "item", select: "title image category status" })
    .sort({ createdAt: -1 })
    .lean();
  res.json({ ...student, claimList: claims });
}));

// ---------- Add ----------
router.post("/", wrap(async (req, res) => {
  const b = req.body || {};
  const dob = parseDob(b.dob);
  if (!dob) return res.status(400).json({ message: "Enter a valid date of birth" });
  const data = Object.fromEntries(FIELDS.map((f) => [f, b[f]]));
  if (await Student.exists({ registerNo: str(b.registerNo, 30).toUpperCase() }))
    return res.status(409).json({ message: "A student with this register number already exists" });
  const student = await Student.create({ ...data, dob, source: "admin" });
  audit(req, "student.create", { targetType: "student", targetId: student._id, summary: `Added student ${student.name} (${student.registerNo})` });
  res.status(201).json(student);
}));

// ---------- Edit ----------
router.put("/:id", checkId, wrap(async (req, res) => {
  const student = await Student.findById(req.params.id);
  if (!student) return res.status(404).json({ message: "Student not found" });
  const b = req.body || {};

  for (const f of FIELDS) if (b[f] !== undefined) student[f] = b[f];
  if (b.dob !== undefined) {
    const dob = parseDob(b.dob);
    if (!dob) return res.status(400).json({ message: "Enter a valid date of birth" });
    student.dob = dob;
  }
  if (typeof b.active === "boolean") student.active = b.active;

  if (student.isModified("registerNo") && (await Student.exists({ registerNo: student.registerNo, _id: { $ne: student._id } })))
    return res.status(409).json({ message: "Another student already has this register number" });

  const changed = student.modifiedPaths();
  await student.save();
  audit(req, "student.update", { targetType: "student", targetId: student._id,
    summary: changed.includes("active") ? `${student.active ? "Activated" : "Deactivated"} student ${student.name} (${student.registerNo})` : `Edited student ${student.name} (${student.registerNo})`,
    meta: { changed } });
  res.json(student);
}));

// ---------- Delete ----------
// Their claims stay (as history); pending ones are rejected and approved ones cancelled.
router.delete("/:id", requireRecentAuth, checkId, wrap(async (req, res) => {
  const student = await Student.findByIdAndDelete(req.params.id);
  if (!student) return res.status(404).json({ message: "Student not found" });
  const now = new Date();
  await Claim.updateMany(
    { student: student._id, status: "pending" },
    { status: "rejected", adminNote: "Student account was deleted", reviewedAt: now }
  );
  // Items reserved for them go back on the list
  const approved = await Claim.find({ student: student._id, status: "approved" });
  await Claim.updateMany(
    { student: student._id, status: "approved" },
    { status: "cancelled", cancelledBy: "admin", cancelledAt: now, adminNote: "Student account was deleted" }
  );
  await Item.updateMany(
    { _id: { $in: approved.map((c) => c.item) }, status: "reserved" },
    { status: "available", $unset: { claimedBy: 1 } }
  );
  audit(req, "student.delete", { targetType: "student", targetId: student._id, summary: `Deleted student ${student.name} (${student.registerNo})` });
  res.json({ message: "Deleted" });
}));

// ---------- CSV import ----------
// Columns (header row required, any order, case-insensitive):
//   register no, name, dob, department, year, email, phone
// Existing register numbers are skipped unless ?update=true.
const csvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) =>
    /\.csv$/i.test(file.originalname) ? cb(null, true) : cb(new Error("Please upload a .csv file")),
});

const HEADER_ALIASES = {
  registerno: "registerNo", regno: "registerNo", registernumber: "registerNo", rollno: "registerNo", registrationno: "registerNo",
  name: "name", studentname: "name", fullname: "name",
  dob: "dob", dateofbirth: "dob", birthdate: "dob",
  department: "department", dept: "department",
  year: "year", class: "year",
  email: "email", emailid: "email", mail: "email",
  phone: "phone", mobile: "phone", phoneno: "phone", mobileno: "phone", contact: "phone",
};

router.post("/import", requireRecentAuth, csvUpload.single("file"), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ message: "No file uploaded" });
  const update = req.query.update === "true";
  const rows = parseCsv(req.file.buffer.toString("utf8").replace(/^﻿/, "")); // strip Excel BOM
  if (rows.length < 2) return res.status(400).json({ message: "The file needs a header row and at least one student" });

  const header = rows[0].map((h) => HEADER_ALIASES[h.toLowerCase().replace(/[^a-z]/g, "")]);
  for (const need of ["registerNo", "name", "dob"])
    if (!header.includes(need))
      return res.status(400).json({ message: `Missing column: ${need === "registerNo" ? "register no" : need}` });
  if (rows.length - 1 > 5000) return res.status(400).json({ message: "Import at most 5000 students per file" });

  const result = { added: 0, updated: 0, skipped: 0, errors: [] };
  const seen = new Set();

  for (let i = 1; i < rows.length; i++) {
    const line = i + 1;
    const rec = {};
    header.forEach((key, idx) => { if (key) rec[key] = (rows[i][idx] || "").trim(); });
    const registerNo = (rec.registerNo || "").toUpperCase();

    if (seen.has(registerNo)) { result.errors.push({ line, registerNo, message: "Duplicate in file" }); continue; }
    seen.add(registerNo);

    const dob = parseDob(rec.dob);
    if (!dob) { result.errors.push({ line, registerNo, message: `Invalid date of birth "${rec.dob}"` }); continue; }

    try {
      const existing = await Student.findOne({ registerNo });
      if (existing && !update) { result.skipped++; continue; }
      if (existing) {
        for (const f of FIELDS) if (rec[f] !== undefined && rec[f] !== "") existing[f] = rec[f];
        existing.dob = dob;
        await existing.save();
        result.updated++;
      } else {
        await Student.create({ ...rec, registerNo, dob, source: "admin" });
        result.added++;
      }
    } catch (err) {
      const message = err.name === "ValidationError"
        ? Object.values(err.errors).map((e) => e.message).join("; ")
        : "Could not save";
      result.errors.push({ line, registerNo, message });
    }
  }
  audit(req, "student.import", { targetType: "student", summary: `Imported students from CSV: ${result.added} added, ${result.updated} updated, ${result.skipped} skipped, ${result.errors.length} errors` });
  res.json(result);
}));

export default router;
