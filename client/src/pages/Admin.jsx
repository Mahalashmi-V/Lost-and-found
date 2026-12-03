import { useEffect, useState } from "react";
import { LayoutDashboard, Package, ClipboardList, FileSearch, GraduationCap, Briefcase, Brush, ChartColumn, ShieldCheck, Lock, History, ShieldAlert } from "lucide-react";
import { PageHeader } from "../components/Kit";
import { MapPin, Clock, Users } from "lucide-react";
import { Navigate } from "react-router-dom";
import api, { errMsg } from "../api";
import { useSession } from "../session";
import { useUI } from "../ui";
import { fmtAgo, fmtDate, usePolling } from "../format";
import { ItemImage, StatusPill } from "../components/ItemBits";
import ItemForm from "../components/ItemForm";
import ClaimsPanel from "../components/ClaimsPanel";
import PeoplePanel from "../components/PeoplePanel";
import AdminOverview from "../components/AdminOverview";
import LostReportsPanel, { PossibleOwners } from "../components/LostReportsPanel";
import CleanupPanel from "../components/CleanupPanel";
import StatsPanel from "../components/StatsPanel";
import SecurityPanel from "../components/SecurityPanel";
import AuditPanel from "../components/AuditPanel";

const TABS = [
  { key: "overview", label: "Overview", icon: LayoutDashboard },
  { key: "items", label: "Items", icon: Package },
  { key: "claims", label: "Claims", icon: ClipboardList },
  { key: "reports", label: "Lost reports", icon: FileSearch },
  { key: "students", label: "Students", icon: GraduationCap },
  { key: "faculty", label: "Faculty", icon: Briefcase },
  { key: "cleanup", label: "Clean-up", icon: Brush },
  { key: "stats", label: "Statistics", icon: ChartColumn },
  { key: "security", label: "Security", icon: Lock },
  { key: "audit", label: "Audit log", icon: History },
];

// Admin dashboard: Overview (numbers + handover queue), Items, Claims, Students
export default function Admin() {
  const { session } = useSession();
  const { toast, confirm } = useUI();
  const isAdmin = session?.role === "admin";
  const [tab, setTab] = useState("overview");
  const [claimStatus, setClaimStatus] = useState("pending");
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [editing, setEditing] = useState(null);
  const [owners, setOwners] = useState(null); // item whose possible owners are shown
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [counts, setCounts] = useState({ pending: 0, approved: 0, overdue: 0 });

  const load = () => {
    api.get("/items/admin", { params: { q: search || undefined, status: statusFilter } })
      .then((r) => setItems(r.data)).catch(() => {});
    api.get("/claims/stats")
      .then((r) => setCounts({ pending: r.data.claims.pending, approved: r.data.claims.approved, overdue: r.data.items.overdue })).catch(() => {});
  };

  useEffect(() => {
    if (!isAdmin) return;
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [isAdmin, search, statusFilter]);

  useEffect(() => {
    if (isAdmin) api.get("/items/categories").then((r) => setCategories(r.data)).catch(() => {});
  }, [isAdmin]);

  // Keep tab counters and the item list fresh (new requests from students/faculty)
  usePolling(load, 30000, isAdmin);

  if (!isAdmin) return <Navigate to="/login?as=admin&next=/admin" replace />;

  // Jump from an Overview card to a tab with a filter preset
  const goTo = (t, filter) => {
    if (t === "claims" && filter) setClaimStatus(filter);
    if (t === "items" && filter) setStatusFilter(filter);
    setTab(t);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const act = async (fn, done) => {
    try { await fn(); toast(done); } catch (err) {
      if (err.response?.status !== 401) toast(errMsg(err, "Action failed"), "error");
    }
    load();
  };
  const claim = async (it) => {
    const ok = await confirm({
      title: "Mark as returned?",
      message: `"${it.title}" will be marked as returned to a walk-in owner, and any pending online requests will be rejected.`,
      confirmText: "Mark returned",
    });
    if (ok) act(() => api.patch(`/items/${it._id}/claim`), "Item marked as returned");
  };
  const remove = async (it) => {
    const ok = await confirm({
      title: `Delete "${it.title}"?`,
      message: "It will move to the Trash (Clean-up tab) and can be restored for 30 days. Open requests for it will be cancelled.",
      confirmText: "Move to Trash",
      danger: true,
    });
    if (!ok) return;
    if (editing?._id === it._id) setEditing(null);
    act(() => api.delete(`/items/${it._id}`), "Moved to Trash — restore it from Clean-up within 30 days");
  };

  return (
    <div className="admin-page">
    <div className="container wide">
      <PageHeader icon={ShieldCheck} title="Admin dashboard" subtitle="Manage found items, requests, people and reports" />
      {!session.mfaEnabled && tab !== "security" && (
        <div className="sec-banner weak clickable" role="button" tabIndex={0} onClick={() => setTab("security")} onKeyDown={(e) => e.key === "Enter" && setTab("security")}>
          <ShieldAlert size={24} />
          <div>
            <b>Protect the admin account</b>
            <p>Right now a password is all it takes to sign in. Turn on face sign-in or the authenticator app in the Security tab — it takes a minute.</p>
          </div>
          <button>Set up now</button>
        </div>
      )}
      <div className="admin-bar">
        <div className="tabs">
          {TABS.map((t) => (
            <button key={t.key} className={tab === t.key ? "active" : ""} onClick={() => setTab(t.key)}>
              <t.icon size={16} /> {t.label}
              {t.key === "claims" && counts.pending > 0 && <span className="count" title="Waiting for review">{counts.pending}</span>}
              {t.key === "cleanup" && counts.overdue > 0 && <span className="count" title="Overdue items">{counts.overdue}</span>}
              {t.key === "overview" && counts.approved > 0 && (
                <span className="count blue" title="Waiting for handover">{counts.approved}</span>
              )}
            </button>
          ))}
        </div>
      </div>

      {tab === "overview" && <AdminOverview goTo={goTo} onChange={load} />}
      {tab === "claims" && <ClaimsPanel key={claimStatus} initialStatus={claimStatus} onChange={load} />}
      {tab === "reports" && <LostReportsPanel />}
      {tab === "cleanup" && <CleanupPanel onChange={load} />}
      {tab === "stats" && <StatsPanel />}
      {tab === "security" && <SecurityPanel />}
      {tab === "audit" && <AuditPanel />}
      {tab === "students" && <PeoplePanel key="students" kind="students" />}
      {tab === "faculty" && <PeoplePanel key="faculty" kind="faculty" />}
      {tab === "items" && (
        <>
          <ItemForm
            key={editing?._id || "new"}
            item={editing}
            categories={categories}
            onSaved={() => { setEditing(null); load(); }}
            onCancel={() => setEditing(null)}
          />

          <div className="filters">
            <input placeholder="Search items..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Status">
              <option value="all">All items</option>
              <option value="available">Available</option>
              <option value="reserved">Reserved (waiting for handover)</option>
              <option value="claimed">Returned</option>
              <option value="disposed">Donated / thrown away</option>
            </select>
          </div>

          <div className="grid">
            {items.map((it) => (
              <div className={`card ${it.status}`} key={it._id}>
                <ItemImage item={it} />
                <div className="card-head">
                  <h3>{it.title}</h3>
                  <StatusPill status={it.status} />
                </div>
                <div><span className="tag">{it.category}</span></div>
                <div className="meta">
                  <span><MapPin className="ic" /> {it.locationFound || "Unknown"}</span>
                  <span title={fmtDate(it.dateFound)}><Clock className="ic" /> {fmtAgo(it.dateFound)}</span>
                </div>
                {it.pendingClaims > 0 && (
                  <button className="link" onClick={() => goTo("claims", "pending")}>
                    {it.pendingClaims} pending request{it.pendingClaims > 1 ? "s" : ""}
                  </button>
                )}
                {it.possibleOwners > 0 && (
                  <button className="link" onClick={() => setOwners(it)}>
                    <Users className="ic" /> {it.possibleOwners} possible owner{it.possibleOwners > 1 ? "s" : ""} reported losing this
                  </button>
                )}
                {it.status === "reserved" && it.claimedBy?.name && (
                  <button className="link" onClick={() => goTo("overview")}>
                    Reserved for {it.claimedBy.name} ({it.claimedBy.studentId}) — hand over
                  </button>
                )}
                {it.status === "claimed" && it.claimedBy?.name && (
                  <small className="block">Returned to {it.claimedBy.name}
                    {it.claimedBy.studentId && ` (${it.claimedBy.studentId})`}
                    {it.claimedBy.claimedAt && ` · ${fmtDate(it.claimedBy.claimedAt)}`}
                  </small>
                )}
                <div className="card-actions">
                  <button onClick={() => { setEditing(it); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</button>
                  {it.status === "available" && <button className="secondary" onClick={() => claim(it)}>Mark returned</button>}
                  <button className="danger" onClick={() => remove(it)}>Delete</button>
                </div>
              </div>
            ))}
            {items.length === 0 && <p>No items.</p>}
          </div>
        </>
      )}
      {owners && <PossibleOwners item={owners} onClose={() => setOwners(null)} />}
    </div>
    </div>
  );
}
