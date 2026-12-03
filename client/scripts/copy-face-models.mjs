// Copies the face recognition models the admin face sign-in needs into public/face-models,
// so the website serves them itself (no third-party downloads, strict CSP keeps working).
// Runs automatically before `npm run dev` and `npm run build`.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, "../node_modules/@vladmandic/face-api/model");
const dest = path.resolve(here, "../public/face-models");
const MODELS = ["tiny_face_detector_model", "face_landmark_68_model", "face_recognition_model"];

fs.mkdirSync(dest, { recursive: true });
for (const m of MODELS)
  for (const f of [`${m}-weights_manifest.json`, `${m}.bin`]) {
    const from = path.join(src, f), to = path.join(dest, f);
    if (!fs.existsSync(from)) { console.error(`Missing ${from} — run npm install`); process.exit(1); }
    if (!fs.existsSync(to) || fs.statSync(to).size !== fs.statSync(from).size) fs.copyFileSync(from, to);
  }
