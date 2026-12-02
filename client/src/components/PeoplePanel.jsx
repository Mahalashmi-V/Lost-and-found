import { Fragment, useEffect, useState } from "react";
import api, { API, errMsg } from "../api";
import { fmtDate, fmtDateTime, toInputDate, useEscape } from "../format";
import { useUI } from "../ui";
import { StatusPill } from "./ItemBits";

const LIMIT = 50;
const today = () => new Date().toISOString().slice(0, 10);

// What differs between the Students and Faculty tabs. Everything else is shared.
const KINDS = {
  students: {
    api: "/students",
    listKey: "students",
    idField: "registerNo",
    idLabel: "Reg No",
    singular: "student",
    plural: "students",
    searchPlaceholder: "Search name, reg no, email, phone...",
    fields: [
      { key: "registerNo", label: "Register number", required: true, minLength: 3, maxLength: 30 },
      { key: "name", label: "Full name", required: true, maxLength: 100 },
      { key: "dob", label: "Date of birth", required: true, type: "date", hint: "the student's login password" },
      { key: "department", label: "Department", maxLength: 60, half: true },
      { key: "year", label: "Year", maxLength: 20, half: true },
      { key: "email", label: "Email", type: "email", maxLength: 120 },
      { key: "phone", label: "Phone", type: "tel", maxLength: 20 },
    ],
    columns: [
      { label: "Name", render: (p) => p.name },
      { label: "Date of birth", render: (p) => fmtDate(p.dob) },
      { label: "Department", render: (p) => p.department },
      { label: "Year", render: (p) => p.year },
    ],
    details: [
      { label: "Date of birth", render: (p) => fmtDate(p.dob) },
      { label: "Department", render: (p) => p.department || "—" },
      { label: "Year", render: (p) => p.year || "—" },
    ],
    template:
      "register no,name,dob,department,year,email,phone\n" +
      "21CS001,Priya Sharma,2004-05-14,CSE,3,priya@college.edu,9876543210\n" +
      "21EC014,Arun Kumar,15/08/2003,ECE,3,,\n",
    importHelp: <>Columns: <b>register no, name, dob</b> (required), department, year, email, phone.
      Dates can be YYYY-MM-DD or DD/MM/YYYY.</>,
  },
  faculty: {
    api: "/faculty",
    listKey: "faculty",
    idField: "facultyId",
    idLabel: "Faculty ID",
    singular: "faculty member",
    plural: "faculty members",
    searchPlaceholder: "Search name, faculty ID, department, email...",
    fields: [
      { key: "facultyId", label: "Faculty ID", required: true, minLength: 3, maxLength: 30 },
      { key: "name", label: "Full name", required: true, maxLength: 100 },
      { key: "department", label: "Department", required: true, maxLength: 60, hint: "part of the faculty login" },
      { key: "dob", label: "Date of birth", required: true, type: "date", hint: "part of the faculty login" },
      { key: "designation", label: "Designation", maxLength: 60, placeholder: "e.g. Assistant Professor" },
      { key: "email", label: "Email", type: "email", maxLength: 120 },
      { key: "phone", label: "Phone", type: "tel", maxLength: 20 },
    ],
    columns: [
      { label: "Name", render: (p) => p.name },
      { label: "Department", render: (p) => p.department },
      { label: "Date of birth", render: (p) => fmtDate(p.dob) },
      { label: "Designation", render: (p) => p.designation },
    ],
    details: [
      { label: "Department", render: (p) => p.department || "—" },
      { label: "Date of birth", render: (p) => fmtDate(p.dob) },
      { label: "Designation", render: (p) => p.designation || "—" },
    ],
    template:
      "faculty id,name,department,dob,designation,email,phone\n" +
      "FAC1024,Dr. Meena Rao,Computer Science,1982-03-21,Associate Professor,meena@college.edu,9876500001\n" +
      "FAC2051,Ravi Shankar,Mechanical,05/11/1979,Assistant Professor,,\n",
    importHelp: <>Columns: <b>faculty id, name, department, dob</b> (required), designation, email, phone.
      Dates can be YYYY-MM-DD or DD/MM/YYYY.</>,
  },
};

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Admin: list, search, add, edit, import, (de)activate and delete students or faculty.
export default function PeoplePanel({ kind }) {
  const K = KINDS[kind];
  const { toast, confirm } = useUI();
  const [data, setData] = useState({ total: 0, [K.listKey]: [] });
  const [departments, setDepartments] = useState([]);
  const [filters, setFilters] = useState({ q: "", department: "", source: "", active: "" });
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState(null); // { type: "form", person? } | { type: "import" } | { type: "view", id }

  const load = () => {
    const params = { ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)), page, limit: LIMIT };
    api.get(K.api, { params }).then((r) => setData(r.data)).catch(() => {});
    api.get(`${K.api}/departments`).then((r) => setDepartments(r.data)).catch(() => {});
  };

  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [filters, page]);

  const setFilter = (k) => (e) => { setFilters({ ...filters, [k]: e.target.value }); setPage(1); };

  const act = async (fn, done) => {
    try { await fn(); toast(done); } catch (err) {
      if (err.response?.status !== 401) toast(errMsg(err, "Action failed"), "error");
    }
    load();
  };
  const toggleActive = async (p) => {
    if (p.active) {
      const ok = await confirm({
        title: `Deactivate ${p.name}?`,
        message: "They'll be logged out and won't be able to log in or request items until you activate them again.",
        confirmText: "Deactivate",
        danger: true,
      });
      if (!ok) return;
    }
    act(() => api.put(`${K.api}/${p._id}`, { active: !p.active }), `${p.name} ${p.active ? "deactivated" : "activated"}`);
  };
  const remove = async (p) => {
    const ok = await confirm({
      title: `Delete ${p.name} (${p[K.idField]})?`,
      message: "Their account will be removed, pending requests rejected and reserved items released. This can't be undone.",
      confirmText: `Delete ${K.singular}`,
      danger: true,
    });
    if (ok) act(() => api.delete(`${K.api}/${p._id}`), `${p.name} deleted`);
  };

  const people = data[K.listKey] || [];
  const pages = Math.max(1, Math.ceil(data.total / LIMIT));
  const closeAndReload = () => { setModal(null); load(); };
  const colCount = K.columns.length + 8;

  return (
    <div>
      <div className="filters">
        <input placeholder={K.searchPlaceholder} value={filters.q} onChange={setFilter("q")} className="grow" />
        <select value={filters.department} onChange={setFilter("department")} aria-label="Department">
          <option value="">All departments</option>
          {departments.map((d) => <option key={d}>{d}</option>)}
        </select>
        <select value={filters.source} onChange={setFilter("source")} aria-label="Added by">
          <option value="">Added by anyone</option>
          <option value="admin">Added by admin</option>
          <option value="self">Self-registered</option>
        </select>
        <select value={filters.active} onChange={setFilter("active")} aria-label="Status">
          <option value="">Active & inactive</option>
          <option value="true">Active</option>
          <option value="false">Deactivated</option>
        </select>
        <button onClick={() => setModal({ type: "form" })}>+ Add {K.singular}</button>
        <button className="secondary" onClick={() => setModal({ type: "import" })}>Import CSV</button>
      </div>

      <p className="muted">{data.total} {data.total === 1 ? K.singular : K.plural}</p>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{K.idLabel}</th>
              {K.columns.map((c) => <th key={c.label}>{c.label}</th>)}
              <th>Email</th><th>Phone</th><th>Added by</th><th>Requests</th><th>Last login</th><th>Status</th><th></th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p._id} className={p.active ? "" : "inactive"}>
                <td><button className="link" onClick={() => setModal({ type: "view", id: p._id })}>{p[K.idField]}</button></td>
                {K.columns.map((c) => <td key={c.label}>{c.render(p)}</td>)}
                <td>{p.email && <a href={`mailto:${p.email}`}>{p.email}</a>}</td>
                <td>{p.phone}</td>
                <td>{p.source === "self" ? "Self" : "Admin"}</td>
                <td>{p.claims}{p.pendingClaims > 0 && <span className="count">{p.pendingClaims}</span>}</td>
                <td>{p.lastLoginAt ? fmtDateTime(p.lastLoginAt) : "Never"}</td>
                <td><StatusPill status={p.active ? "active" : "inactive"} /></td>
                <td className="actions">
                  <button onClick={() => setModal({ type: "form", person: p })}>Edit</button>
                  <button className="secondary" onClick={() => toggleActive(p)}>{p.active ? "Deactivate" : "Activate"}</button>
                  <button className="danger" onClick={() => remove(p)}>Delete</button>
                </td>
              </tr>
            ))}
            {people.length === 0 && (
              <tr><td colSpan={colCount} className="empty">No {K.plural} found.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <div className="pager">
          <button className="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹ Prev</button>
          <span>Page {page} of {pages}</span>
          <button className="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next ›</button>
        </div>
      )}

      {modal?.type === "form" && <PersonForm K={K} person={modal.person} onClose={() => setModal(null)} onSaved={closeAndReload} />}
      {modal?.type === "import" && <ImportForm K={K} onClose={closeAndReload} />}
      {modal?.type === "view" && <PersonDetails K={K} id={modal.id} onClose={() => setModal(null)} />}
    </div>
  );
}

function Modal({ title, onClose, children, wide }) {
  useEscape(onClose);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Close">×</button>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

function PersonForm({ K, person, onClose, onSaved }) {
  const editing = !!person;
  const { toast } = useUI();
  const initial = Object.fromEntries(K.fields.map((f) => [
    f.key, f.type === "date" ? toInputDate(person?.[f.key]) : person?.[f.key] ?? "",
  ]));
  const [form, setForm] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (editing) await api.put(`${K.api}/${person._id}`, form);
      else await api.post(K.api, form);
      toast(editing ? `${cap(K.singular)} updated` : `${form.name} added`);
      onSaved();
    } catch (err) {
      setError(errMsg(err, "Save failed"));
      setBusy(false);
    }
  };

  const input = (f) => (
    <label key={f.key}>
      {f.label}{f.required && " *"} {f.hint && <small>({f.hint})</small>}
      <input
        required={f.required} type={f.type || "text"} minLength={f.minLength} maxLength={f.maxLength}
        max={f.type === "date" ? today() : undefined} placeholder={f.placeholder}
        value={form[f.key]} onChange={set(f.key)}
      />
    </label>
  );

  // Put consecutive "half" fields side by side
  const rows = [];
  K.fields.forEach((f, i) => {
    if (f.half && K.fields[i - 1]?.half) return;
    if (f.half && K.fields[i + 1]?.half) rows.push(<div className="row" key={f.key}>{input(f)}{input(K.fields[i + 1])}</div>);
    else rows.push(input(f));
  });

  return (
    <Modal title={editing ? `Edit ${person.name}` : `Add ${K.singular}`} onClose={onClose}>
      <form className="form bare" onSubmit={submit}>
        {rows}
        {error && <p className="error">{error}</p>}
        <div>
          <button disabled={busy}>{busy ? "Saving..." : editing ? "Save changes" : `Add ${K.singular}`}</button>
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}

function ImportForm({ K, onClose }) {
  const [file, setFile] = useState(null);
  const [update, setUpdate] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const templateUrl = URL.createObjectURL(new Blob([K.template], { type: "text/csv" }));

  const submit = async (e) => {
    e.preventDefault();
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    setBusy(true);
    setError("");
    try {
      const { data } = await api.post(`${K.api}/import${update ? "?update=true" : ""}`, fd);
      setResult(data);
    } catch (err) {
      setError(errMsg(err, "Import failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Import ${K.plural} from CSV`} onClose={onClose}>
      {result ? (
        <div>
          <p className="success">
            Added {result.added} · Updated {result.updated} · Skipped (already existed) {result.skipped} · Errors {result.errors.length}
          </p>
          {result.errors.length > 0 && (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Line</th><th>{K.idLabel}</th><th>Problem</th></tr></thead>
                <tbody>
                  {result.errors.map((er, i) => (
                    <tr key={i}><td>{er.line}</td><td>{er.registerNo || er.id}</td><td>{er.message}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <button onClick={onClose}>Done</button>
        </div>
      ) : (
        <form className="form bare" onSubmit={submit}>
          <p className="muted">
            {K.importHelp} You can save an Excel sheet as CSV.{" "}
            <a href={templateUrl} download={`${K.listKey}-template.csv`}>Download a template</a>
          </p>
          <input type="file" accept=".csv,text/csv" required onChange={(e) => setFile(e.target.files[0] || null)} />
          <label className="check">
            <input type="checkbox" checked={update} onChange={(e) => setUpdate(e.target.checked)} />
            Update {K.plural} who already exist (otherwise they're skipped)
          </label>
          {error && <p className="error">{error}</p>}
          <div>
            <button disabled={busy || !file}>{busy ? "Importing..." : "Import"}</button>
            <button type="button" className="secondary" onClick={onClose}>Cancel</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function PersonDetails({ K, id, onClose }) {
  const [p, setP] = useState(null);
  useEffect(() => { api.get(`${K.api}/${id}`).then((r) => setP(r.data)).catch(() => {}); }, [id]);

  return (
    <Modal title={p ? `${p.name} (${p[K.idField]})` : "Loading..."} onClose={onClose} wide>
      {p && (
        <>
          <dl className="details">
            {K.details.map((d) => <Fragment key={d.label}><dt>{d.label}</dt><dd>{d.render(p)}</dd></Fragment>)}
            <dt>Email</dt><dd>{p.email ? <a href={`mailto:${p.email}`}>{p.email}</a> : "—"}</dd>
            <dt>Phone</dt><dd>{p.phone || "—"}</dd>
            <dt>Added by</dt><dd>{p.source === "self" ? "Self-registered" : "Admin"} on {fmtDateTime(p.createdAt)}</dd>
            <dt>Last login</dt><dd>{p.lastLoginAt ? fmtDateTime(p.lastLoginAt) : "Never"}</dd>
            <dt>Status</dt><dd>{p.active ? "Active" : "Deactivated"}</dd>
          </dl>
          <h3>Requests ({p.claimList.length})</h3>
          {p.claimList.length === 0 && <p className="muted">No requests yet.</p>}
          {p.claimList.map((c) => (
            <div className="mini-claim" key={c._id}>
              {c.item?.image && <img src={API + c.item.image} alt="" />}
              <div>
                <b>{c.item?.title || "(item deleted)"}</b> <StatusPill status={c.status} />
                <br /><small>{fmtDateTime(c.createdAt)}</small>
                <p className="proof">{c.proof}</p>
                {c.adminNote && <small>Note: {c.adminNote}</small>}
              </div>
            </div>
          ))}
        </>
      )}
    </Modal>
  );
}
