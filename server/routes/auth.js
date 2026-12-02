import express from "express";
import jwt from "jsonwebtoken";
import Admin from "../models/Admin.js";
import Student from "../models/Student.js";
import Faculty, { normDept } from "../models/Faculty.js";
import Session from "../models/Session.js";
import auth, { authenticate, startSession, clearSessionCookie } from "../middleware/auth.js";
import { wrap, str, parseDob, makeLimiter } from "../utils.js";
import { decrypt, verifyTotp, hashRecoveryCode, deviceHash, describeDevice } from "../security.js";
import { authOptions, verifyAuth, openChallenge } from "../passkeys.js";
import { audit } from "../audit.js";
import { notifyAdmins } from "../notify.js";

const router = express.Router();

// A date of birth is easy to guess, so failed logins are limited
// per account (10 per 15 min) and per IP address (200 per 15 min). The IP limit is
// generous because a whole campus Wi-Fi often shares one public IP address;
// the per-account limit is what actually stops guessing.
const WINDOW = 15 * 60 * 1000;
const perAccount = makeLimiter(10, WINDOW);
const perIp = makeLimiter(200, WINDOW);
const mfaLimiter = makeLimiter(5, WINDOW); // second-step codes: 5 wrong tries per 15 min
const registerPerIp = makeLimiter(300, 60 * 60 * 1000); // a whole class may register from one lab

function tooMany(res, key) {
  const mins = Math.ceil(Math.max(perAccount.retryAfter(key), perIp.retryAfter(key)) / 60) || 15;
  return res.status(429).json({ message: `Too many failed attempts. Try again in ${mins} minute(s).` });
}

const publicStudent = (s) => ({
  _id: s._id, registerNo: s.registerNo, name: s.name, department: s.department,
  year: s.year, email: s.email, phone: s.phone, avatar: s.avatar,
});
const publicFaculty = (f) => ({
  _id: f._id, facultyId: f.facultyId, name: f.name, department: f.department,
  designation: f.designation, email: f.email, phone: f.phone, avatar: f.avatar,
});

const studentSession = (req, res, s) => startSession(req, res, {
  role: "student", sub: s._id, label: `${s.name} (${s.registerNo})`, method: "dob",
  claims: { name: s.name, registerNo: s.registerNo },
});
const facultySession = (req, res, f) => startSession(req, res, {
  role: "faculty", sub: f._id, label: `${f.name} (${f.facultyId})`, method: "dob",
  claims: { name: f.name, facultyId: f.facultyId },
});

// ===================================================================
// Admin
// ===================================================================

// Finish an admin sign-in: session, new-device alert, audit
async function finishAdminLogin(req, res, admin, method) {
  admin.lastLoginAt = new Date();
  const dev = deviceHash(req.headers["user-agent"]);
  const newDevice = !admin.knownDevices.includes(dev);
  if (newDevice) admin.knownDevices = [...admin.knownDevices.slice(-19), dev];
  await admin.save();
  const { token } = await startSession(req, res, {
    role: "admin", sub: admin._id, label: admin.username, method, claims: { username: admin.username },
  });
  audit({ user: { username: admin.username }, ip: req.ip }, "auth.login", {
    targetType: "admin", targetId: admin._id, summary: `Admin signed in (${method}) from ${describeDevice(req.headers["user-agent"])}`,
  });
  if (newDevice && admin.knownDevices.length > 1)
    await notifyAdmins({
      type: "new_device",
      title: "New sign-in to the admin account",
      body: `${describeDevice(req.headers["user-agent"])}, IP ${req.ip}. If this wasn't you, change your password and sign out other sessions in Security.`,
    });
  return res.json({ token, user: { role: "admin", username: admin.username }, mfaEnabled: admin.mfaEnabled });
}

// Step 1: username + password. If two-step is on, returns { mfaRequired, mfaToken } instead of a session.
async function adminLogin(req, res) {
  const username = str(req.body?.username, 50).toLowerCase();
  const key = `admin:${username}`;
  if (perAccount.blocked(key) || perIp.blocked(req.ip)) return tooMany(res, key);

  const admin = username && (await Admin.findOne({ username }));
  if (!admin || !(await admin.checkPassword(req.body?.password))) {
    perAccount.fail(key);
    perIp.fail(req.ip);
    audit({ ip: req.ip }, "auth.login_failed", { targetType: "admin", summary: `Failed admin sign-in for "${username}"` });
    return res.status(401).json({ message: "Wrong username or password" });
  }
  perAccount.clear(key);

  if (admin.mfaEnabled) {
    // Correct password from a browser we've never seen: warn, even before the second step
    if (!admin.knownDevices.includes(deviceHash(req.headers["user-agent"])))
      await notifyAdmins({
        type: "new_device",
        title: "Your admin password was entered on a new device",
        body: `${describeDevice(req.headers["user-agent"])}, IP ${req.ip}. If this wasn't you, change your password now — your second step is still protecting the account.`,
      });
    audit({ ip: req.ip }, "auth.password_ok", { targetType: "admin", targetId: admin._id, summary: `Correct admin password, waiting for second step (${describeDevice(req.headers["user-agent"])})` });
    const mfaToken = jwt.sign({ purpose: "mfa", sub: String(admin._id) }, process.env.JWT_SECRET, { expiresIn: "5m" });
    return res.json({ mfaRequired: true, mfaToken, methods: { totp: admin.totpEnabled, passkey: admin.passkeys.length > 0, recovery: admin.totpEnabled } });
  }
  return finishAdminLogin(req, res, admin, "password");
}
router.post("/admin/login", wrap(adminLogin));
router.post("/login", wrap(adminLogin)); // old path, kept for compatibility

// Step 2: authenticator code or a recovery code. Body: { mfaToken, code } or { mfaToken, recoveryCode }
router.post("/admin/mfa", wrap(async (req, res) => {
  let p;
  try { p = jwt.verify(String(req.body?.mfaToken || ""), process.env.JWT_SECRET); } catch { p = null; }
  if (!p || p.purpose !== "mfa") return res.status(401).json({ message: "Your sign-in timed out. Start again." });
  const key = `mfa:${p.sub}`;
  if (mfaLimiter.blocked(key)) return res.status(429).json({ message: "Too many wrong codes. Try again in 15 minutes." });

  const admin = await Admin.findById(p.sub);
  if (!admin) return res.status(401).json({ message: "Your sign-in timed out. Start again." });

  if (req.body?.recoveryCode) {
    const h = hashRecoveryCode(req.body.recoveryCode);
    const rc = admin.recoveryCodes.find((r) => r.hash === h && !r.usedAt);
    if (!rc) {
      mfaLimiter.fail(key);
      audit({ ip: req.ip }, "auth.mfa_failed", { targetType: "admin", targetId: admin._id, summary: "Wrong recovery code" });
      return res.status(401).json({ message: "That recovery code isn't valid or was already used" });
    }
    rc.usedAt = new Date();
    mfaLimiter.clear(key);
    const left = admin.recoveryCodes.filter((r) => !r.usedAt).length;
    if (left <= 3)
      await notifyAdmins({ type: "security", title: `Only ${left} recovery code${left === 1 ? "" : "s"} left`, body: "Create a new set in Admin → Security." });
    return finishAdminLogin(req, res, admin, "recovery-code");
  }

  if (!admin.totpEnabled) return res.status(400).json({ message: "Use your passkey to sign in" });
  const step = verifyTotp(decrypt(admin.totpSecretEnc), req.body?.code, admin.totpLastStep);
  if (step === null) {
    mfaLimiter.fail(key);
    audit({ ip: req.ip }, "auth.mfa_failed", { targetType: "admin", targetId: admin._id, summary: "Wrong authenticator code" });
    return res.status(401).json({ message: "That code isn't right. Check the time on your phone and try the newest code." });
  }
  admin.totpLastStep = step;
  mfaLimiter.clear(key);
  return finishAdminLogin(req, res, admin, "password+totp");
}));

// Passkey sign-in (no password needed). Step 1: get a challenge for the browser.
router.post("/admin/passkey/options", wrap(async (req, res) => {
  const admins = await Admin.find({ "passkeys.0": { $exists: true } });
  const all = admins.flatMap((a) => a.passkeys);
  if (!all.length) return res.status(404).json({ message: "No passkey has been set up yet. Sign in with your password." });
  res.json(await authOptions(all, "pk-login"));
}));

// Step 2: verify what the browser's authenticator signed. Body: { challengeToken, response }
router.post("/admin/passkey/verify", wrap(async (req, res) => {
  if (perIp.blocked(req.ip)) return tooMany(res, "pk");
  const ch = openChallenge(req.body?.challengeToken, "pk-login");
  if (!ch) return res.status(401).json({ message: "That passkey request expired. Try again." });
  const admin = await Admin.findOne({ "passkeys.credentialId": req.body?.response?.id });
  const ok = admin && (await verifyAuth(admin.passkeys, req.body.response, ch.challenge));
  if (!ok) {
    perIp.fail(req.ip);
    audit({ ip: req.ip }, "auth.login_failed", { targetType: "admin", summary: "Passkey sign-in failed" });
    return res.status(401).json({ message: "That passkey wasn't accepted" });
  }
  admin.markModified("passkeys");
  return finishAdminLogin(req, res, admin, "passkey");
}));

// Re-confirm before dangerous actions ("sudo mode", 10 minutes).
// Body: { password, code? } — the code is needed when the authenticator app is on.
router.post("/admin/reauth", auth, wrap(async (req, res) => {
  const key = `reauth:${req.user.sub}`;
  if (mfaLimiter.blocked(key)) return res.status(429).json({ message: "Too many attempts. Try again in 15 minutes." });
  const admin = await Admin.findById(req.user.sub);
  let ok = admin && (await admin.checkPassword(req.body?.password));
  if (ok && admin.totpEnabled) {
    const step = verifyTotp(decrypt(admin.totpSecretEnc), req.body?.code, admin.totpLastStep);
    ok = step !== null;
    if (ok) { admin.totpLastStep = step; await admin.save(); }
  }
  if (!ok) {
    mfaLimiter.fail(key);
    audit(req, "auth.reauth_failed", { targetType: "admin", targetId: req.user.sub, summary: "Wrong password or code when re-confirming" });
    return res.status(401).json({ message: admin?.totpEnabled ? "Wrong password or code" : "Wrong password" });
  }
  mfaLimiter.clear(key);
  const until = new Date(Date.now() + 10 * 60000);
  await Session.updateOne({ _id: req.authSession._id }, { sudoUntil: until });
  res.json({ sudoUntil: until });
}));

// Re-confirm with a passkey instead
router.post("/admin/reauth/passkey/options", auth, wrap(async (req, res) => {
  const admin = await Admin.findById(req.user.sub);
  if (!admin?.passkeys.length) return res.status(404).json({ message: "No passkey set up" });
  res.json(await authOptions(admin.passkeys, "pk-reauth", { sub: String(admin._id) }));
}));
router.post("/admin/reauth/passkey/verify", auth, wrap(async (req, res) => {
  const ch = openChallenge(req.body?.challengeToken, "pk-reauth");
  if (!ch || ch.sub !== req.user.sub) return res.status(401).json({ message: "That request expired. Try again." });
  const admin = await Admin.findById(req.user.sub);
  if (!(await verifyAuth(admin.passkeys, req.body?.response, ch.challenge)))
    return res.status(401).json({ message: "That passkey wasn't accepted" });
  admin.markModified("passkeys");
  await admin.save();
  const until = new Date(Date.now() + 10 * 60000);
  await Session.updateOne({ _id: req.authSession._id }, { sudoUntil: until });
  res.json({ sudoUntil: until });
}));

// ===================================================================
// Students
// ===================================================================
// Body: { registerNo, dob } where dob is YYYY-MM-DD (or DD-MM-YYYY / DD/MM/YYYY)
router.post("/student/login", wrap(async (req, res) => {
  const registerNo = str(req.body?.registerNo, 30).toUpperCase();
  const key = `student:${registerNo}`;
  if (perAccount.blocked(key) || perIp.blocked(req.ip)) return tooMany(res, key);

  const dob = parseDob(req.body?.dob);
  const student = registerNo && dob && (await Student.findOne({ registerNo }));
  if (!student || student.dob.getTime() !== dob.getTime()) {
    perAccount.fail(key);
    perIp.fail(req.ip);
    return res.status(401).json({ message: "Register number or date of birth is incorrect" });
  }
  if (!student.active)
    return res.status(403).json({ message: "Your account is not active. Contact the Admin Office." });

  perAccount.clear(key);
  student.lastLoginAt = new Date();
  await student.save();
  const { token } = await studentSession(req, res, student);
  res.json({ token, student: publicStudent(student) });
}));

// Self-registration. Body: { registerNo, name, dob, department?, year?, email?, phone? }
router.post("/student/register", wrap(async (req, res) => {
  if (registerPerIp.blocked(req.ip))
    return res.status(429).json({ message: "Too many registrations from this network. Try again later." });

  const b = req.body || {};
  const dob = parseDob(b.dob);
  if (!dob) return res.status(400).json({ message: "Enter a valid date of birth" });

  const registerNo = str(b.registerNo, 30).toUpperCase();
  if (await Student.exists({ registerNo }))
    return res.status(409).json({
      message: "This register number is already registered. Log in instead, or contact the Admin Office if this isn't you.",
    });

  const student = await Student.create({
    registerNo, name: b.name, dob, department: b.department, year: b.year,
    email: b.email, phone: b.phone, source: "self", lastLoginAt: new Date(),
  });
  registerPerIp.fail(req.ip); // counts registrations, not failures
  const { token } = await studentSession(req, res, student);
  res.status(201).json({ token, student: publicStudent(student) });
}));

// ===================================================================
// Faculty
// ===================================================================
// Body: { facultyId, department, dob } — department is matched case-insensitively
router.post("/faculty/login", wrap(async (req, res) => {
  const facultyId = str(req.body?.facultyId, 30).toUpperCase();
  const key = `faculty:${facultyId}`;
  if (perAccount.blocked(key) || perIp.blocked(req.ip)) return tooMany(res, key);

  const dept = normDept(str(req.body?.department, 60));
  const dob = parseDob(req.body?.dob);
  const faculty = facultyId && dept && dob && (await Faculty.findOne({ facultyId }));
  if (!faculty || normDept(faculty.department) !== dept || faculty.dob?.getTime() !== dob.getTime()) {
    perAccount.fail(key);
    perIp.fail(req.ip);
    return res.status(401).json({ message: "Faculty ID, department or date of birth is incorrect" });
  }
  if (!faculty.active)
    return res.status(403).json({ message: "Your account is not active. Contact the Admin Office." });

  perAccount.clear(key);
  faculty.lastLoginAt = new Date();
  await faculty.save();
  const { token } = await facultySession(req, res, faculty);
  res.json({ token, faculty: publicFaculty(faculty) });
}));

// Self-registration. Body: { facultyId, name, department, dob, designation?, email?, phone? }
router.post("/faculty/register", wrap(async (req, res) => {
  if (registerPerIp.blocked(req.ip))
    return res.status(429).json({ message: "Too many registrations from this network. Try again later." });

  const b = req.body || {};
  const dob = parseDob(b.dob);
  if (!dob) return res.status(400).json({ message: "Enter a valid date of birth" });
  const facultyId = str(b.facultyId, 30).toUpperCase();
  if (await Faculty.exists({ facultyId }))
    return res.status(409).json({
      message: "This faculty ID is already registered. Log in instead, or contact the Admin Office if this isn't you.",
    });

  const faculty = await Faculty.create({
    facultyId, name: b.name, department: b.department, dob, designation: b.designation,
    email: b.email, phone: b.phone, source: "self", lastLoginAt: new Date(),
  });
  registerPerIp.fail(req.ip);
  const { token } = await facultySession(req, res, faculty);
  res.status(201).json({ token, faculty: publicFaculty(faculty) });
}));

// ===================================================================
// Everyone
// ===================================================================

// Who am I? (The browser can't read the httpOnly cookie, so the app asks.)
router.get("/me", wrap(async (req, res) => {
  const a = await authenticate(req);
  if (!a) return res.status(401).json({ message: "Not logged in" });
  const { payload, session } = a;
  const sessionInfo = { expiresAt: session.expiresAt, idleMinutes: session.idleMinutes };
  if (payload.role === "admin") {
    const admin = await Admin.findById(payload.sub);
    if (!admin) return res.status(401).json({ message: "Not logged in" });
    return res.json({ role: "admin", username: admin.username, mfaEnabled: admin.mfaEnabled, session: sessionInfo });
  }
  if (payload.role === "faculty") {
    const faculty = await Faculty.findById(payload.sub);
    if (!faculty || !faculty.active) return res.status(401).json({ message: "Account not active" });
    return res.json({ role: "faculty", faculty: publicFaculty(faculty), session: sessionInfo });
  }
  const student = await Student.findById(payload.sub);
  if (!student || !student.active) return res.status(401).json({ message: "Account not active" });
  res.json({ role: "student", student: publicStudent(student), session: sessionInfo });
}));

// Sign out: end this session on the server and clear the cookie
router.post("/logout", wrap(async (req, res) => {
  const a = await authenticate(req);
  if (a) {
    await Session.updateOne({ _id: a.session._id }, { revokedAt: new Date() });
    if (a.payload.role === "admin")
      audit({ user: { username: a.payload.username }, ip: req.ip }, "auth.logout", { targetType: "admin", targetId: a.payload.sub, summary: "Admin signed out" });
  }
  clearSessionCookie(res);
  res.json({ message: "Signed out" });
}));

export default router;
