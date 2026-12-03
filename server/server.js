import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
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
import { origins, isProd, appUrl, storageMode, trustProxy } from "./config.js";
import { servePhoto } from "./middleware/upload.js";
import { backupNow } from "./backup.js";

dotenv.config({ quiet: true });
checkSecrets(); // refuse to start with weak / missing secrets
fs.mkdirSync("uploads", { recursive: true });

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST = path.resolve(__dirname, "../client/dist");
const servingWebsite = fs.existsSync(path.join(CLIENT_DIST, "index.html"));

const app = express();
let dbReady = false; // true once MongoDB is connected and the admin account is seeded
app.disable("x-powered-by");
// Behind a hosting proxy (Render, Railway, Nginx) client IPs and https come from headers
if (trustProxy()) app.set("trust proxy", Number(trustProxy()) || trustProxy());

// ---------- Production: always https ----------
if (isProd())
  app.use((req, res, next) =>
    req.headers["x-forwarded-proto"] === "http" ? res.redirect(301, `https://${req.headers.host}${req.originalUrl}`) : next());

// ---------- Security headers (also protect the website pages) ----------
app.use(helmet({
  crossOriginResourcePolicy: { policy: "same-site" },
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"], // React style={} attributes
      imgSrc: ["'self'", "data:", "blob:"],      // QR codes, photo previews
      fontSrc: ["'self'", "data:"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      ...(appUrl().startsWith("https://") ? { upgradeInsecureRequests: [] } : {}),
    },
  },
}));

// ---------- Only our own website may call the API (with cookies) ----------
const allowed = origins();
const selfOrigin = (req) => `${req.protocol}://${req.get("host")}`;
const originOk = (req, origin) => !origin || allowed.includes(origin) || origin === selfOrigin(req);
app.use((req, res, next) => cors({ origin: (o, cb) => cb(null, originOk(req, o)), credentials: true })(req, res, next));
// Cross-site request check: a browser always sends Origin on POST/PUT/PATCH/DELETE.
// Anything from a foreign site is refused even if a cookie would be sent.
app.use((req, res, next) => {
  const unsafe = !["GET", "HEAD", "OPTIONS"].includes(req.method);
  if (unsafe && !originOk(req, req.headers.origin))
    return res.status(403).json({ message: "Requests from other websites are not allowed" });
  next();
});

// While the database is unreachable, answer clearly instead of hanging or failing vaguely
app.use("/api", (req, res, next) => {
  if (req.path === "/health" || (dbReady && mongoose.connection.readyState === 1)) return next();
  res.status(503).json({ message: "The database is not reachable right now. Please try again in a moment." });
});

app.use(cookieParser());
app.use(express.json({ limit: "200kb" }));

// ---------- Health check (for the hosting service) ----------
app.get("/api/health", (req, res) => {
  const db = dbReady && mongoose.connection.readyState === 1;
  res.status(db ? 200 : 503).json({ status: db ? "ok" : "starting", db, storage: storageMode() });
});

// ---------- Rate limits ----------
// Generous enough for a whole campus behind one IP; stops scripted flooding.
app.use("/api/", rateLimit({ windowMs: 60_000, limit: Number(process.env.RATE_LIMIT_PER_MIN) || 600, standardHeaders: "draft-7", legacyHeaders: false,
  message: { message: "Too many requests. Please slow down and try again in a minute." } }));
app.use("/api/auth/", rateLimit({ windowMs: 60_000, limit: Number(process.env.AUTH_RATE_LIMIT_PER_MIN) || 120, standardHeaders: "draft-7", legacyHeaders: false,
  message: { message: "Too many sign-in attempts from this network. Try again in a minute." } }));

// ---------- Photos: MongoDB (GridFS) first, then the local uploads folder ----------
app.get("/uploads/:name", servePhoto);
app.use("/uploads", express.static("uploads", {
  dotfiles: "deny", index: false, maxAge: "365d", immutable: true,
  setHeaders: (res) => res.set("Content-Disposition", "inline"),
}));
app.use("/uploads", (req, res) => res.status(404).end());

// ---------- API ----------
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

// ---------- Website (the built React app), when client/dist exists ----------
if (servingWebsite) {
  // Hashed files in /assets never change -> cache for a year; everything else revalidates
  app.use(express.static(CLIENT_DIST, {
    index: false,
    setHeaders: (res, file) => res.set("Cache-Control", file.includes(`${path.sep}assets${path.sep}`) ? "public, max-age=31536000, immutable" : "no-cache"),
  }));
  // Any other page (/dashboard, /admin, /profile ...) is handled by the React router
  app.get(/^\/(?!api\/|uploads\/).*/, (req, res) => {
    res.set("Cache-Control", "no-cache");
    res.sendFile(path.join(CLIENT_DIST, "index.html"));
  });
}

// Central error handler: validation, upload and unexpected errors
app.use((err, req, res, next) => {
  if (err.name === "ValidationError" || err.name === "CastError") return res.status(400).json({ message: err.message });
  if (err.code === 11000) return res.status(409).json({ message: "That record already exists" });
  if (err.type === "entity.parse.failed") return res.status(400).json({ message: "Invalid JSON" });
  if (err.type === "entity.too.large") return res.status(413).json({ message: "Request too large" });
  if (err.name === "MulterError" || err.message === "Images only" || err.message === "Please upload a .csv file")
    return res.status(400).json({ message: err.message === "File too large" ? "Photos must be under 5 MB" : err.message });
  console.error(err);
  res.status(500).json({ message: "Server error" }); // never leak internals
});

// ---------- Start ----------
const PORT = Number(process.env.PORT) || 5000;

if (!process.env.MONGO_URI) {
  console.error("\nMONGO_URI is not set — add your MongoDB connection string to server/.env\n");
  process.exit(1);
}

// Start answering right away (health checks, a clear "database unreachable" message),
// and keep trying the database until it accepts us — no restart needed once Atlas allows this IP.
const server = app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`  mode: ${isProd() ? "production" : "development"} · photos: ${storageMode()} · website: ${servingWebsite ? "served from client/dist" : "not built (use the Vite dev server)"}`);
  if (isProd() && !appUrl()) console.warn("  ! APP_URL is not set — set it to your public https address");
});

const RETRY_SECONDS = 15;
let started = false;
async function connectDb(attempt = 1) {
  try {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 20_000 });
  } catch (err) {
    console.error(`\nCould not connect to MongoDB (attempt ${attempt}): ${err.message.split("\n")[0]}`);
    if (/whitelist|ip|ReplicaSetNoPrimary|SSL|TLS/i.test(err.message))
      console.error("-> In MongoDB Atlas, open Network Access and allow this server's IP address.");
    else if (/auth/i.test(err.message))
      console.error("-> Check the database username and password in MONGO_URI.");
    console.error(`   Trying again in ${RETRY_SECONDS} seconds...`);
    setTimeout(() => connectDb(attempt + 1), RETRY_SECONDS * 1000);
    return;
  }
  console.log("MongoDB connected");
  if (started) return;
  started = true;
  await seedAdmin();
  dbReady = true;
  console.log("Ready: sign-in and registration are available");

  // Housekeeping: empty items out of the Trash after 30 days; daily backup if BACKUP_DIR is set
  const daily = async () => {
    await purgeTrash().catch((e) => console.warn("trash purge failed:", e.message));
    if (process.env.BACKUP_DIR)
      await backupNow(process.env.BACKUP_DIR).then((f) => console.log("Backup written:", f)).catch((e) => console.warn("backup failed:", e.message));
  };
  setTimeout(daily, 10_000);
  setInterval(daily, 24 * 60 * 60 * 1000);
}
connectDb();

// Hosting services stop the app with SIGTERM on redeploy: finish requests, close the DB
const shutdown = () => server.close(() => mongoose.disconnect().finally(() => process.exit(0)));
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
