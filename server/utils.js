import mongoose from "mongoose";

// Wrap async handlers so rejected promises reach the error middleware (Express 4).
export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Escape regex special characters so user input is matched literally.
export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Reject malformed ids up front instead of letting Mongoose throw a CastError.
export const checkId = (req, res, next) =>
  mongoose.isValidObjectId(req.params.id)
    ? next()
    : res.status(400).json({ message: "Invalid id" });

// Read a query param as a trimmed, length-capped string ("" if missing or not a string).
export const str = (v, max = 100) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// Parse a date of birth: YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY or DD.MM.YYYY -> Date at UTC midnight.
// Returns null if invalid, impossible (e.g. 31-02-2005) or outside 1900..today.
export function parseDob(value) {
  const s = str(value, 20);
  let y, m, d;
  let match = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) [, y, m, d] = match;
  else if ((match = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) [, d, m, y] = match;
  else return null;
  const date = new Date(Date.UTC(+y, +m - 1, +d));
  const valid =
    date.getUTCFullYear() === +y && date.getUTCMonth() === +m - 1 && date.getUTCDate() === +d &&
    +y >= 1900 && date <= new Date();
  return valid ? date : null;
}

// Simple in-memory limiter for login attempts (resets when the server restarts).
// Each key may fail `max` times per `windowMs`; a successful login clears it.
export function makeLimiter(max, windowMs) {
  const hits = new Map();
  const get = (key) => {
    const h = hits.get(key);
    if (h && Date.now() - h.start > windowMs) { hits.delete(key); return null; }
    return h;
  };
  return {
    blocked: (key) => (get(key)?.count || 0) >= max,
    retryAfter: (key) => { const h = get(key); return h ? Math.ceil((h.start + windowMs - Date.now()) / 1000) : 0; },
    fail: (key) => { const h = get(key); if (h) h.count++; else hits.set(key, { count: 1, start: Date.now() }); },
    clear: (key) => hits.delete(key),
  };
}

// Minimal CSV parser: handles quoted fields, "" escapes, commas and newlines in quotes.
export function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim()));
}
