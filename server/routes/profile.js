import express from "express";
import Claim from "../models/Claim.js";
import LostReport from "../models/LostReport.js";
import { memberAuth } from "../middleware/auth.js";
import { imageUpload, removeFile } from "../middleware/upload.js";
import { wrap, str } from "../utils.js";

// "My profile" for students and faculty.
// They can change their contact details and photo. Name, ID, department and date of
// birth are used to log in, so only the Admin Office can change those.
const router = express.Router();
router.use(memberAuth);

const profileOf = (type, d) => ({
  role: type,
  _id: d._id,
  id: d.registerNo || d.facultyId,
  idLabel: type === "faculty" ? "Faculty ID" : "Register number",
  name: d.name,
  department: d.department,
  year: d.year,
  designation: d.designation,
  dob: d.dob,
  email: d.email,
  phone: d.phone,
  avatar: d.avatar,
  source: d.source,
  memberSince: d.createdAt,
  lastLoginAt: d.lastLoginAt,
});

// Profile + a summary of my activity
router.get("/", wrap(async (req, res) => {
  const { type, doc, ref } = req.member;
  const [claims, reports] = await Promise.all([
    Claim.aggregate([{ $match: ref }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    LostReport.aggregate([{ $match: ref }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
  ]);
  const n = (rows, k) => rows.find((r) => r._id === k)?.n || 0;
  res.json({
    ...profileOf(type, doc),
    activity: {
      requests: claims.reduce((t, r) => t + r.n, 0),
      inProgress: n(claims, "pending") + n(claims, "approved"),
      collected: n(claims, "collected"),
      lostReports: reports.reduce((t, r) => t + r.n, 0),
      openReports: n(reports, "open"),
      foundReports: n(reports, "found"),
    },
  });
}));

// Update contact details. Body: { email?, phone? } — empty string clears a field
router.put("/", wrap(async (req, res) => {
  const { type, doc } = req.member;
  const b = req.body || {};
  if (b.email !== undefined) doc.email = str(b.email, 120);
  if (b.phone !== undefined) doc.phone = str(b.phone, 20);
  await doc.save(); // model validators check the email / phone format
  res.json(profileOf(type, doc));
}));

// Upload / replace profile photo (multipart field "avatar")
router.post("/avatar", imageUpload.single("avatar"), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ message: "Choose a photo to upload" });
  const { type, doc } = req.member;
  const old = doc.avatar;
  doc.avatar = `/uploads/${req.file.filename}`;
  try {
    await doc.save();
  } catch (err) {
    removeFile(doc.avatar);
    throw err;
  }
  if (old) removeFile(old);
  res.json(profileOf(type, doc));
}));

// Remove profile photo
router.delete("/avatar", wrap(async (req, res) => {
  const { type, doc } = req.member;
  if (doc.avatar) {
    removeFile(doc.avatar);
    doc.avatar = undefined;
    await doc.save();
  }
  res.json(profileOf(type, doc));
}));

export default router;
