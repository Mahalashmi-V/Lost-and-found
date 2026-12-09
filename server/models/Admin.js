import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { passwordProblem } from "../security.js";
import { isProd } from "../config.js";
import Session from "./Session.js";

const adminSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 50 },
    passwordHash: { type: String, required: true },
    passwordChangedAt: Date,
    lastLoginAt: Date,

    // Two-step verification with an authenticator app
    totpSecretEnc: String,      // AES-256-GCM encrypted
    totpPending: String,        // encrypted secret during setup, before it's confirmed
    totpEnabled: { type: Boolean, default: false },
    totpLastStep: { type: Number, default: -1 }, // stops a code being reused
    recoveryCodes: [{ hash: String, usedAt: Date }],

    // Face recognition (second step after the password). Only encrypted face
    // descriptors (lists of numbers) are stored — never a photo.
    faceEnabled: { type: Boolean, default: false },
    faceSamplesEnc: String,
    faceEnrolledAt: Date,
    faceLastUsedAt: Date,

    // Browsers this admin has signed in from (for "new device" alerts)
    knownDevices: [String],
  },
  { timestamps: true }
);

adminSchema.methods.checkPassword = function (password) {
  return bcrypt.compare(String(password || ""), this.passwordHash);
};

adminSchema.statics.hashPassword = (password) => bcrypt.hash(password, 12);

// Does logging in need a second step?
adminSchema.virtual("mfaEnabled").get(function () { return this.totpEnabled || this.faceEnabled; });

const Admin = mongoose.model("Admin", adminSchema);

// True when the admin sign-in comes from ADMIN_USER / ADMIN_PASS (e.g. Render's
// environment settings). Then those settings are the only source of truth: the
// password can't be changed in the app, only in the settings.
export const adminFromEnv = () => Boolean(process.env.ADMIN_USER?.trim() && process.env.ADMIN_PASS);

// Runs on every start. With ADMIN_USER / ADMIN_PASS set, the database is made to
// match them: any other admin account is deleted (with its sessions), the account
// is created if missing, and its password is replaced if ADMIN_PASS changed.
// Without them, the admin account already in the database is used as it is.
export async function seedAdmin() {
  // Passkeys were removed: delete any stored passkey public keys left from earlier versions
  await Admin.collection.updateMany({ passkeys: { $exists: true } }, { $unset: { passkeys: "" } });

  if (!adminFromEnv()) {
    if (!(await Admin.countDocuments()))
      console.warn("No admin account exists and ADMIN_USER / ADMIN_PASS are not set");
    return;
  }
  const username = process.env.ADMIN_USER.trim().toLowerCase();
  const password = process.env.ADMIN_PASS;
  const problem = passwordProblem(password, username);
  if (problem && isProd()) {
    console.error(`Admin sign-in NOT updated: ADMIN_PASS is too weak (${problem}). Set a stronger one and restart.`);
    return;
  }
  if (problem) console.warn(`Warning: ADMIN_PASS is weak (${problem}).`);

  // Remove admin accounts that don't match ADMIN_USER (e.g. one left from local testing)
  const others = await Admin.find({ username: { $ne: username } }, { username: 1 });
  if (others.length) {
    const ids = others.map((a) => a._id);
    await Session.deleteMany({ role: "admin", sub: { $in: ids } });
    await Admin.deleteMany({ _id: { $in: ids } });
    console.log(`Removed admin account(s) ${others.map((a) => `"${a.username}"`).join(", ")} (not ADMIN_USER)`);
  }

  const admin = await Admin.findOne({ username });
  if (!admin) {
    await Admin.create({ username, passwordHash: await Admin.hashPassword(password), passwordChangedAt: new Date() });
    console.log(`Created admin account "${username}" from ADMIN_USER / ADMIN_PASS`);
  } else if (!(await admin.checkPassword(password))) {
    admin.passwordHash = await Admin.hashPassword(password);
    admin.passwordChangedAt = new Date();
    await admin.save();
    await Session.updateMany({ role: "admin", sub: admin._id, revokedAt: null }, { revokedAt: new Date() });
    console.log(`Admin password for "${username}" updated from ADMIN_PASS (old sessions signed out)`);
  }
}

export default Admin;
