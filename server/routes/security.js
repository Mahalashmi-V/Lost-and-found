import express from "express";
import QRCode from "qrcode";
import Admin from "../models/Admin.js";
import Session from "../models/Session.js";
import AuditLog from "../models/AuditLog.js";
import auth, { requireRecentAuth } from "../middleware/auth.js";
import { wrap, str, escapeRegex } from "../utils.js";
import {
  encrypt, decrypt, newTotpSecret, verifyTotp, otpauthUri, newRecoveryCodes, hashRecoveryCode, passwordProblem,
} from "../security.js";
import { registrationOptions, verifyRegistration, openChallenge } from "../passkeys.js";
import { audit, verifyChain } from "../audit.js";

// Admin → Security: two-step verification, passkeys, password, sessions, audit log.
// Changing any security setting needs a recent re-confirmation (requireRecentAuth).
const router = express.Router();
router.use(auth);

const me = (req) => Admin.findById(req.user.sub);
const freshCodes = () => {
  const codes = newRecoveryCodes();
  return { codes, stored: codes.map((c) => ({ hash: hashRecoveryCode(c) })) };
};

// ---------- Overview ----------
router.get("/status", wrap(async (req, res) => {
  const a = await me(req);
  const sessions = await Session.countDocuments({ role: "admin", sub: a._id, revokedAt: null, expiresAt: { $gt: new Date() } });
  res.json({
    username: a.username,
    totpEnabled: a.totpEnabled,
    recoveryCodesLeft: a.recoveryCodes.filter((r) => !r.usedAt).length,
    passkeys: a.passkeys.map((p) => ({ id: p._id, name: p.name, createdAt: p.createdAt, lastUsedAt: p.lastUsedAt })),
    passwordChangedAt: a.passwordChangedAt,
    activeSessions: sessions,
    sudoUntil: req.authSession.sudoUntil && req.authSession.sudoUntil > Date.now() ? req.authSession.sudoUntil : null,
  });
}));

// ---------- Authenticator app ----------
// Step 1: create a secret; returns QR code + key for typing in manually
router.post("/totp/begin", requireRecentAuth, wrap(async (req, res) => {
  const a = await me(req);
  const secret = newTotpSecret();
  a.totpPending = encrypt(secret);
  await a.save();
  const uri = otpauthUri(secret, a.username, process.env.RP_NAME || "Campus Lost & Found");
  res.json({ secret, uri, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) });
}));

// Step 2: confirm with a code from the app → turned on; returns recovery codes ONCE
router.post("/totp/confirm", requireRecentAuth, wrap(async (req, res) => {
  const a = await me(req);
  if (!a.totpPending) return res.status(400).json({ message: "Start the setup first" });
  const secret = decrypt(a.totpPending);
  const step = verifyTotp(secret, req.body?.code);
  if (step === null) return res.status(400).json({ message: "That code isn't right. Try the newest code in the app." });
  const { codes, stored } = freshCodes();
  Object.assign(a, { totpSecretEnc: encrypt(secret), totpPending: undefined, totpEnabled: true, totpLastStep: step, recoveryCodes: stored });
  await a.save();
  audit(req, "security.totp_enabled", { targetType: "admin", targetId: a._id, summary: "Turned on two-step verification (authenticator app)" });
  res.json({ recoveryCodes: codes });
}));

router.post("/totp/disable", requireRecentAuth, wrap(async (req, res) => {
  const a = await me(req);
  Object.assign(a, { totpEnabled: false, totpSecretEnc: undefined, totpPending: undefined, recoveryCodes: [] });
  await a.save();
  audit(req, "security.totp_disabled", { targetType: "admin", targetId: a._id, summary: "Turned off two-step verification" });
  res.json({ message: "Two-step verification turned off" });
}));

router.post("/recovery-codes", requireRecentAuth, wrap(async (req, res) => {
  const a = await me(req);
  if (!a.totpEnabled) return res.status(400).json({ message: "Turn on two-step verification first" });
  const { codes, stored } = freshCodes();
  a.recoveryCodes = stored;
  await a.save();
  audit(req, "security.recovery_codes", { targetType: "admin", targetId: a._id, summary: "Created a new set of recovery codes (old ones stopped working)" });
  res.json({ recoveryCodes: codes });
}));

// ---------- Passkeys ----------
router.post("/passkeys/options", requireRecentAuth, wrap(async (req, res) => {
  const a = await me(req);
  if (a.passkeys.length >= 10) return res.status(400).json({ message: "At most 10 passkeys" });
  res.json(await registrationOptions(a));
}));

// Body: { challengeToken, response, name }
router.post("/passkeys/verify", requireRecentAuth, wrap(async (req, res) => {
  const ch = openChallenge(req.body?.challengeToken, "pk-register");
  if (!ch || ch.sub !== req.user.sub) return res.status(400).json({ message: "That request expired. Try again." });
  const cred = await verifyRegistration(req.body?.response, ch.challenge);
  if (!cred) return res.status(400).json({ message: "The passkey couldn't be verified" });
  const a = await me(req);
  if (a.passkeys.some((p) => p.credentialId === cred.credentialId)) return res.status(409).json({ message: "That passkey is already added" });
  a.passkeys.push({ ...cred, name: str(req.body?.name, 60) || "Passkey" });
  await a.save();
  audit(req, "security.passkey_added", { targetType: "admin", targetId: a._id, summary: `Added passkey "${str(req.body?.name, 60) || "Passkey"}"` });
  res.status(201).json({ message: "Passkey added" });
}));

router.delete("/passkeys/:pid", requireRecentAuth, wrap(async (req, res) => {
  const a = await me(req);
  const p = a.passkeys.id(req.params.pid);
  if (!p) return res.status(404).json({ message: "Passkey not found" });
  p.deleteOne();
  await a.save();
  audit(req, "security.passkey_removed", { targetType: "admin", targetId: a._id, summary: `Removed passkey "${p.name}"` });
  res.json({ message: "Passkey removed" });
}));

// ---------- Password ----------
// Body: { current, next } — signs out every other session
router.post("/password", wrap(async (req, res) => {
  const a = await me(req);
  if (!(await a.checkPassword(req.body?.current))) return res.status(401).json({ message: "Your current password is wrong" });
  const problem = passwordProblem(req.body?.next, a.username);
  if (problem) return res.status(400).json({ message: problem });
  if (await a.checkPassword(req.body.next)) return res.status(400).json({ message: "Choose a password you haven't used here before" });
  a.passwordHash = await Admin.hashPassword(req.body.next);
  a.passwordChangedAt = new Date();
  await a.save();
  const { modifiedCount } = await Session.updateMany(
    { role: "admin", sub: a._id, _id: { $ne: req.authSession._id }, revokedAt: null }, { revokedAt: new Date() }
  );
  audit(req, "security.password_changed", { targetType: "admin", targetId: a._id, summary: `Changed the admin password (signed out ${modifiedCount} other session(s))` });
  res.json({ message: "Password changed", signedOutOthers: modifiedCount });
}));

// ---------- Sessions ----------
router.get("/sessions", wrap(async (req, res) => {
  const list = await Session.find({ role: "admin", sub: req.user.sub, revokedAt: null, expiresAt: { $gt: new Date() } })
    .sort({ lastSeenAt: -1 }).lean();
  res.json(list
    .filter((s) => Date.now() - new Date(s.lastSeenAt) <= s.idleMinutes * 60000)
    .map((s) => ({ id: s._id, device: s.device, ip: s.ip, method: s.method, createdAt: s.createdAt, lastSeenAt: s.lastSeenAt, current: s._id === req.authSession._id })));
}));

router.delete("/sessions/:sid", wrap(async (req, res) => {
  const r = await Session.updateOne({ _id: req.params.sid, role: "admin", sub: req.user.sub, revokedAt: null }, { revokedAt: new Date() });
  if (!r.modifiedCount) return res.status(404).json({ message: "Session not found" });
  audit(req, "security.session_revoked", { targetType: "admin", targetId: req.user.sub, summary: "Signed out another session" });
  res.json({ message: "Signed out" });
}));

router.post("/sessions/revoke-others", wrap(async (req, res) => {
  const { modifiedCount } = await Session.updateMany(
    { role: "admin", sub: req.user.sub, _id: { $ne: req.authSession._id }, revokedAt: null }, { revokedAt: new Date() }
  );
  audit(req, "security.sessions_revoked", { targetType: "admin", targetId: req.user.sub, summary: `Signed out everywhere else (${modifiedCount} session(s))` });
  res.json({ signedOut: modifiedCount });
}));

// ---------- Audit log ----------
// ?q= (text), ?action= (prefix, e.g. "auth." or "item.delete"), ?page=, ?limit=
router.get("/audit", wrap(async (req, res) => {
  const filter = {};
  const action = str(req.query.action, 60);
  if (action) filter.action = new RegExp("^" + escapeRegex(action));
  const q = str(req.query.q);
  if (q) {
    const re = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ summary: re }, { actor: re }, { targetId: re }];
  }
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 50, 1), 200);
  const page = Math.max(parseInt(req.query.page) || 1, 1);
  const [entries, total] = await Promise.all([
    AuditLog.find(filter).sort({ seq: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AuditLog.countDocuments(filter),
  ]);
  res.json({ total, page, limit, entries });
}));

router.get("/audit/verify", wrap(async (req, res) => res.json(await verifyChain())));

export default router;
