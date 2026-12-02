import { useEffect, useState } from "react";
import { Avatar, Skeleton } from "../components/Kit";
import { Search, Bell, PartyPopper, Sparkles, Package, Compass, MapPin } from "lucide-react";
import { Link, Navigate } from "react-router-dom";
import api, { errMsg } from "../api";
import { useSession } from "../session";
import { useUI } from "../ui";
import { fmtAgo, fmtDateTime, usePolling } from "../format";
import { ClaimProgress, StatusPill, Thumb, ItemCard } from "../components/ItemBits";
import ClaimForm from "../components/ClaimForm";
import LostReportForm from "../components/LostReportForm";
import MyLostReports from "../components/MyLostReports";

const RECENT_COUNT = 6;

const FILTERS = [
  { key: "all", label: "All" },
  { key: "open", label: "In progress", match: (c) => ["pending", "approved"].includes(c.status) },
  { key: "done", label: "Collected", match: (c) => c.status === "collected" },
  { key: "closed", label: "Closed", match: (c) => ["rejected", "cancelled"].includes(c.status) },
];

// Student home: profile, numbers, items ready to collect, and every request with its progress.
export default function StudentDashboard() {
  const { session, profile } = useSession();
  const { toast, confirm } = useUI();
  const [me, setMe] = useState(null);
  const [claims, setClaims] = useState(null);
  const [filter, setFilter] = useState("all");
  const [recent, setRecent] = useState(null); // newest available items
  const [claiming, setClaiming] = useState(null); // { item, reportId? }
  const [reports, setReports] = useState(null);   // my lost reports, each with matches
  const [reporting, setReporting] = useState(false);

  const isMember = !!session?.isMember;
  const isFaculty = session?.role === "faculty";
  const load = () => api.get("/claims/mine").then((r) => setClaims(r.data)).catch(() => setClaims([]));
  const loadReports = () => api.get("/reports/mine").then((r) => setReports(r.data)).catch(() => setReports((cur) => cur || []));
  // Newest uploads first (the public list is sorted by date found)
  const loadRecent = () => api.get("/items").then((r) => setRecent(
    [...r.data].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, RECENT_COUNT)
  )).catch(() => setRecent((cur) => cur || []));

  useEffect(() => {
    if (!isMember) return;
    api.get("/auth/me").then((r) => setMe(r.data.student || r.data.faculty)).catch(() => {});
    load();
    loadRecent();
    loadReports();
  }, [isMember]);

  // Pick up new uploads and status changes without a reload
  usePolling(() => { load(); loadRecent(); loadReports(); }, 30000, isMember);

  if (!isMember) return <Navigate to="/login?next=/dashboard" replace />;

  const list = claims || [];
  const count = (...st) => list.filter((c) => st.includes(c.status)).length;
  const ready = list.filter((c) => c.status === "approved");
  const matchedReports = (reports || []).filter((r) => r.status === "open" && r.matches.length > 0);
  const requested = new Set(list.filter((c) => ["pending", "approved"].includes(c.status)).map((c) => c.item?._id));
  const shown = list.filter(FILTERS.find((f) => f.key === filter).match || (() => true));

  const cancel = async (c) => {
    const ok = await confirm({
      title: "Cancel this request?",
      message: `Your request for "${c.item?.title}" will be withdrawn. You can send a new one later if the item is still available.`,
      confirmText: "Cancel request",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.post(`/claims/${c._id}/cancel`);
      toast("Request cancelled");
    } catch (err) {
      if (err.response?.status !== 401) toast(errMsg(err, "Couldn't cancel the request"), "error");
    }
    load();
  };

  const firstName = (me?.name || session.name || "").split(" ")[0];

  return (
    <div className={isFaculty ? "student-page faculty-page" : "student-page"}>
    <div className="container">
      <div className="dash-head">
        <Avatar name={profile?.name || session.name} src={profile?.avatar} size={64} className="dash-avatar" />
        <div className="dash-greeting">
          <h2>{isFaculty ? `Welcome, ${me?.name || session.name}` : `Hi, ${firstName}`} {isFaculty && <span className="tag">Faculty</span>}</h2>
          <p className="num">
            {session.memberId}
            {me?.department && ` · ${me.department}`}
            {me?.year && ` · Year ${me.year}`}
            {me?.designation && ` · ${me.designation}`}
            {me?.email && ` · ${me.email}`}
          </p>
          <Link to="/profile" className="text-link">View and edit profile →</Link>
        </div>
        <Link to="/"><button className="accent"><Search size={16} /> Browse found items</button></Link>
      </div>

      <div className="stats">
        <button className="stat amber" onClick={() => setFilter("open")}>
          <span className="label">Waiting for review</span><span className="value">{count("pending")}</span>
        </button>
        <button className="stat blue" onClick={() => setFilter("open")}>
          <span className="label">Ready to collect</span><span className="value">{count("approved")}</span>
        </button>
        <button className="stat green" onClick={() => setFilter("done")}>
          <span className="label">Collected</span><span className="value">{count("collected")}</span>
        </button>
        <button className="stat grey" onClick={() => setFilter("closed")}>
          <span className="label">Not approved / cancelled</span><span className="value">{count("rejected", "cancelled")}</span>
        </button>
      </div>

      {matchedReports.length > 0 && (
        <div className="match-alert" role="status">
          <span className="alert-icon"><Bell size={22} /></span>
          <div className="grow">
            <b>Something matching your {matchedReports.map((r) => r.title).slice(0, 2).join(" and ")}
              {matchedReports.length > 2 && ` and ${matchedReports.length - 2} more`} was handed in.</b>
            <br /><small>Check the suggestions under My lost reports — tell us if it's yours.</small>
          </div>
          <button onClick={() => document.getElementById("lost-reports")?.scrollIntoView({ behavior: "smooth" })}>
            See matches
          </button>
        </div>
      )}

      {ready.length > 0 && (
        <div className="section">
          <div className="section-title"><h3><PartyPopper className="ic-h" /> Ready to collect</h3></div>
          <div className="list">
            {ready.map((c) => (
              <div className="pickup" key={c._id}>
                <Thumb item={c.item} />
                <div className="grow">
                  <h3>{c.item?.title}</h3>
                  <p>Your request was approved {fmtAgo(c.reviewedAt)}. Bring your <b>{isFaculty ? "faculty / staff ID card" : "student ID card"}</b> to the
                    Admin Office to collect it.</p>
                  {c.adminNote && <p><b>Note from the Admin Office:</b> {c.adminNote}</p>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <MyLostReports
        reports={reports}
        requested={requested}
        onReport={() => setReporting(true)}
        onClaim={(item, reportId) => setClaiming({ item, reportId })}
        onChange={() => { loadReports(); load(); }}
      />

      <div className="section">
        <div className="section-title">
          <h3><Sparkles className="ic-h" /> Recently found</h3>
          <Link to="/"><button className="secondary">See all found items</button></Link>
        </div>
        {recent === null && <Skeleton count={3} />}
        {recent?.length === 0 && (
          <div className="empty-state"><span className="empty-icon"><Package size={28} /></span>No items are waiting to be claimed right now.</div>
        )}
        {recent?.length > 0 && (
          <div className="grid compact">
            {recent.map((it) => (
              <ItemCard
                key={it._id}
                item={it}
                action={requested.has(it._id)
                  ? <p className="requested-note">✓ You've requested this</p>
                  : <button className="accent full" onClick={() => setClaiming({ item: it })}>This is mine</button>}
              />
            ))}
          </div>
        )}
      </div>

      <div className="section">
        <div className="section-title">
          <h3>My requests</h3>
          <div className="tabs">
            {FILTERS.map((f) => (
              <button key={f.key} className={filter === f.key ? "active" : ""} onClick={() => setFilter(f.key)}>{f.label}</button>
            ))}
          </div>
        </div>

        {claims === null && <Skeleton variant="rows" count={2} />}

        {claims !== null && shown.length === 0 && (
          <div className="empty-state">
            <span className="empty-icon"><Compass size={28} /></span>
            <h3>{list.length === 0 ? "Lost something?" : "Nothing here"}</h3>
            <p>{list.length === 0
              ? "Browse the items handed in to the Admin Office and send a request for anything that's yours."
              : "No requests match this filter."}</p>
            {list.length === 0 && <Link to="/"><button>Browse found items</button></Link>}
          </div>
        )}

        <div className="list">
          {shown.map((c) => (
            <div className="request" key={c._id}>
              <div className="request-top">
                <Thumb item={c.item} />
                <div className="grow">
                  <h3>{c.item?.title || "(item removed)"}</h3>
                  <p>{c.item && <><MapPin className="ic" /> {c.item.locationFound || "Unknown"} · {c.item.category} · </>}Sent {fmtDateTime(c.createdAt)}</p>
                </div>
                <StatusPill status={c.status} />
              </div>

              <ClaimProgress claim={c} />

              <p className="proof"><b>Your description:</b> {c.proof}</p>
              {c.adminNote && <p className="note"><b>Admin Office:</b> {c.adminNote}</p>}
              {c.status === "collected" && (
                <p className="muted">Handed over {fmtDateTime(c.handedOverAt)}{c.handedOverBy && ` by ${c.handedOverBy}`}.</p>
              )}
              {c.status === "pending" && (
                <button className="secondary" onClick={() => cancel(c)}>Cancel request</button>
              )}
            </div>
          ))}
        </div>
      </div>

      {claiming && (
        <ClaimForm item={claiming.item} reportId={claiming.reportId}
          onClose={() => { setClaiming(null); load(); loadRecent(); loadReports(); }} />
      )}
      {reporting && <LostReportForm onClose={() => setReporting(false)} onSaved={() => { setReporting(false); loadReports(); }} />}
    </div>
    </div>
  );
}
