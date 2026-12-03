// Face recognition for the admin's second sign-in step.
//
// The browser turns the camera image into a "face descriptor": 128 numbers that describe
// the shape of a face (no photo is ever sent or stored). Here we only compare those
// numbers: two scans of the same person are close together, different people are far apart.
// Stored samples are encrypted at rest (AES-256-GCM) because they are biometric data.

import { encrypt, decrypt } from "./security.js";

export const FACE_DIM = 128;
// Euclidean distance below which two descriptors count as the same person.
// face-api's usual value is 0.6; 0.45 is stricter (fewer look-alikes accepted).
export const MATCH_THRESHOLD = () => Number(process.env.FACE_MATCH_THRESHOLD) || 0.45;
// A live camera scan never reproduces a stored sample exactly. Anything this close
// is a copied/replayed descriptor, not a real scan.
const REPLAY_DISTANCE = 0.03;
// Samples taken during set-up must all look like the same person
const ENROL_CONSISTENCY = 0.55;
export const MIN_SAMPLES = 3;
export const MAX_SAMPLES = 8;

export function isDescriptor(d) {
  return Array.isArray(d) && d.length === FACE_DIM && d.every((x) => typeof x === "number" && Number.isFinite(x) && Math.abs(x) <= 2);
}

export const distance = (a, b) => Math.sqrt(a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0));

// Check a set of enrolment samples; returns an error message or null
export function enrolProblem(samples) {
  if (!Array.isArray(samples) || samples.length < MIN_SAMPLES || samples.length > MAX_SAMPLES)
    return `Send between ${MIN_SAMPLES} and ${MAX_SAMPLES} face scans`;
  if (!samples.every(isDescriptor)) return "Those face scans aren't valid";
  for (let i = 0; i < samples.length; i++)
    for (let j = i + 1; j < samples.length; j++)
      if (distance(samples[i], samples[j]) > ENROL_CONSISTENCY)
        return "The scans don't look like the same person. Make sure only you are in front of the camera and try again.";
  return null;
}

export const sealSamples = (samples) => encrypt(JSON.stringify(samples.map((s) => s.map((x) => Math.round(x * 1e6) / 1e6))));
export const openSamples = (blob) => JSON.parse(decrypt(blob));

// Compare a login scan with the stored samples
export function matchFace(samples, d) {
  const best = Math.min(...samples.map((s) => distance(s, d)));
  if (best < REPLAY_DISTANCE) return { ok: false, replay: true, best };
  return { ok: best <= MATCH_THRESHOLD(), replay: false, best };
}
