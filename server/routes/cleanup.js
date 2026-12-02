import express from "express";
import Item from "../models/Item.js";
import Claim from "../models/Claim.js";
import Setting, { getSettings } from "../models/Setting.js";
import auth, { requireRecentAuth } from "../middleware/auth.js";
import { audit } from "../audit.js";
import { wrap, checkId, str } from "../utils.js";
import { notifyMember, claimOwner } from "../notify.js";

const router = express.Router();
router.use(auth); // admin only

const DAY = 86400000;
const SOON_DAYS = 7;

// When an available item becomes due for clean-up
export const dueDate = (item, retentionDays) => {
  const byAge = new Date(new Date(item.dateFound || item.createdAt).getTime() + retentionDays * DAY);
  return item.keepUntil && new Date(item.keepUntil) > byAge ? new Date(item.keepUntil) : byAge;
};

// ---------- Settings ----------
router.get("/settings", wrap(async (req, res) => res.json(await getSettings())));

// Body: { retentionDays: 7..730 }
router.put("/settings", requireRecentAuth, wrap(async (req, res) => {
  const days = Number(req.body?.retentionDays);
  if (!Number.isInteger(days) || days < 7 || days > 730)
    return res.status(400).json({ message: "Choose between 7 and 730 days" });
  const s = await Setting.findByIdAndUpdate("app", { retentionDays: days }, { upsert: true, new: true, setDefaultsOnInsert: true });
  audit(req, "settings.retention", { targetType: "settings", summary: `Set clean-up period to ${days} days` });
  res.json(s);
}));

// ---------- What needs attention ----------
// overdue: available items past their due date; dueSoon: due within 7 days; disposed: last 50
router.get("/", wrap(async (req, res) => {
  const { retentionDays } = await getSettings();
  const now = Date.now();
  const [available, disposed] = await Promise.all([
    Item.find({ status: "available" }).lean(),
    Item.find({ status: "disposed" }).sort({ "disposal.at": -1 }).limit(50).lean(),
  ]);
  const withDue = available.map((i) => {
    const due = dueDate(i, retentionDays);
    return { ...i, dueDate: due, daysHeld: Math.floor((now - new Date(i.dateFound || i.createdAt)) / DAY) };
  });
  res.json({
    retentionDays,
    overdue: withDue.filter((i) => i.dueDate <= now).sort((a, b) => a.dueDate - b.dueDate),
    dueSoon: withDue.filter((i) => i.dueDate > now && i.dueDate - now <= SOON_DAYS * DAY).sort((a, b) => a.dueDate - b.dueDate),
    disposed,
  });
}));

// ---------- Donate / dispose ----------
// Body: { action: "donated" | "discarded" | "other", note? }
router.post("/:id/dispose", requireRecentAuth, checkId, wrap(async (req, res) => {
  const action = str(req.body?.action);
  if (!["donated", "discarded", "other"].includes(action))
    return res.status(400).json({ message: "action must be donated, discarded or other" });
  const now = new Date();
  const item = await Item.findOneAndUpdate(
    { _id: req.params.id, status: "available" },
    { status: "disposed", disposal: { action, note: str(req.body?.note, 300), at: now, by: req.user.username || "admin" } },
    { new: true }
  );
  if (!item) return res.status(409).json({ message: "Only available (unclaimed) items can be disposed of" });

  // Anyone still waiting on a request for it is told
  const pending = await Claim.find({ item: item._id, status: "pending" });
  await Claim.updateMany(
    { _id: { $in: pending.map((c) => c._id) } },
    { status: "rejected", adminNote: `The item was ${action === "donated" ? "donated" : "disposed of"} after going unclaimed`, reviewedAt: now }
  );
  for (const c of pending)
    await notifyMember(claimOwner(c), {
      type: "claim_rejected",
      title: `Your request for "${item.title}" was closed`,
      body: "The item went unclaimed for too long and has been cleared from the Lost & Found office.",
    });
  audit(req, "item.dispose", { targetType: "item", targetId: item._id, summary: `Marked "${item.title}" as ${action}` });
  res.json(item);
}));

// ---------- Keep longer ----------
// Body: { days: 1..365 } — keep the item until today + days
router.post("/:id/extend", checkId, wrap(async (req, res) => {
  const days = Number(req.body?.days);
  if (!Number.isInteger(days) || days < 1 || days > 365)
    return res.status(400).json({ message: "Choose between 1 and 365 days" });
  const item = await Item.findOneAndUpdate(
    { _id: req.params.id, status: "available" },
    { keepUntil: new Date(Date.now() + days * DAY) },
    { new: true }
  );
  if (!item) return res.status(409).json({ message: "Only available items can be kept longer" });
  audit(req, "item.extend", { targetType: "item", targetId: item._id, summary: `Kept "${item.title}" for ${days} more days` });
  res.json(item);
}));

export default router;
