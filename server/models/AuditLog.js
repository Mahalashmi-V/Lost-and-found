import mongoose from "mongoose";
import crypto from "crypto";

// Append-only record of important actions. Each entry stores the hash of the one
// before it, so editing or deleting any past entry breaks the chain and is detected
// by verifyChain(). The app itself never updates or deletes entries.
const auditSchema = new mongoose.Schema({
  seq: { type: Number, required: true, unique: true },
  at: { type: Date, default: Date.now },
  actorType: { type: String, enum: ["admin", "student", "faculty", "system", "anonymous"], required: true },
  actor: String,       // username / register no / faculty id / "system"
  action: { type: String, required: true }, // e.g. item.delete, claim.approve, auth.login_failed
  targetType: String,  // item / claim / student / faculty / admin / settings ...
  targetId: String,
  summary: String,     // human-readable sentence
  meta: mongoose.Schema.Types.Mixed,
  ip: String,
  prevHash: String,
  hash: { type: String, required: true },
}, { versionKey: false });

auditSchema.index({ at: -1 });
auditSchema.index({ action: 1, at: -1 });

// Block edits and deletes through the app
const blocked = function () { throw new Error("Audit log entries cannot be changed or deleted"); };
for (const op of ["updateOne", "updateMany", "findOneAndUpdate", "replaceOne", "deleteOne", "deleteMany", "findOneAndDelete", "findOneAndReplace"])
  auditSchema.pre(op, blocked);

export const hashEntry = (e) => crypto.createHash("sha256").update(JSON.stringify([
  e.seq, new Date(e.at).toISOString(), e.actorType, e.actor || "", e.action, e.targetType || "", e.targetId || "",
  e.summary || "", e.meta ?? null, e.ip || "", e.prevHash || "",
])).digest("hex");

export default mongoose.model("AuditLog", auditSchema);
