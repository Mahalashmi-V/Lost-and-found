import mongoose from "mongoose";
import crypto from "crypto";

// A signed-in browser. The login cookie only carries this session's id, so a
// session can be ended from the server at any time (sign out, "sign out everywhere",
// account deactivated) and expires after inactivity.
const sessionSchema = new mongoose.Schema({
  _id: { type: String, default: () => crypto.randomBytes(24).toString("base64url") },
  role: { type: String, enum: ["admin", "student", "faculty"], required: true },
  sub: { type: mongoose.Schema.Types.ObjectId, required: true }, // admin / student / faculty id
  label: String,           // username or name, for the sessions list
  ip: String,
  device: String,          // "Chrome on Windows"
  createdAt: { type: Date, default: Date.now },
  lastSeenAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true }, // absolute limit
  idleMinutes: { type: Number, required: true },
  sudoUntil: Date,         // admin re-confirmed recently (dangerous actions allowed until then)
  method: String,          // password / password+totp / recovery-code / passkey
  revokedAt: Date,
});

// MongoDB removes expired sessions on its own
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("Session", sessionSchema);
