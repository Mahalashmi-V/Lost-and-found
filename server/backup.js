import fs from "fs";
import path from "path";
import zlib from "zlib";
import mongoose from "mongoose";

const { EJSON } = mongoose.mongo.BSON; // keeps ObjectIds and dates exact
const KEEP = Number(process.env.BACKUP_KEEP) || 14;

// Write every collection to <dir>/lostfound-YYYY-MM-DD-HHMM.json.gz and keep the newest 14.
// Needs an open mongoose connection.
export async function backupNow(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const db = mongoose.connection.db;
  const out = { createdAt: new Date(), database: db.databaseName, collections: {} };
  for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) {
    if (name.startsWith("system.")) continue;
    out.collections[name] = await db.collection(name).find().toArray();
  }
  // e.g. 2026-12-02-10-30-15-123 (to the millisecond, so two backups never overwrite each other)
  const stamp = new Date().toISOString().slice(0, 23).replace(/[:T.]/g, "-");
  const file = path.join(dir, `lostfound-${stamp}.json.gz`);
  fs.writeFileSync(file, zlib.gzipSync(EJSON.stringify(out, { relaxed: false })));

  const old = fs.readdirSync(dir).filter((f) => /^lostfound-.*\.json\.gz$/.test(f)).sort().reverse().slice(KEEP);
  for (const f of old) fs.unlinkSync(path.join(dir, f));
  return file;
}

// Replace the database contents with a backup file. Returns { collection: count }.
export async function restoreFrom(file) {
  const data = EJSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString("utf8"), { relaxed: false });
  const db = mongoose.connection.db;
  const counts = {};
  for (const [name, docs] of Object.entries(data.collections)) {
    await db.collection(name).deleteMany({});
    if (docs.length) await db.collection(name).insertMany(docs);
    counts[name] = docs.length;
  }
  return { createdAt: data.createdAt, counts };
}
