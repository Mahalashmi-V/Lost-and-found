// Usage: npm run restore -- backups/lostfound-2026-12-02-10-30.json.gz --yes
// Replaces EVERYTHING in the database with the backup. A fresh backup of the
// current data is taken first, so a mistaken restore can itself be undone.
import dotenv from "dotenv";
import mongoose from "mongoose";
import { backupNow, restoreFrom } from "../backup.js";

dotenv.config();
const [file, confirm] = process.argv.slice(2);
if (!file || confirm !== "--yes") {
  console.log("Usage: npm run restore -- <backup-file.json.gz> --yes\nThis replaces all current data.");
  process.exit(1);
}
await mongoose.connect(process.env.MONGO_URI);
const safety = await backupNow(process.env.BACKUP_DIR || "./backups");
console.log("Safety backup of current data:", safety);
const { createdAt, counts } = await restoreFrom(file);
console.log(`Restored backup from ${new Date(createdAt).toLocaleString()}:`, counts);
await mongoose.disconnect();
