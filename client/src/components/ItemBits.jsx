import { useState } from "react";
import { Smartphone, IdCard, Wallet, KeyRound, Shirt, BookOpen, CupSoda, Gem, Package, MapPin, Clock, Camera } from "lucide-react";
import { API } from "../api";
import Lightbox from "./Lightbox";

const CATEGORY_ICONS = {
  "Electronics": Smartphone,
  "ID & Cards": IdCard,
  "Wallets & Bags": Wallet,
  "Keys": KeyRound,
  "Clothing": Shirt,
  "Books & Stationery": BookOpen,
  "Bottles & Containers": CupSoda,
  "Jewelry & Accessories": Gem,
  "Other": Package,
};

// Line icon for a category (size in px)
export const categoryIcon = (c, size = 15) => {
  const Icon = CATEGORY_ICONS[c] || Package;
  return <Icon size={size} strokeWidth={1.9} className="cat-ic" aria-hidden="true" />;
};

// Uploaded in the last 48 hours
const NEW_MS = 48 * 60 * 60 * 1000;
export const isNew = (item) => item?.createdAt && Date.now() - new Date(item.createdAt).getTime() < NEW_MS;

// All photos of an item (older items only have `image`)
export const photosOf = (item) => (item?.images?.length ? item.images : item?.image ? [item.image] : []);

// Item photo, or a tinted placeholder with the category icon when there's no photo.
// Click the photo to see all photos full size. Recently uploaded items get a "New" badge.
export function ItemImage({ item }) {
  const [open, setOpen] = useState(false);
  const photos = photosOf(item);
  const pic = photos.length
    ? (
      <button type="button" className="thumb-btn" onClick={() => setOpen(true)} aria-label={`View photos of ${item.title}`}>
        <img className="thumb" src={API + photos[0]} alt={item.title} loading="lazy" />
        {photos.length > 1 && <span className="photo-count"><Camera className="ic" /> {photos.length}</span>}
      </button>
    )
    : (
      <div className="thumb placeholder" aria-hidden="true">
        {categoryIcon(item.category, 40)}
        <span>No photo</span>
      </div>
    );
  return (
    <div className="thumb-wrap">
      {pic}
      {isNew(item) && <span className="new-badge">New</span>}
      {open && <Lightbox photos={photos} title={item.title} onClose={() => setOpen(false)} />}
    </div>
  );
}

// The item card used on Find items, the dashboards and the admin Overview.
// `action` is shown at the bottom (e.g. the "This is mine" button); `children` go above it.
export function ItemCard({ item, action, children }) {
  return (
    <div className={`card ${item.status}`}>
      <ItemImage item={item} />
      <div className="card-head">
        <h3>{item.title}</h3>
        <StatusPill status={item.status} />
      </div>
      <div className="meta">
        <span><MapPin className="ic" /> {item.locationFound || "Unknown"}</span>
        <span title={new Date(item.dateFound).toLocaleDateString("en-GB", { timeZone: "UTC" })}>
          <Clock className="ic" /> Found {foundAgo(item.dateFound)}
        </span>
      </div>
      {item.description && <p>{item.description}</p>}
      {item.category && <div><span className="tag">{categoryIcon(item.category)} {item.category}</span></div>}
      {children}
      {action && <div className="card-actions">{action}</div>}
    </div>
  );
}

// "today" / "yesterday" / "3 days ago" (dates are stored at UTC midnight)
function foundAgo(d) {
  if (!d) return "";
  const dayNum = (x) => Math.floor(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()) / 86400000);
  const now = new Date();
  const days = dayNum(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))) - dayNum(new Date(d));
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return new Date(d).toLocaleDateString("en-GB", { timeZone: "UTC" });
}

const LABELS = {
  available: "Available", reserved: "Reserved", claimed: "Returned", returned: "Returned",
  pending: "Pending", approved: "Ready to collect", collected: "Collected",
  rejected: "Not approved", cancelled: "Cancelled",
  active: "Active", inactive: "Inactive",
  open: "Still looking", found: "Got it back", closed: "Closed",
  disposed: "Cleared",
};

// Coloured status pill: green = available/collected/active, blue = reserved/ready to collect,
// amber = pending, red = rejected/inactive, grey = returned/cancelled
export function StatusPill({ status }) {
  return <span className={`pill ${status}`}>{LABELS[status] || status}</span>;
}

// Who sent a claim — works for students and faculty (and claims whose account was deleted)
export function claimant(c) {
  const p = c.student || c.faculty;
  const isFaculty = c.claimantType === "faculty" || !!c.faculty;
  const dept = p?.department;
  const extra = isFaculty ? p?.designation : p?.year && `Year ${p.year}`;
  return {
    name: p?.name || c.name,
    id: p?.registerNo || p?.facultyId || c.studentId,
    isFaculty,
    info: [dept, extra].filter(Boolean).join(" · "),
    email: p?.email || c.email,
    phone: p?.phone || c.phone,
    avatar: p?.avatar,
    deleted: !p,
    inactive: p && !p.active,
  };
}

// "Faculty" tag shown next to faculty claimants
export const FacultyTag = ({ show }) => (show ? <span className="tag faculty-tag">Faculty</span> : null);

// Small square thumbnail (photo or category icon)
export function Thumb({ item }) {
  if (item?.image) return <img className="thumb-sm" src={API + item.image} alt="" loading="lazy" />;
  return <div className="thumb-sm" aria-hidden="true">{categoryIcon(item?.category, 24)}</div>;
}

// Request progress: Requested -> Approved -> Collected (or a red/grey end state)
export function ClaimProgress({ claim }) {
  const st = claim.status;
  const steps = [{ label: "Requested", date: claim.createdAt, state: "done" }];
  if (st === "rejected") steps.push({ label: "Not approved", date: claim.reviewedAt, state: "failed" });
  else if (st === "cancelled") steps.push({ label: "Cancelled", date: claim.cancelledAt, state: "stopped" });
  else {
    steps.push({ label: "Approved", date: claim.reviewedAt, state: st === "pending" ? "current" : "done" });
    steps.push({
      label: "Collected", date: claim.handedOverAt,
      state: st === "collected" ? "done" : st === "approved" ? "current" : "todo",
    });
  }
  const icon = { done: "✓", failed: "✕", stopped: "–" };
  const short = (d) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

  return (
    <ol className="progress" aria-label="Request progress">
      {steps.map((s, i) => (
        <li key={s.label} className={s.state}>
          <span className="dot" aria-hidden="true">{icon[s.state] || i + 1}</span>
          <span className="step-label">{s.label}</span>
          {s.date && ["done", "failed", "stopped"].includes(s.state) && <small>{short(s.date)}</small>}
        </li>
      ))}
    </ol>
  );
}
