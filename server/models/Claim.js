import mongoose from "mongoose";

const claimSchema = new mongoose.Schema(
  {
    item: { type: mongoose.Schema.Types.ObjectId, ref: "Item", required: true },
    // Who sent the request: a student or a faculty member (exactly one of the two refs is set)
    claimantType: { type: String, enum: ["student", "faculty"], default: "student" },
    student: {
      type: mongoose.Schema.Types.ObjectId, ref: "Student",
      required: function () { return this.claimantType === "student"; },
    },
    faculty: {
      type: mongoose.Schema.Types.ObjectId, ref: "Faculty",
      required: function () { return this.claimantType === "faculty"; },
    },
    // The lost report this request came from (when sent from a suggested match)
    report: { type: mongoose.Schema.Types.ObjectId, ref: "LostReport" },
    // Snapshot of the claimant's details when the claim was made
    name: { type: String, required: true, trim: true, maxlength: 100 },
    studentId: { type: String, required: true, trim: true, maxlength: 30 }, // register number or faculty ID
    email: { type: String, trim: true, lowercase: true, maxlength: 120 },
    phone: { type: String, trim: true, maxlength: 20 },
    // Claimant's description proving ownership (contents, marks, lock screen, etc.)
    proof: { type: String, required: true, trim: true, minlength: 10, maxlength: 1000 },
    // pending   -> waiting for admin review
    // approved  -> item reserved; student must come and collect it
    // collected -> admin handed the item over (final)
    // rejected  -> admin said no (final)
    // cancelled -> student withdrew a pending request, or admin cancelled an approval (no-show)
    status: { type: String, enum: ["pending", "approved", "collected", "rejected", "cancelled"], default: "pending" },
    adminNote: { type: String, trim: true, maxlength: 500 },
    reviewedAt: Date,
    // Handover record
    handedOverAt: Date,
    handedOverBy: String,  // admin username
    idVerified: Boolean,   // admin confirmed the student's ID card at handover
    handoverNote: { type: String, trim: true, maxlength: 500 },
    cancelledAt: Date,
    cancelledBy: { type: String, enum: ["student", "admin"] },
  },
  { timestamps: true }
);

export default mongoose.model("Claim", claimSchema);
