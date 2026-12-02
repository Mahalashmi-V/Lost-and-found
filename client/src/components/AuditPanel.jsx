import { useEffect, useState } from "react";
import { ShieldCheck, ShieldAlert, Search } from "lucide-react";
import api from "../api";
import { fmtDateTime } from "../format";

const GROUPS = [
  { value: "", label: "All activity" },
  { value: "auth.", label: "Sign-ins" },
  { value: "security.", label: "Security changes" },
  { value: "item.", label: "Items" },
  { value: "claim.", label: "Requests & handovers" },
  { value: "student.", label: "Students" },
  { value: "faculty.", label: "Faculty" },
  { value: "settings.", label: "Settings" },
];
const LIMIT = 50;
const tone = (a) => (/failed|delete|purge|disabled|revoked|reject/.test(a) ? "red" : /login|enabled|added|approve|handover|restore|create/.test(a) ? "green" : "grey");

// Admin: tamper-evident history of everything important that happened.
export default function AuditPanel() {
  const [group, setGroup] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [check, setCheck] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => {
      api.get("/security/audit", { params: { action: group || undefined, q: q || undefined, page, limit: LIMIT } })
        .then((r) => setData(r.data)).catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [group, q, page]);

  const verify = () => { setCheck("checking"); api.get("/security/audit/verify").then((r) => setCheck(r.data)).catch(() => setCheck(null)); };
  const pages = data ? Math.max(1, Math.ceil(data.total / LIMIT)) : 1;

  return (
    <div>
      <div className="filters">
        <select value={group} onChange={(e) => { setGroup(e.target.value); setPage(1); }} aria-label="Activity type">
          {GROUPS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
        </select>
        <span className="input-icon grow"><Search size={16} />
          <input placeholder="Search who / what..." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} style={{ paddingLeft: 36, width: "100%" }} />
        </span>
        <button className="secondary" onClick={verify} disabled={check === "checking"}><ShieldCheck size={16} /> Check integrity</button>
      </div>

      {check && check !== "checking" && (
        <div className={`sec-banner ${check.ok ? "strong" : "weak"}`}>
          {check.ok ? <ShieldCheck size={24} /> : <ShieldAlert size={24} />}
          <div>
            <b>{check.ok ? `All ${check.checked} entries are intact` : "The audit log has been tampered with"}</b>
            <p>{check.ok ? "No entry has been changed or removed since it was written." : `${check.reason} at entry #${check.brokenAt}. Investigate and restore from a backup.`}</p>
          </div>
        </div>
      )}

      <div className="table-wrap">
        <table className="table audit-table">
          <thead><tr><th>#</th><th>When</th><th>Who</th><th>What happened</th><th>IP</th></tr></thead>
          <tbody>
            {data?.entries.map((e) => (
              <tr key={e.seq}>
                <td className="num muted">{e.seq}</td>
                <td>{fmtDateTime(e.at)}</td>
                <td>{e.actor || <span className="muted">{e.actorType}</span>}{e.actorType !== "admin" && e.actor && <small className="muted"> ({e.actorType})</small>}</td>
                <td className="wrap"><span className={`act ${tone(e.action)}`}>{e.action}</span> {e.summary}</td>
                <td className="num muted">{e.ip}</td>
              </tr>
            ))}
            {data?.entries.length === 0 && <tr><td colSpan={5} className="empty">Nothing recorded yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="pager">
          <button className="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹ Newer</button>
          <span>Page {page} of {pages}</span>
          <button className="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Older ›</button>
        </div>
      )}
    </div>
  );
}
