import { useEffect, useRef } from "react";

// Dates like date of birth / date found are stored at UTC midnight.
// Formatting in UTC avoids showing the previous day in time zones behind UTC.
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString("en-GB", { timeZone: "UTC" }) : "");
// "today", "yesterday", "3 days ago", "2 weeks ago", else the date
export function fmtAgo(d) {
  if (!d) return "";
  const day = (x) => Math.floor(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()) / 86400000);
  const now = new Date();
  const local = day(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
  const days = local - day(new Date(d));
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return fmtDate(d);
}
export const fmtDateTime =(d) => (d ? new Date(d).toLocaleString("en-GB") : "");
// Call `fn` every `ms` milliseconds while the page is visible, and again when the
// tab comes back into view — so newly uploaded items appear without a reload.
export function usePolling(fn, ms, enabled = true) {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    if (!enabled) return;
    const tick = () => { if (document.visibilityState === "visible") saved.current(); };
    const id = setInterval(tick, ms);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", tick); };
  }, [ms, enabled]);
}

// Close a pop-up when Escape is pressed
export function useEscape(onClose) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
}

// For <input type="date"> values
export const toInputDate = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");
