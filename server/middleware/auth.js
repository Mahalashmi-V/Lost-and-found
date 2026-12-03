import jwt from "jsonwebtoken";
import Student from "../models/Student.js";
import Faculty from "../models/Faculty.js";
import Session from "../models/Session.js";
import { describeDevice } from "../security.js";
import { cookieSecure } from "../config.js";

// ===================================================================
// Sessions
// ===================================================================
// The browser gets an httpOnly cookie (page scripts can't read it) holding a short
// signed token with the session id. Every request re-checks the session in the
// database, so sessions can be ended server-side and expire after inactivity.
// API clients (and the automated tests) may send the same token as "Authorization: Bearer".

export const COOKIE = "lf_session";

const LIMITS = {
  admin: () => ({ idle: Number(process.env.ADMIN_IDLE_MINUTES) || 30, absolute: 8 * 60 }), // 30 min idle, 8 h max
  student: () => ({ idle: 3 * 24 * 60, absolute: 14 * 24 * 60 }),                           // 3 days idle, 14 days max
  faculty: () => ({ idle: 3 * 24 * 60, absolute: 14 * 24 * 60 }),
};

const cookieOptions = (maxAgeMs) => ({
  httpOnly: true,
  sameSite: "strict",
  secure: cookieSecure(),
  path: "/",
  maxAge: maxAgeMs,
});

// Start a session: saves it, sets the cookie, returns the token.
// claims = extra (non-secret) fields for the token, e.g. { name, registerNo }
export async function startSession(req, res, { role, sub, label, method, claims = {} }) {
  const { idle, absolute } = LIMITS[role]();
  const expiresAt = new Date(Date.now() + absolute * 60000);
  const s = await Session.create({
    role, sub, label, method, idleMinutes: idle, expiresAt,
    ip: req.ip, device: describeDevice(req.headers["user-agent"]),
  });
  const token = jwt.sign({ sid: s._id, role, sub: String(sub), ...claims }, process.env.JWT_SECRET, {
    expiresIn: Math.floor(absolute * 60),
  });
  res.cookie(COOKIE, token, cookieOptions(absolute * 60000));
  return { token, session: s };
}

export const clearSessionCookie = (res) => res.clearCookie(COOKIE, { ...cookieOptions(0), maxAge: undefined });

const tokenFrom = (req) => {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ")) return header.slice(7);
  return req.cookies?.[COOKIE] || null;
};

// Check the token AND its session. Returns { payload, session } or null. Cached per request.
export async function authenticate(req) {
  if (req._auth !== undefined) return req._auth;
  req._auth = null;
  const token = tokenFrom(req);
  if (!token) return null;
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return null;
  }
  if (!payload.sid) return null; // tokens from before server sessions
  const s = await Session.findById(payload.sid);
  const now = Date.now();
  if (!s || s.revokedAt || s.expiresAt <= now || s.role !== payload.role || String(s.sub) !== payload.sub) return null;
  if (now - s.lastSeenAt.getTime() > s.idleMinutes * 60000) {
    await Session.updateOne({ _id: s._id }, { revokedAt: new Date() }); // timed out
    return null;
  }
  if (now - s.lastSeenAt.getTime() > 60000) // don't write on every request
    await Session.updateOne({ _id: s._id }, { lastSeenAt: new Date(now) });
  req._auth = { payload, session: s };
  return req._auth;
}

// Kept for older callers: returns just the payload of a valid session
export async function readToken(req) {
  return (await authenticate(req))?.payload || null;
}

// ===================================================================
// Route guards
// ===================================================================

// Admin only. (Default export, used by the item / claim / student admin routes.)
export default async function auth(req, res, next) {
  try {
    const a = await authenticate(req);
    if (!a) return res.status(401).json({ message: "Your session has ended. Please log in again." });
    if (a.payload.role !== "admin") return res.status(403).json({ message: "Admins only" });
    req.user = a.payload;
    req.authSession = a.session;
    next();
  } catch (err) {
    next(err);
  }
}

// Dangerous admin actions need a recent re-confirmation (password + authenticator code).
// The client catches REAUTH_REQUIRED, asks the admin to confirm, and retries.
export function requireRecentAuth(req, res, next) {
  if (req.authSession?.sudoUntil && req.authSession.sudoUntil > Date.now()) return next();
  return res.status(403).json({ code: "REAUTH_REQUIRED", message: "Please confirm it's you to continue" });
}

async function loadMember(req, res, roles, next) {
  try {
    const a = await authenticate(req);
    if (!a) return res.status(401).json({ message: "Please log in first" });
    const { payload } = a;
    if (!roles.includes(payload.role))
      return res.status(403).json({ message: roles.length === 1 ? "Students only" : "Students and faculty only" });
    const Model = payload.role === "faculty" ? Faculty : Student;
    const doc = await Model.findById(payload.sub);
    if (!doc || !doc.active) {
      await Session.updateOne({ _id: a.session._id }, { revokedAt: new Date() });
      return res.status(401).json({ message: "Your account is not active. Contact the Admin Office." });
    }
    req.authSession = a.session;
    req.member = { type: payload.role, doc, ref: { [payload.role]: doc._id } };
    if (payload.role === "student") req.student = doc;
    next();
  } catch (err) {
    next(err);
  }
}

// Logged-in student only
export const studentAuth = (req, res, next) => loadMember(req, res, ["student"], next);

// Logged-in student OR faculty member ("member" = anyone who can request items).
// Sets req.member = { type, doc, ref } where ref is the claim filter, e.g. { student: id }.
export const memberAuth = (req, res, next) => loadMember(req, res, ["student", "faculty"], next);

// Any logged-in user: admin (sets req.user) or an active student / faculty member (sets req.member)
export async function anyAuth(req, res, next) {
  try {
    const a = await authenticate(req);
    if (!a) return res.status(401).json({ message: "Please log in first" });
    if (a.payload.role === "admin") { req.user = a.payload; req.authSession = a.session; return next(); }
    return memberAuth(req, res, next);
  } catch (err) {
    next(err);
  }
}
