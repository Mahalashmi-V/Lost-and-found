import { useEffect, useState } from "react";
import api, { errMsg } from "../api";
import { useUI } from "../ui";
import { useEscape } from "../format";
import { resizeImage } from "../image";

const today = () => new Date().toISOString().slice(0, 10);

// Student / faculty: describe something they've lost. Matches against found items are shown afterwards.
export default function LostReportForm({ onClose, onSaved }) {
  const { toast } = useUI();
  const [categories, setCategories] = useState([]);
  const [form, setForm] = useState({ title: "", category: "Other", description: "", locationLost: "", dateLost: today() });
  const [image, setImage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEscape(onClose);

  useEffect(() => { api.get("/items/categories").then((r) => setCategories(r.data)).catch(() => {}); }, []);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    const fd = new FormData();
    Object.entries(form).forEach(([k, v]) => fd.append(k, v));
    if (image) fd.append("image", await resizeImage(image));
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post("/reports", fd);
      const n = data.matches?.length || 0;
      toast(n
        ? `Reported — ${n} found item${n > 1 ? "s" : ""} already look${n > 1 ? "" : "s"} like it. Check below.`
        : "Reported — we'll show you here as soon as something similar is handed in.");
      onSaved();
    } catch (err) {
      if (err.response?.status !== 401) setError(errMsg(err, "Couldn't save your report"));
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="lost-title" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Close">×</button>
        <h2 id="lost-title">Report a lost item</h2>
        <p className="muted">Describe what you lost. Whenever the Admin Office uploads something similar, it will show up on your dashboard.</p>
        <form className="form bare" onSubmit={submit}>
          <label>What did you lose? *
            <input required maxLength={100} placeholder="e.g. Black leather wallet" value={form.title} onChange={set("title")} autoFocus />
          </label>
          <label>Category
            <select value={form.category} onChange={set("category")}>
              {categories.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label>Description <small>(colour, brand, stickers, what's inside — the more detail, the better the matches)</small>
            <textarea rows={3} maxLength={1000} placeholder="e.g. Bifold, brown stitching, student ID and a metro card inside"
              value={form.description} onChange={set("description")} />
          </label>
          <div className="row">
            <label>Where did you lose it?
              <input maxLength={100} placeholder="e.g. Library 2nd floor" value={form.locationLost} onChange={set("locationLost")} />
            </label>
            <label>When? *
              <input required type="date" max={today()} value={form.dateLost} onChange={set("dateLost")} />
            </label>
          </div>
          <label>Photo <small>(optional — an old photo of it helps)</small>
            <input type="file" accept="image/*" onChange={(e) => setImage(e.target.files[0] || null)} />
          </label>
          {error && <p className="error">{error}</p>}
          <div>
            <button disabled={busy}>{busy ? "Saving..." : "Report lost item"}</button>
            <button type="button" className="secondary" onClick={onClose}>Cancel</button>
          </div>
        </form>
      </div>
    </div>
  );
}
