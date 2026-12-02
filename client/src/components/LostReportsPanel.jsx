import { useEffect, useState } from "react";
import { Phone, FileSearch, MapPin } from "lucide-react";
import api from "../api";
import { fmtDate, fmtAgo, useEscape, usePolling } from "../format";
import { StatusPill, Thumb, FacultyTag } from "./ItemBits";

// Owner details for a lost report (student or faculty, or the saved snapshot if deleted)
export function reportOwner(r) {
  const p = r.student || r.faculty;
  const isFaculty = r.ownerType === "faculty";
  return {
    name: p?.name || r.ownerName,
    id: p?.registerNo || p?.facultyId || r.ownerId,
    isFaculty,
    info: [p?.department, isFaculty ? p?.designation : p?.year && `Year ${p.year}`].filter(Boolean).join(" · "),
    email: p?.email,
    phone: p?.phone,
  };
}

function OwnerLine({ r }) {
  const o = reportOwner(r);
  return (
    <p>
      <b>{o.name}</b> <FacultyTag show={o.isFaculty} /> · <span className="num">{o.id}</span>
      {o.info && <> · {o.info}</>}
      {o.email && <> · <a href={`mailto:${o.email}`}>{o.email}</a></>}
      {o.phone && <> · <Phone className="ic" /> {o.phone}</>}
    </p>
  );
}

// Admin: everything students and faculty have reported lost, with suggested matches.
export default function LostReportsPanel() {
  const [status, setStatus] = useState("open");
  const [reports, setReports] = useState(null);

  const load = () => api.get("/reports", { params: { status } }).then((r) => setReports(r.data)).catch(() => setReports([]));
  useEffect(() => { load(); }, [status]);
  usePolling(load, 30000);

  return (
    <div>
      <div className="filters">
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Report status">
          <option value="open">Still looking</option>
          <option value="found">Got it back</option>
          <option value="closed">Closed by owner</option>
          <option value="all">All</option>
        </select>
      </div>

      {reports?.length === 0 && <div className="empty-state"><span className="empty-icon"><FileSearch size={28} /></span>No lost reports here.</div>}

      <div className="list">
        {reports?.map((r) => (
          <div className="request" key={r._id}>
            <div className="request-top">
              <Thumb item={r} />
              <div className="grow">
                <h3>{r.title}</h3>
                <p>{r.category}{r.locationLost && <> · <MapPin className="ic" /> {r.locationLost}</>} · Lost {fmtDate(r.dateLost)} · Reported {fmtAgo(r.createdAt)}</p>
                <OwnerLine r={r} />
              </div>
              <StatusPill status={r.status} />
            </div>
            {r.description && <p className="proof" style={{ marginTop: 10 }}>{r.description}</p>}
            {r.status === "open" && (
              r.matches.length > 0 ? (
                <div className="matches">
                  <h4>Possible matches among found items</h4>
                  {r.matches.map(({ item, score, reasons }) => (
                    <div className="match" key={item._id}>
                      <Thumb item={item} />
                      <div className="grow">
                        <b>{item.title}</b> <span className="score">{score} pts</span>
                        <p><MapPin className="ic" /> {item.locationFound || "Unknown"} · Found {fmtDate(item.dateFound)}</p>
                        <span className="why">{reasons.join(" · ")}</span>
                      </div>
                    </div>
                  ))}
                  <p className="muted">The owner sees these on their dashboard and can request the item.</p>
                </div>
              ) : <p className="muted">No matching found items yet.</p>
            )}
            {r.status === "found" && r.foundItem && <p className="success">Returned: {r.foundItem.title}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

// Admin: open reports that a found item may belong to (from the Items tab)
export function PossibleOwners({ item, onClose }) {
  const [list, setList] = useState(null);
  useEscape(onClose);
  useEffect(() => { api.get(`/reports/for-item/${item._id}`).then((r) => setList(r.data)).catch(() => setList([])); }, [item._id]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal wide" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Close">×</button>
        <h2>Who may own “{item.title}”?</h2>
        <p className="muted">Open lost reports that look like this item, best match first. They can already see it on their dashboard.</p>
        {list === null && <p className="muted">Loading...</p>}
        {list?.length === 0 && <p className="muted">No open reports match this item.</p>}
        {list?.map(({ report: r, score, reasons }) => (
          <div className="match" key={r._id}>
            <Thumb item={r} />
            <div className="grow">
              <b>{r.title}</b> <span className="score">{score} pts</span>
              <OwnerLine r={r} />
              <p>Lost {fmtDate(r.dateLost)}{r.locationLost && <> · <MapPin className="ic" /> {r.locationLost}</>}</p>
              <span className="why">{reasons.join(" · ")}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
