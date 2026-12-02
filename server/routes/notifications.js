import express from "express";
import Notification from "../models/Notification.js";
import { anyAuth } from "../middleware/auth.js";
import { wrap, checkId } from "../utils.js";

const router = express.Router();
router.use(anyAuth);

// Which notifications belong to the logged-in user
const mine = (req) =>
  req.user ? { recipientType: "admin" } : { recipientType: req.member.type, recipient: req.member.doc._id };

// Latest 30 notifications + unread count
router.get("/", wrap(async (req, res) => {
  const filter = mine(req);
  const [list, unread] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).limit(30).lean(),
    Notification.countDocuments({ ...filter, read: false }),
  ]);
  res.json({ unread, notifications: list });
}));

router.post("/read-all", wrap(async (req, res) => {
  await Notification.updateMany({ ...mine(req), read: false }, { read: true });
  res.json({ message: "All marked as read" });
}));

router.post("/:id/read", checkId, wrap(async (req, res) => {
  const n = await Notification.findOneAndUpdate({ _id: req.params.id, ...mine(req) }, { read: true }, { new: true });
  if (!n) return res.status(404).json({ message: "Notification not found" });
  res.json(n);
}));

export default router;
