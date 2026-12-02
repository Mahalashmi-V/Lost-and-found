// Shrink a photo in the browser before uploading it: phone photos are often 3–8 MB.
// Long side is capped at `maxSide` px and it is re-encoded as JPEG.
// Anything the browser can't draw (e.g. HEIC on some PCs) or that is already small
// is returned unchanged — the server still enforces its 5 MB limit.
export async function resizeImage(file, maxSide = 1600, quality = 0.82) {
  if (!file || !file.type.startsWith("image/") || file.type === "image/gif") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 600 * 1024) { bitmap.close?.(); return file; }

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob || blob.size >= file.size) return file; // resizing didn't help
    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], name, { type: "image/jpeg" });
  } catch {
    return file;
  }
}

export const resizeAll = (files) => Promise.all([...files].map((f) => resizeImage(f)));

// "2.4 MB" / "380 KB"
export const fmtSize = (bytes) => (bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`);
