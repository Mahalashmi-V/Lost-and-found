import mongoose from "mongoose";

const studentSchema = new mongoose.Schema(
  {
    // Stored upper-case so "21cs001" and "21CS001" are the same student
    registerNo: {
      type: String, required: true, unique: true, trim: true, uppercase: true,
      match: [/^[A-Z0-9\-\/]{3,30}$/, "Register number may only contain letters, digits, - and /"],
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    // Date of birth at UTC midnight. Used as the student's login secret.
    dob: { type: Date, required: true },
    department: { type: String, trim: true, maxlength: 60 },
    year: { type: String, trim: true, maxlength: 20 },
    email: {
      type: String, trim: true, lowercase: true, maxlength: 120,
      match: [/^$|^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Invalid email address"],
    },
    phone: {
      type: String, trim: true, maxlength: 20,
      match: [/^$|^[0-9+\-\s()]{6,20}$/, "Invalid phone number"],
    },
    source: { type: String, enum: ["admin", "self"], default: "admin" }, // who created the record
    active: { type: Boolean, default: true }, // deactivated students cannot log in
    lastLoginAt: Date,
    avatar: String, // profile photo path, e.g. /uploads/123.jpg
  },
  { timestamps: true }
);

export default mongoose.model("Student", studentSchema);
