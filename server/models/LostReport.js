import mongoose from "mongoose";
import { CATEGORIES } from "./Item.js";

// A student or faculty member reporting something they have LOST.
// Found items uploaded by the admin are matched against open reports.
const lostReportSchema = new mongoose.Schema(
  {
    // Owner of the report (exactly one of student / faculty is set)
    ownerType: { type: String, enum: ["student", "faculty"], required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: "Student" },
    faculty: { type: mongoose.Schema.Types.ObjectId, ref: "Faculty" },
    ownerName: { type: String, required: true, trim: true },
    ownerId: { type: String, required: true, trim: true }, // register number or faculty ID

    title: { type: String, required: true, trim: true, maxlength: 100 },
    category: { type: String, enum: CATEGORIES, default: "Other" },
    description: { type: String, trim: true, maxlength: 1000 },
    locationLost: { type: String, trim: true, maxlength: 100 },
    dateLost: { type: Date, required: true },
    image: String,

    // open   -> still looking (matched against new uploads)
    // found  -> got it back through the portal (set at handover)
    // closed -> owner closed it (found it elsewhere / gave up)
    status: { type: String, enum: ["open", "found", "closed"], default: "open" },
    foundItem: { type: mongoose.Schema.Types.ObjectId, ref: "Item" },
    closedAt: Date,
    // Items the owner said "not mine" to — never suggested again
    dismissed: [{ type: mongoose.Schema.Types.ObjectId, ref: "Item" }],
  },
  { timestamps: true }
);

export default mongoose.model("LostReport", lostReportSchema);
