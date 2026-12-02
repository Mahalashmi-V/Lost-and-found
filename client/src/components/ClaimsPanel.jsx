import { useEffect, useState } from "react";
import { Inbox, MapPin, Phone, Handshake } from "lucide-react";
import api, { API, errMsg } from "../api";
import { useUI } from "../ui";
import { fmtDateTime } from "../format";
import { StatusPill, claimant, FacultyTag } from "./ItemBits";
import HandoverDialog from "./HandoverDialog";

const STATUS_OPTIONS = [
  { value: "pending", label: "Waiting for review" },
  { value: "approved", label: "Approved — waiting for handover" },
  { value: "collected", label: "Handed over" },
  { value: "rejected", label: "Rejected" },
  { value: "cancelled", label: "Cancelled" },
  { value: "all", label: "All" },
];

// Admin: review requests (approve / reject), hand over approved items, cancel no-shows.
export default function ClaimsPanel({ onChange, initialStatus = "pending" }) {
  const { toast, confirm } = useUI();
  const [status, setStatus] = useState(initialStatus);
  const [claims, setClaims] = useState(null);
  const [notes, setNotes] = useState({}); // claimId -> admin note being typed
  const [handing, setHanding] = useState(null);

  const load = () => api.get("/claims", { params: { status } }).then((r) => setClaims(r.data)).catch(() => setClaims([]));
  useEffect(() => { load(); }, [status]);

  const refresh = () => { load(); onChange(); };

  const review = async (claim, action) => {
    const approve = action === "approve";
    const ok = await confirm(approve
      ? {
          title: "Approve this request?",
          message: `"${claim.item?.title}" will be reserved for ${claim.name} (${claim.studentId}) until they collect it. Other pending requests for it will be rejected.`,
          confirmText: "Approve",
        }
      : {
          title: "Reject this request?",
          message: `${claim.name} will see it as not approved on their dashboard.`,
          confirmText: "Reject",
          danger: true,
        });
    if (!ok) return;
    try {
      await api.patch(`/claims/${claim._id}`, { action, adminNote: notes[claim._id] || "" });
      toast(approve ? `Approved — "${claim.item?.title}" reserved for ${claim.name}` : "Request rejected");
    } catch (err) {
      if (err.response?.status !== 401) toast(errMsg(err, "Action failed"), "error");
    }
    refresh();
  };

  const cancelApproval = async (c) => {
    const ok = await confirm({
      title: "Cancel this approval?",
      message: `Use this if ${c.name} didn't come to collect "${c.item?.title}". The item goes back on the list for other students.`,
      confirmText: "Cancel approval",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.post(`/claims/${c._id}/cancel-approval`, { note: notes[c._id] || "Not collected — approval cancelled" });
      toast("Approval cancelled — item is available again");
    } catch (err) {
      if (err.response?.status !== 401) toast(errMsg(err, "Action failed"), "error");
    }
    refresh();
  };

  const label = STATUS_OPTIONS.find((o) => o.value === status)?.label.toLowerCase();

  return (
    <div>
      <div className="filters">
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Claim status">
          {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>

      {claims?.length === 0 && (
        <div className="empty-state"><span className="empty-icon"><Inbox size={28} /></span>No requests in “{label}”.</div>
      )}

      <div className="claims">
        {claims?.map((c) => (
          <div className={`claim ${c.status}`} key={c._id}>
            <div className="claim-item">
              {c.item?.image && <img src={API + c.item.image} alt="" />}
              <div>
                <h3>{c.item?.title || "(item deleted)"}</h3>
                {c.item && <small><MapPin className="ic" /> {c.item.locationFound || "Unknown"} · {c.item.category}</small>}
                {c.item?.privateNotes && (
                  <p className="private"><b>Your private notes:</b> {c.item.privateNotes}</p>
                )}
              </div>
            </div>

            <div className="claim-body">
              {(() => { const m = claimant(c); return (
              <p>
                <b>{m.name}</b> <FacultyTag show={m.isFaculty} /> · <span className="num">{m.id}</span>
                {m.info && <> · {m.info}</>}
                {m.deleted && <small className="error"> (account deleted)</small>}
                {m.inactive && <small className="error"> (account deactivated)</small>}
                <br />
                {m.email && <><a href={`mailto:${m.email}`}>{m.email}</a> · </>}
                {m.phone && <><Phone className="ic" /> {m.phone} · </>}
                <small>Sent {fmtDateTime(c.createdAt)}</small>
              </p>); })()}
              <p className="proof"><b>Proof:</b> {c.proof}</p>

              {c.status === "pending" && (
                <>
                  <input
                    placeholder="Note to the student (optional, e.g. reason for rejection)"
                    value={notes[c._id] || ""}
                    onChange={(e) => setNotes({ ...notes, [c._id]: e.target.value })}
                  />
                  <div>
                    <button onClick={() => review(c, "approve")}>Approve</button>
                    <button className="danger" onClick={() => review(c, "reject")}>Reject</button>
                  </div>
                </>
              )}

              {c.status === "approved" && (
                <>
                  <p><StatusPill status="approved" /> <small>Approved {fmtDateTime(c.reviewedAt)} — waiting for the student to collect it</small></p>
                  <div>
                    <button onClick={() => setHanding(c)}><Handshake size={16} /> Hand over</button>
                    <button className="secondary" onClick={() => cancelApproval(c)}>Not collected</button>
                  </div>
                </>
              )}

              {!["pending", "approved"].includes(c.status) && (
                <p>
                  <StatusPill status={c.status} />{" "}
                  {c.status === "collected" && (
                    <small>Handed over {fmtDateTime(c.handedOverAt)} by {c.handedOverBy}{c.idVerified && " · ID checked"}</small>
                  )}
                  {c.status === "rejected" && c.reviewedAt && <small>{fmtDateTime(c.reviewedAt)}</small>}
                  {c.status === "cancelled" && (
                    <small>{c.cancelledBy === "student" ? "Withdrawn by the requester" : "Cancelled by the Admin Office"} · {fmtDateTime(c.cancelledAt)}</small>
                  )}
                  {c.adminNote && <><br /><small>Note: {c.adminNote}</small></>}
                  {c.handoverNote && <><br /><small>Handover note: {c.handoverNote}</small></>}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>

      {handing && (
        <HandoverDialog claim={handing} onClose={() => setHanding(null)} onDone={() => { setHanding(null); refresh(); }} />
      )}
    </div>
  );
}
