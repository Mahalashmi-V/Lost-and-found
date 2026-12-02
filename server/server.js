import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import dotenv from "dotenv";
import fs from "fs";
import authRoutes from "./routes/auth.js";
import itemRoutes, { purgeTrash } from "./routes/items.js";
import claimRoutes from "./routes/claims.js";
import studentRoutes from "./routes/students.js";
import facultyRoutes from "./routes/faculty.js";
import reportRoutes from "./routes/reports.js";
import notificationRoutes from "./routes/notifications.js";
import cleanupRoutes from "./routes/cleanup.js";
import statsRoutes from "./routes/stats.js";
import profileRoutes from "./routes/profile.js";
import securityRoutes from "./routes/security.js";
import { seedAdmin } from "./models/Admin.js";
import { checkSecrets } from "./security.js";
import { origins } from "./passkeys.js";
import { backupNow } from "./backup.js";

dotenv.config();
checkSecrets(); // refuse to start with weak / missing secrets
fs.mkdirSync("uploads", { recursive: true });

const app = express();
app.disable("x-powered-by");
// Behind a reverse proxy (Render, Nginx...) set TRUST_PROXY=1 so client IPs are correct
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);

// ---------- Security headers ----------
app.use(helmet({
  // Photos are shown by the website on another port/domain
  crossOriginResourcePolicy: { policy: "cross-origin" },
  contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], imgSrc: ["'self'"], frameAncestors: ["'none'"] } },
}));

// ---------- Only our own website may call the API (with cookies) ----------
const allowed = origins();
app.use(cors({
  origin: (origin, cb) => cb(null, !origin || allowed.includes(origin)),
  credentials: true,
}));
// Cross-site request check: a browser always sends Origin on POST/PUT/PATCH/DELETE.
// Anything from a foreign site is refused even if a cookie would be sent.
app.use((req, res, next) => {
  const unsafe = !["GET", "HEAD", "OPTIONS"].includes(req.method);
  const origin = req.headers.origin;
  if (unsafe && origin && !allowed.includes(origin))
    return res.status(403).json({ message: "Requests from other websites are not allowed" });
  next();
});

app.use(cookieParser());
app.use(express.json({ limit: "200kb" }));

// ---------- Rate limits ----------
// Generous enough for a whole campus behind one IP; stops scripted flooding.
app.use("/api/", rateLimit({ windowMs: 60_000, limit: Number(process.env.RATE_LIMIT_PER_MIN) || 600, standardHeaders: "draft-7", legacyHeaders: false,
  message: { message: "Too many requests. Please slow down and try again in a minute." } }));
app.use("/api/auth/", rateLimit({ windowMs: 60_000, limit: Number(process.env.AUTH_RATE_LIMIT_PER_MIN) || 120, standardHeaders: "draft-7", legacyHeaders: false,
  message: { message: "Too many sign-in attempts from this network. Try again in a minute." } }));

app.use("/uploads", express.static("uploads", { dotfiles: "deny", index: false }));

app.use("/api/auth", authRoutes);
app.use("/api/items", itemRoutes);
app.use("/api/claims", claimRoutes);
app.use("/api/students", studentRoutes);
app.use("/api/faculty", facultyRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/cleanup", cleanupRoutes);
app.use("/api/stats", statsRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/security", securityRoutes);

app.use("/api", (req, res) => res.status(404).json({ message: "Not found" }));

// Central error handler: validation, upload and unexpected errors
app.use((err, req, res, next) => {
  if (err.name === "ValidationError" || err.name === "CastError") return res.status(400).json({ message: err.message });
  if (err.code === 11000) return res.status(409).json({ message: "That record already exists" });
  if (err.type === "entity.parse.failed") return res.status(400).json({ message: "Invalid JSON" });
  if (err.type === "entity.too.large") return res.status(413).json({ message: "Request too large" });
  if (err.name === "MulterError" || err.message === "Images only" || err.message === "Please upload a .csv file")
    return res.status(400).json({ message: err.message });
  console.error(err);
  res.status(500).json({ message: "Server error" }); // never leak internals
});

mongoose
  .connect(process.env.MONGO_URI)
  .then(async () => {
    await seedAdmin();
    app.listen(process.env.PORT, () => console.log(`Server running on port ${process.env.PORT}`));

    // Housekeeping: empty items out of the Trash after 30 days; daily backup if BACKUP_DIR is set
    const daily = async () => {
      await purgeTrash().catch((e) => console.warn("trash purge failed:", e.message));
      if (process.env.BACKUP_DIR)
        await backupNow(process.env.BACKUP_DIR).then((f) => console.log("Backup written:", f)).catch((e) => console.warn("backup failed:", e.message));
    };
    setTimeout(daily, 10_000);
    setInterval(daily, 24 * 60 * 60 * 1000);
  })
  .catch((err) => console.error(err));
