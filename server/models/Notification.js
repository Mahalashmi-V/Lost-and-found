import mongoose from "mongoose";

// In-app notification shown under the 🔔 bell.
// Admin notifications (recipientType "admin") are shared by all admins.
const notificationSchema = new mongoose.Schema(
  {
    recipientType: { type: String, enum: ["student", "faculty", "admin"], required: true },
    recipient: { type: mongoose.Schema.Types.ObjectId }, // student/faculty _id; empty for admin
    type: { type: String, required: true }, // e.g. claim_approved, match_found, new_request
    title: { type: String, required: true, maxlength: 200 },
    body: { type: String, maxlength: 500 },
    link: { type: String, maxlength: 200 }, // where to go when clicked, e.g. "/dashboard"
    read: { type: Boolean, default: false },
  },
  { timestamps: true }
);

notificationSchema.index({ recipientType: 1, recipient: 1, createdAt: -1 });

export default mongoose.model("Notification", notificationSchema);
