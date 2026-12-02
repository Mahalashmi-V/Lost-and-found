// Quick connectivity check: node check-db.js
import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config();
try {
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
  await mongoose.connection.db.admin().ping();
  const cols = await mongoose.connection.db.listCollections().toArray();
  console.log(`Connected to database "${mongoose.connection.name}". Collections: ${cols.map((c) => c.name).join(", ") || "(none yet)"}`);
} catch (err) {
  console.error("Connection failed:", err.name, "-", err.message.split("\n")[0]);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
