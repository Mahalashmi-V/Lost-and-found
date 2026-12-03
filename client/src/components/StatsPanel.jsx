import { useEffect, useState } from "react";
import { Download, MapPin } from "lucide-react";
import api, { errMsg } from "../api";
import { useUI } from "../ui";
import { categoryIcon } from "./ItemBits";

// Series colours: deeper shades of the pastel palette (lavender / blush / mint) so bars
// stay visible on the light panels; distinct in hue and lightness for colour-blind users.
const SERIES = [
  { key: "found", label: "Handed in", color: "#7d6fd0" },
  { key: "returned", label: "Returned to owner", color: "#e0849a" },
  { key: "disposed", label: "Donated / thrown away", color: "#4fae9a" },
];
const BAR = "#7d6fd0"; // single-series bars

// Round the axis maximum up to a friendly number
const niceMax = (v) => {
  if (v <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * pow * 4 >= v) * pow;
  return step * 4;
};

// Admin: how the Lost & Found office is doing.
export default function StatsPanel() {
  const { toast } = useUI();
  const [months, setMonths] = useState(6);
  const [s, setS] = useState(null);
  const [hover, setHover] = useState(null); // month index under the pointer
  const [downloading, setDownloading] = useState(false);

  useEffect(() => { api.get("/stats", { params: { months } }).then((r) => setS(r.data)).catch(() => {}); }, [months]);

  const download = async () => {
    setDownloading(true);
    try {
      const r = await api.get("/stats/export.csv", { responseType: "blob" });
      const url = URL.createObjectURL(r.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `lost-and-found-items-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      if (err.response?.status !== 401) toast(errMsg(err, "Download failed"), "error");
    } finally {
      setDownloading(false);
    }
  };

  if (!s) return <p className="muted">Loading...</p>;

  const t = s.totals;
  const max = niceMax(Math.max(1, ...s.monthly.flatMap((m) => SERIES.map((x) => m[x.key]))));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));
  const locMax = Math.max(1, ...s.topLocations.map((l) => l.count));
  const catMax = Math.max(1, ...s.categories.map((c) => c.count));

  return (
    <div className="stats-page">
      <div className="filters stats-toolbar">
        <select value={months} onChange={(e) => setMonths(Number(e.target.value))} aria-label="Time range">
          <option value={3}>Last 3 months</option>
          <option value={6}>Last 6 months</option>
          <option value={12}>Last 12 months</option>
        </select>
        <button className="secondary" onClick={download} disabled={downloading}>
          <Download size={16} /> {downloading ? "Preparing..." : "Download all items (CSV)"}
        </button>
      </div>

      <div className="stats">
        <div className="stat"><span className="label">Items handed in (all time)</span><span className="value">{t.items}</span></div>
        <div className="stat"><span className="label">Returned to owners</span><span className="value">{t.returned}</span></div>
        <div className="stat">
          <span className="label">Return rate</span>
          <span className="value">{t.returnRate === null ? "–" : `${t.returnRate}%`}</span>
          <small className="muted">of items that left the office</small>
        </div>
        <div className="stat">
          <span className="label">Average time to return</span>
          <span className="value">{t.avgDaysToReturn === null ? "–" : `${t.avgDaysToReturn} d`}</span>
          <small className="muted">from found to handed over</small>
        </div>
        <div className="stat"><span className="label">Still in the office</span><span className="value">{t.available + t.reserved}</span></div>
        <div className="stat"><span className="label">Open lost reports</span><span className="value">{s.reports.open}</span></div>
      </div>

      {/* ---------- Monthly chart ---------- */}
      <div className="chart-card">
        <h3>Items per month</h3>
        <div className="legend" aria-hidden="true">
          {SERIES.map((x) => <span key={x.key}><i style={{ background: x.color }} />{x.label}</span>)}
        </div>
        <div className="vchart" role="img"
          aria-label={`Items per month: ${s.monthly.map((m) => `${m.label}: ${m.found} handed in, ${m.returned} returned, ${m.disposed} cleared`).join("; ")}`}>
          <div className="vchart-grid" aria-hidden="true">
            {[...ticks].reverse().map((v) => <div key={v} className="gridline"><span>{v}</span></div>)}
          </div>
          <div className="vchart-cols" onMouseLeave={() => setHover(null)}>
            {s.monthly.map((m, i) => (
              <div key={m.month} className={`vchart-col ${hover === i ? "hover" : ""}`} onMouseEnter={() => setHover(i)}>
                <div className="bars">
                  {SERIES.map((x) => (
                    <div key={x.key} className="bar" style={{ height: `${(m[x.key] / max) * 100}%`, background: x.color }} />
                  ))}
                </div>
                <span className="xlabel">{m.label.split(" ")[0]}</span>
                {hover === i && (
                  <div className={`tooltip ${i > s.monthly.length / 2 ? "left" : ""}`}>
                    <b>{m.label}</b>
                    {SERIES.map((x) => (
                      <span key={x.key}><i style={{ background: x.color }} />{x.label}<b>{m[x.key]}</b></span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="table-wrap chart-table">
          <table className="table">
            <thead><tr><th>Month</th>{SERIES.map((x) => <th key={x.key}>{x.label}</th>)}</tr></thead>
            <tbody>
              {s.monthly.map((m) => (
                <tr key={m.month}><td>{m.label}</td>{SERIES.map((x) => <td key={x.key}>{m[x.key]}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="chart-pair">
        {/* ---------- Top locations ---------- */}
        <div className="chart-card">
          <h3>Where things get lost most</h3>
          <p className="muted">Locations where items were found (all time)</p>
          {s.topLocations.length === 0 && <p className="muted">No locations recorded yet.</p>}
          <ul className="hbars">
            {s.topLocations.map((l) => (
              <li key={l.location} title={`${l.location}: ${l.count} item${l.count > 1 ? "s" : ""}`}>
                <span className="hlabel"><MapPin className="ic" /> {l.location}</span>
                <span className="htrack"><span className="hbar" style={{ width: `${(l.count / locMax) * 100}%`, background: BAR }} /></span>
                <span className="hvalue">{l.count}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* ---------- Categories ---------- */}
        <div className="chart-card">
          <h3>What gets lost</h3>
          <p className="muted">Items by category (all time)</p>
          {s.categories.length === 0 && <p className="muted">No items yet.</p>}
          <ul className="hbars">
            {s.categories.map((c) => (
              <li key={c.category} title={`${c.category}: ${c.count} item${c.count > 1 ? "s" : ""}`}>
                <span className="hlabel">{categoryIcon(c.category)} {c.category}</span>
                <span className="htrack"><span className="hbar" style={{ width: `${(c.count / catMax) * 100}%`, background: BAR }} /></span>
                <span className="hvalue">{c.count}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="chart-card">
        <h3>Requests</h3>
        <div className="stats compact-stats">
          <div className="stat amber"><span className="label">Waiting for review</span><span className="value">{s.claims.pending}</span></div>
          <div className="stat blue"><span className="label">Waiting for handover</span><span className="value">{s.claims.approved}</span></div>
          <div className="stat green"><span className="label">Handed over</span><span className="value">{s.claims.collected}</span></div>
          <div className="stat grey"><span className="label">Not approved / cancelled</span><span className="value">{s.claims.rejected + s.claims.cancelled}</span></div>
          <div className="stat green"><span className="label">Lost reports resolved</span><span className="value">{s.reports.found}</span></div>
        </div>
      </div>
    </div>
  );
}
