import { useEffect, useState } from "react";
import { MapPin, Gift, Trash2, Hourglass, Brush, Sparkles, CalendarClock, Package } from "lucide-react";
import api, { errMsg } from "../api";
import { useUI } from "../ui";
import { fmtDate } from "../format";
import { Thumb } from "./ItemBits";

const ACTION_LABEL = { donated: "Donated", discarded: "Thrown away", other: "Cleared" };

// Admin: unclaimed items past the retention period -> donate / dispose / keep longer.
export default function CleanupPanel({ onChange }) {
  const { toast, confirm } = useUI();
  const [data, setData] = useState(null);
  const [days, setDays] = useState("");
  const [savingDays, setSavingDays] = useState(false);
  const [trash, setTrash] = useState([]);

  const load = () => {
    api.get("/cleanup").then((r) => { setData(r.data); setDays(String(r.data.retentionDays)); }).catch(() => {});
    api.get("/items/trash/list").then((r) => setTrash(r.data)).catch(() => {});
  };

  const restore = async (it) => {
    try { await api.post(`/items/${it._id}/restore`); toast(`"${it.title}" restored`); }
    catch (err) { if (err.response?.status !== 401) toast(errMsg(err, "Couldn't restore"), "error"); }
    refresh();
  };
  const purge = async (it) => {
    const ok = await confirm({ title: `Delete "${it.title}" forever?`, message: "Its photos and request history will be erased. This really can't be undone.", confirmText: "Delete forever", danger: true });
    if (!ok) return;
    try { await api.delete(`/items/${it._id}/purge`); toast(`"${it.title}" deleted permanently`); }
    catch (err) { if (err.response?.status !== 401) toast(errMsg(err, "Couldn't delete"), "error"); }
    refresh();
  };
  useEffect(() => { load(); }, []);

  const refresh = () => { load(); onChange?.(); };

  const saveDays = async (e) => {
    e.preventDefault();
    setSavingDays(true);
    try {
      await api.put("/cleanup/settings", { retentionDays: Number(days) });
      toast(`Unclaimed items are now flagged after ${days} days`);
      refresh();
    } catch (err) {
      if (err.response?.status !== 401) toast(errMsg(err, "Couldn't save"), "error");
    } finally {
      setSavingDays(false);
    }
  };

  const dispose = async (item, action) => {
    const ok = await confirm({
      title: action === "donated" ? `Donate "${item.title}"?` : `Throw away "${item.title}"?`,
      message: "It will be removed from the public list. Anyone with a pending request is told. You can undo this from the Items tab if it was a mistake.",
      confirmText: action === "donated" ? "Mark as donated" : "Mark as thrown away",
      danger: action !== "donated",
    });
    if (!ok) return;
    try {
      await api.post(`/cleanup/${item._id}/dispose`, { action });
      toast(`"${item.title}" marked as ${ACTION_LABEL[action].toLowerCase()}`);
    } catch (err) {
      if (err.response?.status !== 401) toast(errMsg(err, "Action failed"), "error");
    }
    refresh();
  };

  const keep = async (item) => {
    try {
      await api.post(`/cleanup/${item._id}/extend`, { days: 30 });
      toast(`Keeping "${item.title}" for 30 more days`);
    } catch (err) {
      if (err.response?.status !== 401) toast(errMsg(err, "Action failed"), "error");
    }
    refresh();
  };

  if (!data) return <p className="muted">Loading...</p>;

  const Row = ({ it, overdue }) => (
    <div className="row-card">
      <Thumb item={it} />
      <div className="grow">
        <h3>{it.title}</h3>
        <p><MapPin className="ic" /> {it.locationFound || "Unknown"} · Found {fmtDate(it.dateFound)} · <b>{it.daysHeld} days</b> in the office</p>
        <p>{overdue ? "Due for clean-up since" : "Due"} {fmtDate(it.dueDate)}{it.keepUntil && " (kept longer)"}</p>
      </div>
      <div className="actions">
        <button onClick={() => dispose(it, "donated")}><Gift size={16} /> Donate</button>
        <button className="danger" onClick={() => dispose(it, "discarded")}><Trash2 size={16} /> Throw away</button>
        <button className="secondary" onClick={() => keep(it)}>Keep 30 more days</button>
      </div>
    </div>
  );

  return (
    <div>
      <form className="row-card retention" onSubmit={saveDays}>
        <div className="grow">
          <h3><Hourglass className="ic-h" /> How long to keep unclaimed items</h3>
          <p>Items still unclaimed after this many days appear below for donation or disposal.</p>
        </div>
        <div className="actions">
          <input type="number" min={7} max={730} required value={days} onChange={(e) => setDays(e.target.value)} aria-label="Days to keep unclaimed items" />
          <span>days</span>
          <button disabled={savingDays || Number(days) === data.retentionDays}>Save</button>
        </div>
      </form>

      <div className="section">
        <div className="section-title">
          <h3><Brush className="ic-h" /> Overdue ({data.overdue.length})</h3>
          <p className="muted">Unclaimed for more than {data.retentionDays} days</p>
        </div>
        {data.overdue.length === 0
          ? <div className="empty-state"><span className="empty-icon"><Sparkles size={28} /></span>Nothing is overdue. Nice and tidy.</div>
          : <div className="list">{data.overdue.map((it) => <Row key={it._id} it={it} overdue />)}</div>}
      </div>

      {data.dueSoon.length > 0 && (
        <div className="section">
          <div className="section-title"><h3><CalendarClock className="ic-h" /> Due in the next 7 days ({data.dueSoon.length})</h3></div>
          <div className="list">{data.dueSoon.map((it) => <Row key={it._id} it={it} />)}</div>
        </div>
      )}

      <div className="section">
        <div className="section-title">
          <h3><Trash2 className="ic-h" /> Trash ({trash.length})</h3>
          <p className="muted">Deleted items can be restored for 30 days, then they're removed for good</p>
        </div>
        {trash.length === 0
          ? <div className="empty-state" style={{ marginBottom: 28 }}>The Trash is empty.</div>
          : (
            <div className="list" style={{ marginBottom: 28 }}>
              {trash.map((it) => (
                <div className="row-card" key={it._id}>
                  <Thumb item={it} />
                  <div className="grow">
                    <h3>{it.title}</h3>
                    <p>Deleted {fmtDate(it.deletedAt)} by {it.deletedBy} · removed for good on {fmtDate(it.purgeAt)}</p>
                  </div>
                  <div className="actions">
                    <button onClick={() => restore(it)}>Restore</button>
                    <button className="ghost" onClick={() => purge(it)}><Trash2 size={16} /> Delete forever</button>
                  </div>
                </div>
              ))}
            </div>
          )}
      </div>

      <div className="section">
        <div className="section-title"><h3><Package className="ic-h" /> Recently cleared</h3></div>
        {data.disposed.length === 0
          ? <div className="empty-state">No items have been donated or thrown away yet.</div>
          : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Item</th><th>Found</th><th>Cleared as</th><th>On</th><th>By</th><th>Note</th></tr></thead>
                <tbody>
                  {data.disposed.map((it) => (
                    <tr key={it._id}>
                      <td>{it.title}</td><td>{fmtDate(it.dateFound)}</td><td>{ACTION_LABEL[it.disposal?.action]}</td>
                      <td>{fmtDate(it.disposal?.at)}</td><td>{it.disposal?.by}</td><td>{it.disposal?.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </div>
    </div>
  );
}
