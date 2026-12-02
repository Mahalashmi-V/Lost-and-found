import mongoose from "mongoose";

// Normalised department name used for the faculty login check:
// case-insensitive, extra spaces ignored ("Computer  science" == "computer science").
export const normDept = (s) => String(s || "").trim().replace(/\s+/g, " ").toLowerCase();

const facultySchema = new mongoose.Schema(
  {
    // Stored upper-case so "fac101" and "FAC101" are the same person
    facultyId: {
      type: String, required: true, unique: true, trim: true, uppercase: true,
      match: [/^[A-Z0-9\-\/]{3,30}$/, "Faculty ID may only contain letters, digits, - and /"],
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    // Faculty log in with faculty ID + department + date of birth
    department: { type: String, required: true, trim: true, maxlength: 60 },
    // Date of birth at UTC midnight — the secret part of the faculty login
    dob: { type: Date, required: true },
    designation: { type: String, trim: true, maxlength: 60 }, // e.g. Assistant Professor
    email: {
      type: String, trim: true, lowercase: true, maxlength: 120,
      match: [/^$|^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Invalid email address"],
    },
    phone: {
      type: String, trim: true, maxlength: 20,
      match: [/^$|^[0-9+\-\s()]{6,20}$/, "Invalid phone number"],
    },
    source: { type: String, enum: ["admin", "self"], default: "admin" },
    active: { type: Boolean, default: true },
    lastLoginAt: Date,
    avatar: String, // profile photo path, e.g. /uploads/123.jpg
  },
  { timestamps: true }
);

export default mongoose.model("Faculty", facultySchema, "faculty");
