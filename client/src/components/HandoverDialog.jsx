import { useState } from "react";
import { Avatar } from "./Kit";
import api, { errMsg } from "../api";
import { useUI } from "../ui";
import { useEscape, fmtDateTime } from "../format";
import { Thumb, claimant, FacultyTag } from "./ItemBits";

// Admin records that an approved item was physically handed to the student.
// The admin must tick that they checked the student's ID card.
export default function HandoverDialog({ claim, onClose, onDone }) {
  const { toast } = useUI();
  const [idVerified, setIdVerified] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEscape(onClose);

  const m = claimant(claim);
  const regNo = m.id;

  const submit = async (e) => {
    e.preventDefault();
    if (!idVerified) { setError("Tick the box once you've checked their ID card."); return; }
    setBusy(true);
    try {
      await api.post(`/claims/${claim._id}/handover`, { idVerified: true, note });
      toast(`Handed over — "${claim.item?.title}" returned to ${m.name}`);
      onDone();
    } catch (err) {
      if (err.response?.status !== 401) setError(errMsg(err, "Handover failed"));
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="handover-title" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Close">×</button>
        <h2 id="handover-title">Hand over item</h2>

        <div className="request-top" style={{ marginBottom: 12 }}>
          <Thumb item={claim.item} />
          <div className="grow">
            <h3>{claim.item?.title}</h3>
            <p>Approved {fmtDateTime(claim.reviewedAt)}</p>
          </div>
        </div>

        <div className="handover-who">
          <Avatar name={m.name} src={m.avatar} size={56} />
          <div>
            <b>{m.name}</b>
            <small>{m.avatar ? "Compare with the person at the desk" : "No profile photo — check the ID card carefully"}</small>
          </div>
        </div>
        <div className="checklist">
          <dl>
            <dt>{m.isFaculty ? "Faculty" : "Student"}</dt><dd>{m.name} <FacultyTag show={m.isFaculty} /></dd>
            <dt>{m.isFaculty ? "Faculty ID" : "Register no"}</dt><dd className="num">{regNo}</dd>
            {m.info && <><dt>Department</dt><dd>{m.info}</dd></>}
            {m.phone && <><dt>Phone</dt><dd>{m.phone}</dd></>}
          </dl>
        </div>

        <form className="form bare" onSubmit={submit} style={{ marginTop: 14 }}>
          <label className="check">
            <input type="checkbox" checked={idVerified} onChange={(e) => { setIdVerified(e.target.checked); setError(""); }} />
            I've checked their ID card and it shows <b>{regNo}</b>
          </label>
          <label>
            Note <small>(optional, e.g. "collected by student in person")</small>
            <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          {error && <p className="error">{error}</p>}
          <div>
            <button disabled={busy}>{busy ? "Saving..." : "✓ Confirm handover"}</button>
            <button type="button" className="secondary" onClick={onClose}>Cancel</button>
          </div>
        </form>
      </div>
    </div>
  );
}
