import { useEffect, useRef, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import {
  UserRound, Camera, Trash2, Mail, Phone, Lock, IdCard, Building2, GraduationCap, Briefcase,
  CalendarDays, Clock, ShieldCheck, ClipboardList, LoaderCircle, PackageCheck, FileSearch, BadgeCheck,
} from "lucide-react";
import api, { errMsg } from "../api";
import { useSession } from "../session";
import { useUI } from "../ui";
import { fmtDate, fmtDateTime } from "../format";
import { resizeImage } from "../image";
import { PageHeader, Avatar } from "../components/Kit";

// "My profile" for students and faculty: details, photo, contact info, activity.
export default function Profile() {
  const { session, refreshProfile } = useSession();
  const { toast, confirm } = useUI();
  const [p, setP] = useState(null);
  const [contact, setContact] = useState({ email: "", phone: "" });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef(null);

  const isMember = !!session?.isMember;
  const load = () => api.get("/profile").then((r) => {
    setP(r.data);
    setContact({ email: r.data.email || "", phone: r.data.phone || "" });
  }).catch(() => {});
  useEffect(() => { if (isMember) load(); }, [isMember]);

  if (!isMember) return <Navigate to="/login?next=/profile" replace />;

  const isFaculty = session.role === "faculty";
  const pageClass = isFaculty ? "student-page faculty-page" : "student-page";
  const changed = p && (contact.email !== (p.email || "") || contact.phone !== (p.phone || ""));

  const saveContact = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.put("/profile", contact);
      setP((cur) => ({ ...cur, ...data }));
      toast("Contact details saved");
      refreshProfile();
    } catch (err) {
      if (err.response?.status !== 401) toast(errMsg(err, "Couldn't save"), "error");
    } finally {
      setSaving(false);
    }
  };

  const uploadPhoto = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("avatar", await resizeImage(file, 512, 0.85));
      const { data } = await api.post("/profile/avatar", fd);
      setP((cur) => ({ ...cur, ...data }));
      toast("Profile photo updated");
      refreshProfile();
    } catch (err) {
      if (err.response?.status !== 401) toast(errMsg(err, "Upload failed"), "error");
    } finally {
      setUploading(false);
    }
  };

  const removePhoto = async () => {
    const ok = await confirm({ title: "Remove your profile photo?", message: "Your initials will be shown instead.", confirmText: "Remove photo" });
    if (!ok) return;
    try {
      const { data } = await api.delete("/profile/avatar");
      setP((cur) => ({ ...cur, ...data }));
      toast("Profile photo removed");
      refreshProfile();
    } catch (err) {
      if (err.response?.status !== 401) toast(errMsg(err, "Couldn't remove photo"), "error");
    }
  };

  return (
    <div className={pageClass}>
      <div className="container">
        <PageHeader icon={UserRound} title="My profile" subtitle="Your details, photo and activity in the Lost & Found portal" />

        {!p ? <div className="skeleton sk-profile" aria-busy="true" aria-label="Loading" /> : (
          <div className="profile-grid">
            {/* ---------- Identity card ---------- */}
            <aside className="panel profile-card">
              <div className="avatar-wrap">
                <Avatar name={p.name} src={p.avatar} size={112} />
                {uploading && <span className="avatar-busy"><LoaderCircle className="spin" size={28} /></span>}
              </div>
              <h2>{p.name}</h2>
              <span className={`role-badge ${p.role}`}>
                {isFaculty ? <Briefcase size={14} /> : <GraduationCap size={14} />}
                {isFaculty ? "Faculty" : "Student"}
              </span>
              <p className="muted num">{p.id}</p>
              <div className="profile-photo-actions">
                <button type="button" className="secondary" disabled={uploading} onClick={() => fileRef.current.click()}>
                  <Camera size={16} /> {p.avatar ? "Change photo" : "Add photo"}
                </button>
                {p.avatar && (
                  <button type="button" className="ghost" onClick={removePhoto} aria-label="Remove photo"><Trash2 size={16} /></button>
                )}
              </div>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { uploadPhoto(e.target.files[0]); e.target.value = ""; }} />
              <p className="hint-small">A clear photo of your face helps the Admin Office recognise you at handover.</p>
            </aside>

            <div className="profile-main">
              {/* ---------- Activity ---------- */}
              <section className="panel">
                <h3 className="panel-title"><ClipboardList size={18} /> Activity</h3>
                <div className="mini-stats">
                  <div><span className="mini-icon blue"><ClipboardList size={18} /></span><b>{p.activity.requests}</b><small>Requests sent</small></div>
                  <div><span className="mini-icon amber"><LoaderCircle size={18} /></span><b>{p.activity.inProgress}</b><small>In progress</small></div>
                  <div><span className="mini-icon green"><PackageCheck size={18} /></span><b>{p.activity.collected}</b><small>Items collected</small></div>
                  <div><span className="mini-icon violet"><FileSearch size={18} /></span><b>{p.activity.lostReports}</b><small>Lost reports</small></div>
                  <div><span className="mini-icon green"><BadgeCheck size={18} /></span><b>{p.activity.foundReports}</b><small>Found via portal</small></div>
                </div>
                <Link to="/dashboard" className="text-link">Go to my dashboard →</Link>
              </section>

              {/* ---------- Personal details (read-only) ---------- */}
              <section className="panel">
                <h3 className="panel-title"><IdCard size={18} /> Personal details</h3>
                <dl className="detail-list">
                  <div><dt><IdCard size={16} /> {p.idLabel}</dt><dd className="num">{p.id}</dd></div>
                  <div><dt><UserRound size={16} /> Full name</dt><dd>{p.name}</dd></div>
                  <div><dt><Building2 size={16} /> Department</dt><dd>{p.department || "—"}</dd></div>
                  {isFaculty
                    ? <div><dt><Briefcase size={16} /> Designation</dt><dd>{p.designation || "—"}</dd></div>
                    : <div><dt><GraduationCap size={16} /> Year</dt><dd>{p.year ? `Year ${p.year}` : "—"}</dd></div>}
                  <div><dt><CalendarDays size={16} /> Date of birth</dt><dd>{fmtDate(p.dob)}</dd></div>
                </dl>
                <p className="locked-note">
                  <Lock size={14} /> These details are used to log in, so only the Admin Office can change them.
                </p>
              </section>

              {/* ---------- Contact details (editable) ---------- */}
              <section className="panel">
                <h3 className="panel-title"><Mail size={18} /> Contact details</h3>
                <p className="muted">The Admin Office uses these to reach you about your items.</p>
                <form className="form bare contact-form" onSubmit={saveContact}>
                  <label>Email
                    <span className="input-icon"><Mail size={16} />
                      <input type="email" maxLength={120} placeholder="name@college.edu" value={contact.email}
                        onChange={(e) => setContact({ ...contact, email: e.target.value })} />
                    </span>
                  </label>
                  <label>Phone
                    <span className="input-icon"><Phone size={16} />
                      <input type="tel" maxLength={20} placeholder="98765 43210" value={contact.phone}
                        onChange={(e) => setContact({ ...contact, phone: e.target.value })} />
                    </span>
                  </label>
                  <div className="form-actions">
                    <button disabled={!changed || saving}>{saving ? "Saving..." : "Save changes"}</button>
                    {changed && <button type="button" className="secondary" onClick={() => setContact({ email: p.email || "", phone: p.phone || "" })}>Discard</button>}
                  </div>
                </form>
              </section>

              {/* ---------- Account ---------- */}
              <section className="panel">
                <h3 className="panel-title"><ShieldCheck size={18} /> Account</h3>
                <dl className="detail-list">
                  <div><dt><CalendarDays size={16} /> Member since</dt><dd>{fmtDate(p.memberSince)}</dd></div>
                  <div><dt><Clock size={16} /> Last login</dt><dd>{p.lastLoginAt ? fmtDateTime(p.lastLoginAt) : "—"}</dd></div>
                  <div><dt><UserRound size={16} /> Account created by</dt><dd>{p.source === "self" ? "You (self-registered)" : "The Admin Office"}</dd></div>
                </dl>
              </section>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
