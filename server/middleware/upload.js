import multer from "multer";
import path from "path";
import fs from "fs";

// Image uploads (max 5 MB, images only), saved to uploads/ with a timestamp name.
export const imageUpload = multer({
  storage: multer.diskStorage({
    destination: "uploads/",
    filename: (req, file, cb) =>
      cb(null, Date.now() + "-" + Math.round(Math.random() * 1e6) + path.extname(file.originalname)),
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) =>
    file.mimetype.startsWith("image/") ? cb(null, true) : cb(new Error("Images only")),
});

// Delete a previously uploaded file given its web path ("/uploads/123.jpg")
export const removeFile = (webPath) => { if (webPath) fs.unlink("." + webPath, () => {}); };
