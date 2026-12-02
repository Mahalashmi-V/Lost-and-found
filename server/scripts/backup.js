// Usage: npm run backup            -> writes to ./backups (or BACKUP_DIR)
import dotenv from "dotenv";
import mongoose from "mongoose";
import { backupNow } from "../backup.js";

dotenv.config();
await mongoose.connect(process.env.MONGO_URI);
const file = await backupNow(process.env.BACKUP_DIR || "./backups");
console.log("Backup written:", file);
await mongoose.disconnect();
