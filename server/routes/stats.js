import express from "express";
import Item from "../models/Item.js";
import Claim from "../models/Claim.js";
import LostReport from "../models/LostReport.js";
import auth from "../middleware/auth.js";
import { wrap } from "../utils.js";

const router = express.Router();
router.use(auth); // admin only

const DAY = 86400000;
const monthKey = (d) => { const x = new Date(d); return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, "0")}`; };
const monthLabel = (key) => new Date(`${key}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

// "main library " / "Main Library" -> one place
const normPlace = (s) => String(s || "").trim().replace(/\s+/g, " ");

// Statistics for the admin Statistics tab. ?months=1..24 (default 6)
router.get("/", wrap(async (req, res) => {
  const months = Math.min(Math.max(parseInt(req.query.months) || 6, 1), 24);
  const [items, claimCounts, reportCounts] = await Promise.all([
    Item.find().select("title category locationFound dateFound createdAt status claimedBy disposal").lean(),
    Claim.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
    LostReport.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
  ]);

  // Month buckets, oldest first, ending with the current month
  const now = new Date();
  const keys = [];
  for (let i = months - 1; i >= 0; i--)
    keys.push(monthKey(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)));
  const monthly = Object.fromEntries(keys.map((k) => [k, { month: k, label: monthLabel(k), found: 0, returned: 0, disposed: 0 }]));
  const bump = (date, field) => { if (date) { const k = monthKey(date); if (monthly[k]) monthly[k][field]++; } };

  const places = {};
  const categories = {};
  const returnDays = [];
  for (const it of items) {
    bump(it.dateFound || it.createdAt, "found");
    if (it.status === "claimed") bump(it.claimedBy?.claimedAt, "returned");
    if (it.status === "disposed") bump(it.disposal?.at, "disposed");

    const place = normPlace(it.locationFound);
    if (place) {
      const key = place.toLowerCase();
      places[key] = places[key] || { location: place, count: 0 };
      places[key].count++;
    }
    categories[it.category || "Other"] = (categories[it.category || "Other"] || 0) + 1;

    if (it.status === "claimed" && it.claimedBy?.claimedAt && it.dateFound) {
      const days = (new Date(it.claimedBy.claimedAt) - new Date(it.dateFound)) / DAY;
      if (days >= 0) returnDays.push(days);
    }
  }

  const count = (s) => items.filter((i) => i.status === s).length;
  const returned = count("claimed");
  const disposed = count("disposed");
  const toObj = (rows, keys) => Object.fromEntries(keys.map((k) => [k, rows.find((r) => r._id === k)?.n || 0]));

  res.json({
    months,
    totals: {
      items: items.length,
      available: count("available"),
      reserved: count("reserved"),
      returned,
      disposed,
      // Of the items that have left the office, how many went back to their owner
      returnRate: returned + disposed ? Math.round((returned / (returned + disposed)) * 100) : null,
      avgDaysToReturn: returnDays.length ? Math.round((returnDays.reduce((a, b) => a + b, 0) / returnDays.length) * 10) / 10 : null,
    },
    monthly: keys.map((k) => monthly[k]),
    topLocations: Object.values(places).sort((a, b) => b.count - a.count).slice(0, 8),
    categories: Object.entries(categories).map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count),
    claims: toObj(claimCounts, ["pending", "approved", "collected", "rejected", "cancelled"]),
    reports: toObj(reportCounts, ["open", "found", "closed"]),
  });
}));

// ---------- CSV export ----------
// Values are quoted; anything that starts like a formula gets a leading ' so
// spreadsheet apps don't run it (CSV injection).
const cell = (v) => {
  let s = v === undefined || v === null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
};
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");
const STATUS_LABEL = { available: "Available", reserved: "Reserved", claimed: "Returned", disposed: "Donated / disposed" };

router.get("/export.csv", wrap(async (req, res) => {
  const items = await Item.find().sort({ createdAt: -1 }).lean();
  const header = ["Title", "Category", "Location found", "Date found", "Status", "Returned to", "ID", "Returned on",
    "Handed over by", "Cleared as", "Cleared on", "Photos", "Uploaded on", "Description"];
  const rows = items.map((i) => [
    i.title, i.category, i.locationFound, day(i.dateFound), STATUS_LABEL[i.status] || i.status,
    i.status === "claimed" || i.status === "reserved" ? i.claimedBy?.name : "",
    i.status === "claimed" || i.status === "reserved" ? i.claimedBy?.studentId : "",
    day(i.claimedBy?.claimedAt), i.claimedBy?.handedOverBy,
    i.disposal?.action, day(i.disposal?.at),
    (i.images?.length || (i.image ? 1 : 0)), day(i.createdAt), i.description,
  ]);
  const csv = "﻿" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="lost-and-found-items-${day(new Date())}.csv"`);
  res.send(csv);
}));

export default router;
