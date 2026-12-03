import multer from "multer";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import mongoose from "mongoose";
import { storageMode } from "../config.js";

// Photos are stored either inside MongoDB (GridFS — survives redeploys on hosting
// services whose disks are wiped) or in server/uploads (local development).
// Either way they're served at /uploads/<name>, so stored paths look the same.

// Only real image types; the file name's extension comes from this list, never from
// the uploader (so "x.html" can't be uploaded and then served as a web page).
export const IMAGE_TYPES = {
  "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif",
  "image/heic": ".heic", "image/heif": ".heif", "image/avif": ".avif",
};
export const contentTypeFor = (name) =>
  Object.entries(IMAGE_TYPES).find(([, ext]) => path.extname(name).toLowerCase() === ext)?.[0] || "application/octet-stream";

const newName = (mimetype) => `${Date.now()}-${crypto.randomBytes(5).toString("hex")}${IMAGE_TYPES[mimetype]}`;

export const photoBucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: "photos" });

// multer storage engine that writes straight into GridFS
const gridStorage = {
  _handleFile(req, file, cb) {
    const filename = newName(file.mimetype);
    const up = photoBucket().openUploadStream(filename, { contentType: file.mimetype });
    file.stream.pipe(up).on("error", cb).on("finish", () => cb(null, { filename, gridId: up.id }));
  },
  _removeFile(req, file, cb) {
    photoBucket().delete(file.gridId).then(() => cb(null), () => cb(null));
  },
};

const diskStorage = multer.diskStorage({
  destination: "uploads/",
  filename: (req, file, cb) => cb(null, newName(file.mimetype)),
});

// Image uploads: max 5 MB, images only
export const imageUpload = multer({
  storage: {
    _handleFile: (req, file, cb) => (storageMode() === "gridfs" ? gridStorage : diskStorage)._handleFile(req, file, cb),
    _removeFile: (req, file, cb) => (file.gridId ? gridStorage : diskStorage)._removeFile(req, file, cb),
  },
  limits: { fileSize: 5 * 1024 * 1024, files: 6 },
  fileFilter: (req, file, cb) => (IMAGE_TYPES[file.mimetype] ? cb(null, true) : cb(new Error("Images only"))),
});

// Delete a previously uploaded photo given its web path ("/uploads/123.jpg").
// Looks in both places, so photos from before a storage switch are cleaned up too.
export function removeFile(webPath) {
  if (!webPath) return;
  const name = path.basename(webPath);
  fs.unlink(path.join("uploads", name), () => {});
  if (mongoose.connection.readyState === 1)
    photoBucket().find({ filename: name }).toArray()
      .then((files) => Promise.all(files.map((f) => photoBucket().delete(f._id))))
      .catch(() => {});
}

// Does this photo exist (either storage)? Used by tests / admin tools.
export async function photoExists(webPath) {
  const name = path.basename(webPath || "");
  if (!name) return false;
  if (fs.existsSync(path.join("uploads", name))) return true;
  if (mongoose.connection.readyState !== 1) return false;
  return (await photoBucket().find({ filename: name }).limit(1).toArray()).length > 0;
}

// Express handler: serve /uploads/<name> from GridFS, falling through to the disk folder
export async function servePhoto(req, res, next) {
  const name = path.basename(req.params.name || "");
  if (!/^[\w.-]+$/.test(name) || mongoose.connection.readyState !== 1) return next();
  try {
    const [file] = await photoBucket().find({ filename: name }).limit(1).toArray();
    if (!file) return next();
    res.set({
      "Content-Type": IMAGE_TYPES[file.contentType] ? file.contentType : "application/octet-stream",
      "Content-Length": file.length,
      "Cache-Control": "public, max-age=31536000, immutable", // names are unique, so cache forever
      "Content-Disposition": "inline",
    });
    photoBucket().openDownloadStream(file._id).on("error", () => res.end()).pipe(res);
  } catch {
    next();
  }
}
