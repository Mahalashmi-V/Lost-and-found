import { useEffect, useRef, useState } from "react";
import { ImagePlus, Camera } from "lucide-react";
import api, { API, errMsg } from "../api";
import { useUI } from "../ui";
import { resizeAll, fmtSize } from "../image";
import { photosOf } from "./ItemBits";

const MAX_PHOTOS = 5;

const toForm = (item) => ({
  title: item?.title || "",
  description: item?.description || "",
  category: item?.category || "Other",
  locationFound: item?.locationFound || "",
  dateFound: item?.dateFound ? item.dateFound.slice(0, 10) : "",
  privateNotes: item?.privateNotes || "",
});

const UNDO_LABEL = { claimed: 'Undo "returned"', reserved: 'Undo "reserved"', disposed: 'Undo "cleared"' };

// Add a new item (item = null) or edit an existing one.
// Photos: up to 5, resized in the browser before upload; on phones "Take photo" opens the camera.
// Parent should pass key={item?._id || "new"} so the form resets when switching items.
export default function ItemForm({ item, categories, onSaved, onCancel }) {
  const editing = !!item;
  const { toast } = useUI();
  const [form, setForm] = useState(toForm(item));
  const [kept, setKept] = useState(photosOf(item));       // existing photos still on the item (edit)
  const [added, setAdded] = useState([]);                  // [{ file, url }] new photos to upload
  const [cover, setCover] = useState(photosOf(item)[0] || null); // existing photo chosen as cover
  const [busyPhotos, setBusyPhotos] = useState(false);
  const [saved, setSaved] = useState(null);                // { before, after } bytes, for the hint
  const [saving, setSaving] = useState(false);
  const fileRef = useRef(null);
  const cameraRef = useRef(null);

  // Free the preview URLs when photos change / the form unmounts
  useEffect(() => () => added.forEach((a) => URL.revokeObjectURL(a.url)), [added]);

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const room = MAX_PHOTOS - kept.length - added.length;

  const addFiles = async (fileList) => {
    const files = [...fileList].slice(0, room);
    if (!files.length) return;
    if (fileList.length > room) toast(`Only ${MAX_PHOTOS} photos per item — the extra ones were skipped`, "error");
    setBusyPhotos(true);
    const small = await resizeAll(files);
    setSaved((s) => ({
      before: (s?.before || 0) + files.reduce((t, f) => t + f.size, 0),
      after: (s?.after || 0) + small.reduce((t, f) => t + f.size, 0),
    }));
    setAdded((cur) => [...cur, ...small.map((file) => ({ file, url: URL.createObjectURL(file) }))]);
    setBusyPhotos(false);
  };

  const submit = async (e) => {
    e.preventDefault();
    const fd = new FormData();
    Object.entries(form).forEach(([k, v]) => { if (v !== undefined) fd.append(k, v); });
    added.forEach((a) => fd.append("images", a.file));
    if (editing) {
      const removed = photosOf(item).filter((p) => !kept.includes(p));
      if (removed.length) fd.append("removeImages", JSON.stringify(removed));
      if (cover && kept.includes(cover)) fd.append("coverImage", cover);
    }

    setSaving(true);
    try {
      let uploaded;
      if (editing) await api.put(`/items/${item._id}`, fd);
      else uploaded = (await api.post("/items", fd)).data;
      if (!editing) {
        setForm(toForm(null));
        setAdded([]);
        setSaved(null);
        e.target.reset();
      }
      const n = uploaded?.possibleOwners || 0;
      toast(editing ? "Changes saved"
        : n ? `"${form.title}" uploaded — ${n} ${n > 1 ? "people have" : "person has"} reported losing something similar. They'll see it on their dashboard.`
        : `"${form.title}" uploaded`);
      onSaved();
    } catch (err) {
      if (err.response?.status !== 401) toast(errMsg(err, "Save failed"), "error");
    } finally {
      setSaving(false);
    }
  };

  // Shown order: kept photos (cover first) then new ones
  const keptOrdered = cover && kept.includes(cover) ? [cover, ...kept.filter((p) => p !== cover)] : kept;

  return (
    <form className="form" onSubmit={submit}>
      <h2>{editing ? `Edit: ${item.title}` : "Upload Found Item"}</h2>
      <input required maxLength={100} placeholder="Title" value={form.title} onChange={set("title")} />
      <select value={form.category} onChange={set("category")} aria-label="Category">
        {categories.map((c) => <option key={c}>{c}</option>)}
      </select>
      <textarea maxLength={1000} placeholder="Public description (keep identifying details out)" value={form.description} onChange={set("description")} />
      <input maxLength={100} placeholder="Location found" value={form.locationFound} onChange={set("locationFound")} />
      <input type="date" value={form.dateFound} onChange={set("dateFound")} />
      <label>
        Private notes <small>(admins only, used to check claims)</small>
        <textarea
          maxLength={1000}
          placeholder="e.g. Student card inside says 'J. Tan', red sticker on back"
          value={form.privateNotes}
          onChange={set("privateNotes")}
        />
      </label>

      <div className="photo-field">
        <span className="photo-label">Photos <small>({kept.length + added.length}/{MAX_PHOTOS}{kept.length + added.length > 0 && " · the first one is the cover"})</small></span>
        <div className="photo-strip">
          {keptOrdered.map((p, idx) => (
            <div className={`photo-tile ${idx === 0 ? "cover" : ""}`} key={p}>
              <img src={API + p} alt="" />
              {idx === 0 ? <span className="cover-tag">Cover</span>
                : <button type="button" className="tile-btn cover-btn" onClick={() => setCover(p)} title="Make this the cover">★</button>}
              <button type="button" className="tile-btn remove-btn" onClick={() => setKept(kept.filter((k) => k !== p))} aria-label="Remove photo">×</button>
            </div>
          ))}
          {added.map((a, idx) => (
            <div className={`photo-tile new ${keptOrdered.length === 0 && idx === 0 ? "cover" : ""}`} key={a.url}>
              <img src={a.url} alt="" />
              {keptOrdered.length === 0 && idx === 0 && <span className="cover-tag">Cover</span>}
              <button type="button" className="tile-btn remove-btn" onClick={() => setAdded(added.filter((x) => x !== a))} aria-label="Remove photo">×</button>
            </div>
          ))}
          {room > 0 && (
            <div className="photo-add">
              <button type="button" className="secondary" disabled={busyPhotos} onClick={() => fileRef.current.click()}><ImagePlus size={16} /> Add photos</button>
              <button type="button" className="secondary camera-btn" disabled={busyPhotos} onClick={() => cameraRef.current.click()}><Camera size={16} /> Take photo</button>
            </div>
          )}
        </div>
        {busyPhotos && <small className="muted">Resizing photos…</small>}
        {saved && saved.before > saved.after && (
          <small className="muted">Photos shrunk from {fmtSize(saved.before)} to {fmtSize(saved.after)} for faster upload.</small>
        )}
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
      </div>

      {editing && UNDO_LABEL[item.status] && (
        <label className="check">
          <input type="checkbox" onChange={(e) => setForm({ ...form, status: e.target.checked ? "available" : undefined })} />
          {" "}{UNDO_LABEL[item.status]} (mark available again)
        </label>
      )}

      <div>
        <button disabled={saving || busyPhotos}>{saving ? "Saving..." : editing ? "Save changes" : "Upload"}</button>
        {editing && <button type="button" className="secondary" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}
