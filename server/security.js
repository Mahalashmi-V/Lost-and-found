import crypto from "crypto";

// ===================================================================
// Startup checks
// ===================================================================
export function checkSecrets() {
  const problems = [];
  const jwt = process.env.JWT_SECRET || "";
  if (jwt.length < 32) problems.push("JWT_SECRET must be at least 32 random characters");
  if (!/^[0-9a-f]{64}$/i.test(process.env.ENCRYPTION_KEY || ""))
    problems.push("ENCRYPTION_KEY must be 64 hex characters");
  if (problems.length) {
    console.error("\nRefusing to start — fix these in server/.env:\n  - " + problems.join("\n  - ") +
      "\nGenerate values with:\n  node -e \"console.log(require('crypto').randomBytes(48).toString('base64url'))\"" +
      "\n  node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"\n");
    process.exit(1);
  }
}

// ===================================================================
// Encryption at rest (AES-256-GCM) for secrets stored in the database
// ===================================================================
const key = () => Buffer.from(process.env.ENCRYPTION_KEY, "hex");

export function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(String(text), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}

export function decrypt(blob) {
  const [iv, tag, data] = String(blob).split(".").map((s) => Buffer.from(s, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data), d.final()]).toString("utf8");
}

// ===================================================================
// TOTP (authenticator app codes, RFC 6238: SHA-1, 6 digits, 30 s)
// ===================================================================
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf) {
  let bits = "", out = "";
  for (const b of buf) bits += b.toString(2).padStart(8, "0");
  for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)];
  return out;
}

export function base32Decode(str) {
  let bits = "";
  for (const ch of str.replace(/[\s=]/g, "").toUpperCase()) {
    const v = B32.indexOf(ch);
    if (v < 0) throw new Error("bad base32");
    bits += v.toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

export const newTotpSecret = () => base32Encode(crypto.randomBytes(20));

export function totpCode(secret, time = Date.now(), step = 30) {
  const counter = Math.floor(time / 1000 / step);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac("sha1", base32Decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 0xf;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1e6).padStart(6, "0");
}

// Accepts the current code and one step either side (clock drift). Returns the
// time-step used, so a code can't be replayed (caller stores the last used step).
export function verifyTotp(secret, code, lastStep = -1) {
  const c = String(code || "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return null;
  const now = Math.floor(Date.now() / 1000 / 30);
  for (const d of [0, -1, 1]) {
    const step = now + d;
    if (step <= lastStep) continue;
    const expected = totpCode(secret, step * 30 * 1000);
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(c))) return step;
  }
  return null;
}

export const otpauthUri = (secret, account, issuer) =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

// ===================================================================
// Recovery codes: 10 one-time codes like "7KQ4-M2XD", stored hashed
// ===================================================================
const RC_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // no 0/O/1/I/L
export function newRecoveryCodes(n = 10) {
  return Array.from({ length: n }, () => {
    const s = Array.from(crypto.randomBytes(8), (b) => RC_ALPHABET[b % RC_ALPHABET.length]).join("");
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
}
export const hashRecoveryCode = (code) =>
  crypto.createHash("sha256").update(String(code).toUpperCase().replace(/[^A-Z0-9]/g, "")).digest("hex");

// ===================================================================
// Password rules for the admin password
// ===================================================================
const COMMON = ["password", "123456", "qwerty", "admin", "letmein", "welcome", "college", "campus", "lostandfound", "iloveyou"];
export function passwordProblem(pw, username = "") {
  const p = String(pw || "");
  if (p.length < 12) return "Use at least 12 characters (a short sentence works well)";
  if (p.length > 128) return "Use at most 128 characters";
  const lower = p.toLowerCase();
  if (username && lower.includes(String(username).toLowerCase())) return "Don't include your username";
  if (COMMON.some((w) => lower.includes(w)) && new Set(lower).size < 10) return "That password is too easy to guess";
  if (new Set(p).size < 6) return "Use a wider mix of characters";
  return null;
}

// Short fingerprint of a browser/device (for "new device" alerts)
export const deviceHash = (userAgent = "") => crypto.createHash("sha256").update(String(userAgent)).digest("hex").slice(0, 16);

// Readable device description from the User-Agent
export function describeDevice(ua = "") {
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome"
    : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Unknown browser";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS"
    : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Unknown device";
  return `${browser} on ${os}`;
}
