import jwt from "jsonwebtoken";
import {
  generateAuthenticationOptions, generateRegistrationOptions,
  verifyAuthenticationResponse, verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";

// Passkeys (WebAuthn): the private key never leaves the admin's device; the server
// only stores the public key. The browser shows fingerprint / face / Windows Hello.

export const rpID = () => process.env.RP_ID || "localhost";
export const origins = () => (process.env.CLIENT_ORIGIN || "http://localhost:5173").split(",").map((s) => s.trim()).filter(Boolean);

// Challenges travel to the browser inside a short-lived signed token, and each can be used once.
const usedChallenges = new Map(); // challenge -> expiry ms
const sweep = () => { const now = Date.now(); for (const [c, exp] of usedChallenges) if (exp < now) usedChallenges.delete(c); };

const signChallenge = (challenge, purpose, extra = {}) =>
  jwt.sign({ challenge, purpose, ...extra }, process.env.JWT_SECRET, { expiresIn: "5m" });

export function openChallenge(token, purpose) {
  let p;
  try { p = jwt.verify(String(token || ""), process.env.JWT_SECRET); } catch { return null; }
  if (p.purpose !== purpose) return null;
  sweep();
  if (usedChallenges.has(p.challenge)) return null;
  usedChallenges.set(p.challenge, Date.now() + 10 * 60000);
  return p;
}

// ---------- Sign in / re-confirm ----------
export async function authOptions(passkeys, purpose, extra) {
  const options = await generateAuthenticationOptions({
    rpID: rpID(),
    userVerification: "required",
    allowCredentials: passkeys.map((p) => ({ id: p.credentialId, transports: p.transports })),
  });
  return { options, challengeToken: signChallenge(options.challenge, purpose, extra) };
}

// Returns the matching stored passkey (counter updated on it) or null
export async function verifyAuth(passkeys, response, expectedChallenge) {
  const stored = passkeys.find((p) => p.credentialId === response?.id);
  if (!stored) return null;
  try {
    const { verified, authenticationInfo } = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: origins(),
      expectedRPID: rpID(),
      requireUserVerification: true,
      credential: {
        id: stored.credentialId,
        publicKey: isoBase64URL.toBuffer(stored.publicKey),
        counter: stored.counter,
        transports: stored.transports,
      },
    });
    if (!verified) return null;
    stored.counter = authenticationInfo.newCounter;
    stored.lastUsedAt = new Date();
    return stored;
  } catch {
    return null;
  }
}

// ---------- Register a new passkey ----------
export async function registrationOptions(admin) {
  const options = await generateRegistrationOptions({
    rpName: process.env.RP_NAME || "Campus Lost & Found",
    rpID: rpID(),
    userName: admin.username,
    userDisplayName: `${admin.username} (Lost & Found admin)`,
    userID: new TextEncoder().encode(String(admin._id)),
    attestationType: "none",
    excludeCredentials: admin.passkeys.map((p) => ({ id: p.credentialId, transports: p.transports })),
    authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
  });
  return { options, challengeToken: signChallenge(options.challenge, "pk-register", { sub: String(admin._id) }) };
}

export async function verifyRegistration(response, expectedChallenge) {
  try {
    const { verified, registrationInfo } = await verifyRegistrationResponse({
      response,
      expectedChallenge,
      expectedOrigin: origins(),
      expectedRPID: rpID(),
      requireUserVerification: true,
    });
    if (!verified || !registrationInfo) return null;
    const c = registrationInfo.credential;
    return {
      credentialId: c.id,
      publicKey: isoBase64URL.fromBuffer(c.publicKey),
      counter: c.counter,
      transports: response?.response?.transports || c.transports || [],
    };
  } catch {
    return null;
  }
}
