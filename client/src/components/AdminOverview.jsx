import { useEffect, useState } from "react";
import { Handshake, Inbox, Phone, ClipboardList, CircleCheck, Package, Users } from "lucide-react";
import api, { errMsg } from "../api";
import { useUI } from "../ui";
import { fmtAgo, fmtDateTime, usePolling } from "../format";
import { Thumb, claimant, FacultyTag, ItemCard } from "./ItemBits";
import HandoverDialog from "./HandoverDialog";

// Admin home: key numbers, items waiting to be handed over, and requests waiting for review.
export default function AdminOverview({ goTo, onChange }) {
  const { toast, confirm } = useUI();
  const [stats, setStats] = useState(null);
  const [toHandOver, setToHandOver] = useState([]);
  const [pending, setPending] = useState([]);
  const [handing, setHanding] = useState(null);
  const [latest, setLatest] = useState(null); // newest uploads

  const load = () => {
    api.get("/claims/stats").then((r) => setStats(r.data)).catch(() => {});
    api.get("/claims", { params: { status: "approved" } }).then((r) => setToHandOver(r.data)).catch(() => {});
    api.get("/claims", { params: { status: "pending" } }).then((r) => setPending(r.data)).catch(() => {});
    api.get("/items/admin").then((r) => setLatest(
      [...r.data].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 4)
    )).catch(() => setLatest((cur) => cur || []));
  };
  useEffect(load, []);
  usePolling(load, 30000); // new requests and uploads appear without a reload

  const refresh = () => { load(); onChange(); };

  const cancelApproval = async (c) => {
    const ok = await confirm({
      title: "Cancel this approval?",
      message: `Use this if ${c.name} didn't come to collect "${c.item?.title}". The item goes back on the list for other students.`,
      confirmText: "Cancel approval",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.post(`/claims/${c._id}/cancel-approval`, { note: "Not collected — approval cancelled" });
      toast("Approval cancelled — item is available again");
    } catch (err) {
      if (err.response?.status !== 401) toast(errMsg(err, "Action failed"), "error");
    }
    refresh();
  };

  const n = (v) => (stats ? v : "–");

  return (
    <div>
      <div className="stats">
        <button className="stat amber" onClick={() => goTo("claims", "pending")}>
          <span className="label">Requests to review</span><span className="value">{n(stats?.claims.pending)}</span>
        </button>
        <button className="stat blue" onClick={() => goTo("claims", "approved")}>
          <span className="label">Waiting for handover</span><span className="value">{n(stats?.claims.approved)}</span>
        </button>
        <button className="stat green" onClick={() => goTo("items", "available")}>
          <span className="label">Items available</span><span className="value">{n(stats?.items.available)}</span>
        </button>
        <button className="stat grey" onClick={() => goTo("items", "claimed")}>
          <span className="label">Returned this month</span><span className="value">{n(stats?.returnedThisMonth)}</span>
        </button>
        <button className="stat blue" onClick={() => goTo("students")}>
          <span className="label">Students</span><span className="value">{n(stats?.students.total)}</span>
        </button>
        {stats?.items.overdue > 0 && (
          <button className="stat amber" onClick={() => goTo("cleanup")}>
            <span className="label">Overdue for clean-up</span><span className="value">{stats.items.overdue}</span>
          </button>
        )}
        <button className="stat amber" onClick={() => goTo("reports")}>
          <span className="label">Open lost reports</span><span className="value">{n(stats?.reports?.open)}</span>
        </button>
        <button className="stat blue" onClick={() => goTo("faculty")}>
          <span className="label">Faculty</span><span className="value">{n(stats?.faculty?.total)}</span>
        </button>
      </div>

      <div className="section">
        <div className="section-title">
          <h3><Handshake className="ic-h" /> Ready for handover</h3>
          <p className="muted">Approved — the owner will come to the office with their ID card</p>
        </div>
        {toHandOver.length === 0 ? (
          <div className="empty-state"><span className="empty-icon"><Inbox size={28} /></span>Nothing waiting to be handed over.</div>
        ) : (
          <div className="list">
            {toHandOver.map((c) => (
              <div className="row-card" key={c._id}>
                <Thumb item={c.item} />
                <div className="grow">
                  <h3>{c.item?.title || "(item deleted)"}</h3>
                  <p>
                    For <b>{claimant(c).name}</b> <FacultyTag show={claimant(c).isFaculty} /> · <span className="num">{claimant(c).id}</span>
                    {claimant(c).info && ` · ${claimant(c).info}`}
                    {claimant(c).phone && <> · <Phone className="ic" /> {claimant(c).phone}</>}
                  </p>
                  <p>Approved {fmtAgo(c.reviewedAt)}</p>
                </div>
                <div className="actions">
                  <button onClick={() => setHanding(c)}><Handshake size={16} /> Hand over</button>
                  <button className="secondary" onClick={() => cancelApproval(c)}>Not collected</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="section">
        <div className="section-title">
          <h3><ClipboardList className="ic-h" /> Waiting for review</h3>
          {pending.length > 5 && <button className="link" onClick={() => goTo("claims", "pending")}>See all {pending.length}</button>}
        </div>
        {pending.length === 0 ? (
          <div className="empty-state"><span className="empty-icon"><CircleCheck size={28} /></span>All requests have been reviewed.</div>
        ) : (
          <div className="list">
            {pending.slice(0, 5).map((c) => (
              <div className="row-card" key={c._id}>
                <Thumb item={c.item} />
                <div className="grow">
                  <h3>{c.item?.title || "(item deleted)"}</h3>
                  <p>{claimant(c).name} <FacultyTag show={claimant(c).isFaculty} /> · <span className="num">{claimant(c).id}</span> · sent {fmtAgo(c.createdAt)}</p>
                </div>
                <div className="actions">
                  <button className="secondary" onClick={() => goTo("claims", "pending")}>Review</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="section">
        <div className="section-title">
          <h3><Package className="ic-h" /> Latest uploads</h3>
          <button className="secondary" onClick={() => goTo("items")}>+ Upload or manage items</button>
        </div>
        {latest?.length === 0 && (
          <div className="empty-state"><span className="empty-icon"><Package size={28} /></span>No items uploaded yet. Add the first one from the Items tab.</div>
        )}
        {latest?.length > 0 && (
          <div className="grid compact">
            {latest.map((it) => (
              <ItemCard key={it._id} item={it}>
                <p className="muted">
                  Uploaded {fmtDateTime(it.createdAt)}
                  {it.pendingClaims > 0 && <> · <b>{it.pendingClaims} request{it.pendingClaims > 1 ? "s" : ""}</b></>}
                  {it.possibleOwners > 0 && <> · <b><Users className="ic" /> {it.possibleOwners} possible owner{it.possibleOwners > 1 ? "s" : ""}</b></>}
                </p>
              </ItemCard>
            ))}
          </div>
        )}
      </div>

      {handing && (
        <HandoverDialog claim={handing} onClose={() => setHanding(null)} onDone={() => { setHanding(null); refresh(); }} />
      )}
    </div>
  );
}
