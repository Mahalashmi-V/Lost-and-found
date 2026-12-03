import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { passwordProblem } from "../security.js";
import { isProd } from "../config.js";

const passkeySchema = new mongoose.Schema({
  credentialId: { type: String, required: true }, // base64url
  publicKey: { type: String, required: true },    // base64url (COSE public key) — useless to a thief
  counter: { type: Number, default: 0 },
  transports: [String],
  name: { type: String, maxlength: 60 },          // "Office PC", "My phone"
  createdAt: { type: Date, default: Date.now },
  lastUsedAt: Date,
}, { _id: true });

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

    // Passkeys (fingerprint / face / Windows Hello / security key)
    passkeys: [passkeySchema],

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
adminSchema.virtual("mfaEnabled").get(function () { return this.totpEnabled || this.passkeys.length > 0; });

const Admin = mongoose.model("Admin", adminSchema);

// First start: create the admin account from ADMIN_USER / ADMIN_PASS in .env.
// After that the password lives (hashed) in the database and .env is no longer checked.
export async function seedAdmin() {
  if (await Admin.countDocuments()) return;
  const { ADMIN_USER, ADMIN_PASS } = process.env;
  if (!ADMIN_USER || !ADMIN_PASS) {
    console.warn("No admin account exists and ADMIN_USER / ADMIN_PASS are not set in .env");
    return;
  }
  const problem = passwordProblem(ADMIN_PASS, ADMIN_USER);
  if (problem && isProd()) {
    console.error(`Not creating the admin account: ADMIN_PASS is too weak (${problem}). Set a stronger one and restart.`);
    return;
  }
  if (problem) console.warn(`Warning: ADMIN_PASS is weak (${problem}) — change it in Admin → Security after signing in.`);
  await Admin.create({ username: ADMIN_USER, passwordHash: await Admin.hashPassword(ADMIN_PASS), passwordChangedAt: new Date() });
  console.log(`Created admin account "${ADMIN_USER}" from .env`);
}

export default Admin;
