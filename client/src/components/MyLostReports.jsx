import api, { errMsg } from "../api";
import { Skeleton } from "./Kit";
import { FileSearch, MapPin, Bell, PartyPopper, Plus } from "lucide-react";
import { useUI } from "../ui";
import { fmtDate, fmtAgo } from "../format";
import { StatusPill, Thumb } from "./ItemBits";

// The "My lost reports" section of the student / faculty dashboard.
// Open reports list the found items that may be theirs, with "This is mine" / "Not mine".
export default function MyLostReports({ reports, requested, onReport, onClaim, onChange }) {
  const { toast, confirm } = useUI();

  const dismiss = async (report, item) => {
    try {
      await api.post(`/reports/${report._id}/dismiss`, { itemId: item._id });
      toast("Got it — we won't suggest that item again");
    } catch (err) {
      if (err.response?.status !== 401) toast(errMsg(err, "Action failed"), "error");
    }
    onChange();
  };

  const close = async (report) => {
    const ok = await confirm({
      title: "Close this report?",
      message: `Use this if you found your ${report.title} some other way, or have stopped looking. You won't get suggestions for it any more.`,
      confirmText: "Close report",
    });
    if (!ok) return;
    try {
      await api.post(`/reports/${report._id}/close`);
      toast("Report closed");
    } catch (err) {
      if (err.response?.status !== 401) toast(errMsg(err, "Action failed"), "error");
    }
    onChange();
  };

  return (
    <div className="section" id="lost-reports">
      <div className="section-title">
        <h3><FileSearch className="ic-h" /> My lost reports</h3>
        <button className="accent" onClick={onReport}><Plus size={16} /> Report a lost item</button>
      </div>

      {reports === null && <Skeleton variant="rows" count={1} />}
      {reports?.length === 0 && (
        <div className="empty-state">
          <span className="empty-icon"><FileSearch size={28} /></span>
          <h3>Lost something?</h3>
          <p>Tell us what it is. Whenever the Admin Office uploads something similar, it'll show up right here.</p>
          <button onClick={onReport}>Report a lost item</button>
        </div>
      )}

      <div className="list">
        {reports?.map((r) => (
          <div className="request" key={r._id}>
            <div className="request-top">
              <Thumb item={r} />
              <div className="grow">
                <h3>{r.title}</h3>
                <p>
                  {r.category}
                  {r.locationLost && <> · <MapPin className="ic" /> {r.locationLost}</>}
                  {" · "}Lost {fmtDate(r.dateLost)} · Reported {fmtAgo(r.createdAt)}
                </p>
              </div>
              <StatusPill status={r.status} />
            </div>
            {r.description && <p className="proof" style={{ marginTop: 10 }}>{r.description}</p>}

            {r.status === "open" && r.matches.length > 0 && (
              <div className="matches">
                <h4><Bell className="ic" /> {r.matches.length === 1 ? "This found item may be yours" : `These ${r.matches.length} found items may be yours`}</h4>
                {r.matches.map(({ item, reasons }) => (
                  <div className="match" key={item._id}>
                    <Thumb item={item} />
                    <div className="grow">
                      <b>{item.title}</b>
                      <p><MapPin className="ic" /> {item.locationFound || "Unknown"} · Found {fmtDate(item.dateFound)}</p>
                      <span className="why">{reasons.join(" · ")}</span>
                    </div>
                    <div className="actions">
                      {requested.has(item._id) ? (
                        <span className="requested-note">✓ Requested</span>
                      ) : (
                        <>
                          <button className="accent" onClick={() => onClaim(item, r._id)}>This is mine</button>
                          <button className="secondary" onClick={() => dismiss(r, item)}>Not mine</button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {r.status === "open" && r.matches.length === 0 && (
              <p className="muted" style={{ margin: "8px 0" }}>
                Nothing similar has been handed in yet. New uploads are checked automatically.
              </p>
            )}
            {r.status === "found" && <p className="success"><PartyPopper className="ic" /> You got it back through the Lost & Found office.</p>}

            {r.status === "open" && <button className="secondary" onClick={() => close(r)}>Close report</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
