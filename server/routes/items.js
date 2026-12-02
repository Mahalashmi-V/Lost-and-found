import express from "express";
import Item, { CATEGORIES } from "../models/Item.js";
import Claim from "../models/Claim.js";
import LostReport from "../models/LostReport.js";
import { reportsForItem } from "../match.js";
import { notifyMember, reportOwner } from "../notify.js";
import auth, { requireRecentAuth } from "../middleware/auth.js";
import { audit } from "../audit.js";
import { imageUpload, removeFile } from "../middleware/upload.js";
import { wrap, escapeRegex, checkId, str } from "../utils.js";

const router = express.Router();

export const MAX_PHOTOS = 5;

// Accept photos as "images" (several) and/or "image" (one, older clients)
const photoFields = imageUpload.fields([{ name: "images", maxCount: MAX_PHOTOS }, { name: "image", maxCount: 1 }]);
const uploadedPaths = (req) =>
  [...(req.files?.image || []), ...(req.files?.images || [])].map((f) => `/uploads/${f.filename}`);

// Items saved before multiple photos existed only have `image`
const photosOf = (item) => (item.images?.length ? [...item.images] : item.image ? [item.image] : []);

// Parse "YYYY-MM-DD" into a Date (UTC); endOfDay moves it to 23:59:59.999.
const parseDay = (v, endOfDay = false) => {
  const s = str(v, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
  return isNaN(d) ? null : d;
};

// Build a Mongo filter from ?q, category, location, from, to, status.
// defaultStatus applies when ?status is missing; "all" disables the status filter.
function buildFilter(query, defaultStatus) {
  const filter = {};
  const q = str(query.q);
  if (q) {
    const re = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ title: re }, { description: re }, { locationFound: re }];
  }
  const category = str(query.category);
  if (CATEGORIES.includes(category)) filter.category = category;

  const location = str(query.location);
  if (location) filter.locationFound = new RegExp(escapeRegex(location), "i");

  const from = parseDay(query.from);
  const to = parseDay(query.to, true);
  if (from || to) {
    filter.dateFound = {};
    if (from) filter.dateFound.$gte = from;
    if (to) filter.dateFound.$lte = to;
  }

  const status = str(query.status) || defaultStatus;
  if (["available", "reserved", "claimed", "disposed"].includes(status)) filter.status = status;
  return filter;
}

// Public: category list for dropdowns
router.get("/categories", (req, res) => res.json(CATEGORIES));

// Public: list items. Defaults to available items only; ?status=all shows everything
// except donated / disposed items. privateNotes and claimant details are never included.
router.get("/", wrap(async (req, res) => {
  const filter = buildFilter(req.query, "available");
  if (!filter.status || filter.status === "disposed") filter.status = { $ne: "disposed" };
  const items = await Item.find(filter)
    .select("-claimedBy -disposal")
    .sort({ dateFound: -1, createdAt: -1 });
  res.json(items);
}));

// Admin: list all items with private notes, pending-request counts and possible owners
router.get("/admin", auth, wrap(async (req, res) => {
  const items = await Item.find(buildFilter(req.query, "all"))
    .select("+privateNotes")
    .sort({ createdAt: -1 })
    .lean();
  const counts = await Claim.aggregate([
    { $match: { status: "pending", item: { $in: items.map((i) => i._id) } } },
    { $group: { _id: "$item", n: { $sum: 1 } } },
  ]);
  const byId = Object.fromEntries(counts.map((c) => [String(c._id), c.n]));
  const openReports = await LostReport.find({ status: "open" }).lean();
  res.json(items.map((i) => ({
    ...i,
    pendingClaims: byId[String(i._id)] || 0,
    possibleOwners: i.status === "available" ? reportsForItem(i, openReports).length : 0,
  })));
}));

// Admin: add item. Multipart: fields + up to 5 photos ("images"; "image" also accepted)
router.post("/", auth, photoFields, wrap(async (req, res) => {
  const photos = uploadedPaths(req);
  if (photos.length > MAX_PHOTOS) {
    photos.forEach(removeFile);
    return res.status(400).json({ message: `At most ${MAX_PHOTOS} photos per item` });
  }
  const { title, description, category, locationFound, dateFound, privateNotes } = req.body;
  try {
    const item = await Item.create({
      title, description, locationFound, privateNotes,
      category: category || undefined,
      dateFound: dateFound || undefined, // empty string would fail Date casting
      images: photos,
      image: photos[0] || "",
    });
    const openReports = await LostReport.find({ status: "open" }).lean();
    const matches = reportsForItem(item.toObject(), openReports);
    for (const { report } of matches)
      await notifyMember(reportOwner(report), {
        type: "match_found",
        title: `Something like your "${report.title}" was handed in`,
        body: `"${item.title}"${item.locationFound ? ` found at ${item.locationFound}` : ""}. Check your lost reports to see if it's yours.`,
      });
    audit(req, "item.create", { targetType: "item", targetId: item._id, summary: `Uploaded "${item.title}"`, meta: { photos: photos.length } });
    res.status(201).json({ ...item.toObject(), possibleOwners: matches.length });
  } catch (err) {
    photos.forEach(removeFile); // don't orphan the uploads
    throw err;
  }
}));

// Admin: edit item. Multipart: any subset of fields, plus
//   images ................. photos to ADD
//   image .................. one photo that REPLACES all existing ones (older clients)
//   removeImages ........... JSON array of photo paths to remove
//   removeImage=true ....... remove ALL photos (older clients)
//   coverImage ............. path of an existing photo to make the cover (first)
router.put("/:id", auth, checkId, photoFields, wrap(async (req, res) => {
  const added = uploadedPaths(req);
  try {
    const item = await Item.findById(req.params.id).select("+privateNotes");
    if (!item) {
      added.forEach(removeFile);
      return res.status(404).json({ message: "Item not found" });
    }

    for (const key of ["title", "description", "category", "locationFound", "privateNotes"]) {
      if (req.body[key] !== undefined) item[key] = req.body[key];
    }
    if (req.body.dateFound) item.dateFound = req.body.dateFound;

    // Allow correcting a mistaken "reserved" / "returned" / "disposed" state: back to available,
    // and the claim that reserved or collected it is cancelled.
    let reopened = false;
    if (req.body.status === "available" && item.status !== "available") {
      item.status = "available";
      item.claimedBy = undefined;
      item.disposal = undefined;
      reopened = true;
    }

    // Photos
    const before = photosOf(item);
    let keep = before;
    // A single "image" (older clients' "Replace photo") replaces all photos
    const replacing = req.files?.image?.length && !req.files?.images?.length;
    if (req.body.removeImage === "true" || replacing) keep = [];
    else if (req.body.removeImages) {
      let remove = [];
      try { remove = JSON.parse(req.body.removeImages); } catch { /* ignore bad JSON */ }
      if (Array.isArray(remove)) keep = before.filter((p) => !remove.includes(p));
    }
    let photos = [...keep, ...added];
    if (photos.length > MAX_PHOTOS) {
      added.forEach(removeFile);
      return res.status(400).json({ message: `At most ${MAX_PHOTOS} photos per item (it has ${keep.length})` });
    }
    const cover = str(req.body.coverImage, 200);
    if (cover && photos.includes(cover)) photos = [cover, ...photos.filter((p) => p !== cover)];
    item.images = photos;
    item.image = photos[0] || "";

    const changed = item.modifiedPaths().filter((p) => !p.includes("."));
    await item.save();
    audit(req, reopened ? "item.reopen" : "item.update", {
      targetType: "item", targetId: item._id,
      summary: reopened ? `Made "${item.title}" available again` : `Edited "${item.title}"`, meta: { changed },
    });
    if (reopened)
      await Claim.updateMany(
        { item: item._id, status: { $in: ["approved", "collected"] } },
        { status: "cancelled", cancelledBy: "admin", cancelledAt: new Date(), adminNote: "The Admin Office made the item available again" }
      );
    before.filter((p) => !photos.includes(p)).forEach(removeFile);
    res.json(item);
  } catch (err) {
    added.forEach(removeFile);
    throw err;
  }
}));

// Admin: mark as claimed directly (walk-in at the office, no online request)
// Only for available items: a reserved item must be handed over (or its approval cancelled) instead.
router.patch("/:id/claim", auth, checkId, wrap(async (req, res) => {
  const now = new Date();
  const item = await Item.findOneAndUpdate(
    { _id: req.params.id, status: "available" },
    {
      status: "claimed",
      claimedBy: { name: str(req.body?.name) || "Walk-in", claimedAt: now, handedOverBy: req.user.username || "admin" },
    },
    { new: true }
  );
  if (!item) {
    const existing = await Item.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: "Item not found" });
    return res.status(409).json({
      message: existing.status === "reserved"
        ? `This item is reserved for ${existing.claimedBy?.name}. Hand it over from their claim, or cancel the approval first.`
        : existing.status === "disposed" ? "This item has been donated / disposed of"
        : "This item has already been returned",
    });
  }
  await Claim.updateMany(
    { item: item._id, status: "pending" },
    { status: "rejected", adminNote: "Item was claimed at the office", reviewedAt: new Date() }
  );
  audit(req, "item.walk_in", { targetType: "item", targetId: item._id, summary: `Marked "${item.title}" as returned (walk-in)` });
  res.json(item);
}));

// ===================== Trash =====================
const TRASH_DAYS = 30;

// Admin: move an item to the Trash (restorable for 30 days). Open requests on it are closed.
router.delete("/:id", auth, requireRecentAuth, checkId, wrap(async (req, res) => {
  const item = await Item.findById(req.params.id);
  if (!item) return res.status(404).json({ message: "Item not found" });
  const now = new Date();
  item.statusBeforeDelete = item.status;
  item.deletedAt = now;
  item.deletedBy = req.user.username;
  await item.save();
  await Claim.updateMany(
    { item: item._id, status: { $in: ["pending", "approved"] } },
    { status: "cancelled", cancelledBy: "admin", cancelledAt: now, adminNote: "The item was removed by the Admin Office" }
  );
  audit(req, "item.delete", { targetType: "item", targetId: item._id, summary: `Moved "${item.title}" to the Trash` });
  res.json({ message: `Moved to the Trash — it can be restored for ${TRASH_DAYS} days` });
}));

// Admin: what's in the Trash
router.get("/trash/list", auth, wrap(async (req, res) => {
  const items = await Item.find({ deletedAt: { $ne: null } }).setOptions({ withDeleted: true }).sort({ deletedAt: -1 }).lean();
  res.json(items.map((i) => ({ ...i, purgeAt: new Date(new Date(i.deletedAt).getTime() + TRASH_DAYS * 86400000) })));
}));

// Admin: put an item back exactly as it was
router.post("/:id/restore", auth, checkId, wrap(async (req, res) => {
  const item = await Item.findOne({ _id: req.params.id, deletedAt: { $ne: null } }).setOptions({ withDeleted: true });
  if (!item) return res.status(404).json({ message: "That item isn't in the Trash" });
  item.deletedAt = undefined;
  item.deletedBy = undefined;
  item.status = item.statusBeforeDelete || "available";
  item.statusBeforeDelete = undefined;
  await item.save();
  audit(req, "item.restore", { targetType: "item", targetId: item._id, summary: `Restored "${item.title}" from the Trash` });
  res.json(item);
}));

// Admin: delete permanently now (photos and requests too). Needs re-confirmation.
router.delete("/:id/purge", auth, requireRecentAuth, checkId, wrap(async (req, res) => {
  const item = await Item.findOneAndDelete({ _id: req.params.id, deletedAt: { $ne: null } }).setOptions({ withDeleted: true });
  if (!item) return res.status(404).json({ message: "Only items in the Trash can be deleted permanently" });
  photosOf(item).forEach(removeFile);
  await Claim.deleteMany({ item: item._id });
  audit(req, "item.purge", { targetType: "item", targetId: item._id, summary: `Permanently deleted "${item.title}"` });
  res.json({ message: "Deleted permanently" });
}));

// Empty items that have been in the Trash for more than 30 days (runs daily)
export async function purgeTrash() {
  const cutoff = new Date(Date.now() - TRASH_DAYS * 86400000);
  const old = await Item.find({ deletedAt: { $lt: cutoff } }).setOptions({ withDeleted: true });
  for (const item of old) {
    await Item.deleteOne({ _id: item._id, deletedAt: { $ne: null } }).setOptions({ withDeleted: true });
    photosOf(item).forEach(removeFile);
    await Claim.deleteMany({ item: item._id });
    audit("system", "item.purge", { targetType: "item", targetId: item._id, summary: `Trash emptied: "${item.title}" (deleted over ${TRASH_DAYS} days ago)` });
  }
  return old.length;
}

export default router;
