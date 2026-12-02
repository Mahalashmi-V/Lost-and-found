import { useEffect, useRef, useState } from "react";
import { Bell, PartyPopper, CircleX, CircleCheck, AlarmClock, ClipboardList, FileSearch } from "lucide-react";
import { useNavigate } from "react-router-dom";
import api from "../api";
import { usePolling } from "../format";

const ICON = {
  claim_approved: PartyPopper, claim_rejected: CircleX, handed_over: CircleCheck, approval_cancelled: AlarmClock,
  match_found: Bell, new_request: ClipboardList, new_report: FileSearch,
};

// "just now" / "5 min ago" / "3 h ago" / "2 days ago"
const ago = (d) => {
  const s = (Date.now() - new Date(d)) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} day${s < 172800 ? "" : "s"} ago`;
};

// Bell in the top bar: unread count, and a panel with the latest notifications.
// Refreshes every 30 seconds and when the tab comes back into view.
export default function NotificationBell() {
  const [data, setData] = useState({ unread: 0, notifications: [] });
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const navigate = useNavigate();

  const load = () => api.get("/notifications").then((r) => setData(r.data)).catch(() => {});
  useEffect(() => { load(); }, []);
  usePolling(load, 30000);

  // Close when clicking outside or pressing Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); window.removeEventListener("keydown", onKey); };
  }, [open]);

  const openNotification = async (n) => {
    setOpen(false);
    if (!n.read) {
      setData((d) => ({ unread: Math.max(0, d.unread - 1), notifications: d.notifications.map((x) => (x._id === n._id ? { ...x, read: true } : x)) }));
      api.post(`/notifications/${n._id}/read`).catch(() => {});
    }
    if (n.link) navigate(n.link);
  };

  const readAll = async () => {
    await api.post("/notifications/read-all").catch(() => {});
    load();
  };

  return (
    <div className="bell" ref={ref}>
      <button
        className="bell-btn" onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications${data.unread ? `, ${data.unread} unread` : ""}`} aria-expanded={open}
      >
        <Bell size={20} />{data.unread > 0 && <span className="bell-count">{data.unread > 9 ? "9+" : data.unread}</span>}
      </button>
      {open && (
        <div className="bell-panel" role="menu">
          <div className="bell-head">
            <b>Notifications</b>
            {data.unread > 0 && <button className="link" onClick={readAll}>Mark all as read</button>}
          </div>
          {data.notifications.length === 0 && <p className="bell-empty">You're all caught up.</p>}
          <ul>
            {data.notifications.map((n) => (
              <li key={n._id}>
                <button className={`bell-item ${n.read ? "" : "unread"}`} onClick={() => openNotification(n)} role="menuitem">
                  <span className={`bell-icon t-${n.type}`} aria-hidden="true">{(() => { const I = ICON[n.type] || Bell; return <I size={16} />; })()}</span>
                  <span className="bell-text">
                    <b>{n.title}</b>
                    {n.body && <span>{n.body}</span>}
                    <small>{ago(n.createdAt)}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
