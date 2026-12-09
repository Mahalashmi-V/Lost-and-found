import { lazy, Suspense, useEffect, useState } from "react";
import {
  ShieldCheck, ShieldAlert, Smartphone, KeyRound, Lock, MonitorSmartphone, Plus, Download, Copy, Printer, LogOut, ScanFace, RotateCcw,
} from "lucide-react";
import api, { errMsg } from "../api";
import { useUI } from "../ui";
import { useSession } from "../session";
import { fmtDate, fmtDateTime, useEscape } from "../format";

const FaceScanner = lazy(() => import("./FaceScanner"));

// Admin → Security: face sign-in, authenticator app, recovery codes, password, sessions.
export default function SecurityPanel() {
  const { toast, confirm } = useUI();
  const { refresh } = useSession();
  const [st, setSt] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [setup, setSetup] = useState(null);      // { qr, secret } while setting up the authenticator
  const [setupCode, setSetupCode] = useState("");
  const [codes, setCodes] = useState(null);      // recovery codes to show once
  const [pw, setPw] = useState({ current: "", next: "", again: "" });
  const [busy, setBusy] = useState("");
  const [faceSetup, setFaceSetup] = useState(false); // camera dialog open

  const load = () => {
    api.get("/security/status").then((r) => setSt(r.data)).catch(() => {});
    api.get("/security/sessions").then((r) => setSessions(r.data)).catch(() => {});
  };
  useEffect(load, []);

  const run = async (key, fn, done) => {
    setBusy(key);
    try { const r = await fn(); if (done) toast(done); return r; }
    catch (err) { if (err.response?.status !== 401) toast(errMsg(err, "Something went wrong"), "error"); }
    finally { setBusy(""); load(); refresh(); }
  };

  // ---------- Authenticator app ----------
  const beginTotp = () => run("totp", async () => {
    const { data } = await api.post("/security/totp/begin", {});
    setSetup(data);
    setSetupCode("");
  });
  const confirmTotp = (e) => {
    e.preventDefault();
    run("totp", async () => {
      const { data } = await api.post("/security/totp/confirm", { code: setupCode });
      setSetup(null);
      setCodes(data.recoveryCodes);
    }, "Two-step verification is on");
  };
  const disableTotp = async () => {
    if (!(await confirm({ title: "Turn off two-step verification?", message: "Your account will be protected by the password only. This is much less safe.", confirmText: "Turn off", danger: true }))) return;
    run("totp", () => api.post("/security/totp/disable", {}), "Two-step verification turned off");
  };
  const newCodes = async () => {
    if (!(await confirm({ title: "Create new recovery codes?", message: "Your old recovery codes will stop working.", confirmText: "Create new codes" }))) return;
    run("rc", async () => { const { data } = await api.post("/security/recovery-codes", {}); setCodes(data.recoveryCodes); });
  };

  // ---------- Face sign-in ----------
  const saveFace = (samples) => run("face", async () => {
    const { data } = await api.post("/security/face/enroll", { samples });
    setFaceSetup(false);
    if (data.recoveryCodes) setCodes(data.recoveryCodes);
  }, "Face sign-in is on").finally(() => setFaceSetup(false));
  const disableFace = async () => {
    if (!(await confirm({ title: "Turn off face sign-in?", message: "Your saved face data will be deleted." + (st.totpEnabled ? "" : " Your account will be protected by the password only."), confirmText: "Turn off", danger: true }))) return;
    run("face", () => api.post("/security/face/disable", {}), "Face sign-in turned off");
  };

  // ---------- Password ----------
  const changePassword = (e) => {
    e.preventDefault();
    if (pw.next !== pw.again) { toast("The new passwords don't match", "error"); return; }
    run("pw", async () => {
      const { data } = await api.post("/security/password", { current: pw.current, next: pw.next });
      setPw({ current: "", next: "", again: "" });
      toast(`Password changed${data.signedOutOthers ? ` — ${data.signedOutOthers} other session(s) signed out` : ""}`);
    });
  };

  // ---------- Sessions ----------
  const signOut = (s) => run("s-" + s.id, () => api.delete(`/security/sessions/${s.id}`), "Session signed out");
  const signOutOthers = async () => {
    if (!(await confirm({ title: "Sign out everywhere else?", message: "Every other browser signed in to the admin account will be signed out.", confirmText: "Sign out others" }))) return;
    run("so", () => api.post("/security/sessions/revoke-others", {}), "Signed out of all other sessions");
  };

  if (!st) return <div className="skeleton sk-profile" aria-busy="true" />;

  const level = st.totpEnabled ? "strong" : st.faceEnabled ? "good" : "weak";

  return (
    <div className="security">
      <div className={`sec-banner ${level}`}>
        {level === "weak" ? <ShieldAlert size={28} /> : <ShieldCheck size={28} />}
        <div>
          <b>{level === "strong" ? "Your account is strongly protected" : level === "good" ? "Your account is protected" : "Your account is protected by a password only"}</b>
          <p>{level === "weak"
            ? "Anyone who learns the password can sign in. Turn on face sign-in or the authenticator app below."
            : level === "good" ? "Password + face scan. Add the authenticator app too for the strongest protection."
            : "Password + authenticator app" + (st.faceEnabled ? " or face scan" : "") + ", with recovery codes as a backup."}</p>
        </div>
      </div>

      <div className="sec-grid">
        {/* ---------- Face sign-in ---------- */}
        <section className="panel">
          <h3 className="panel-title"><ScanFace size={18} /> Face sign-in</h3>
          <p className="muted">After your password, look at the camera and blink. Only a mathematical description of your face is saved (encrypted) — never a photo.</p>
          {st.faceEnabled ? (
            <>
              <p className="sec-on"><ShieldCheck size={16} /> On · set up {fmtDate(st.faceEnrolledAt)}{st.faceLastUsedAt ? ` · last used ${fmtDateTime(st.faceLastUsedAt)}` : ""}</p>
              {!st.totpEnabled && <p className="muted">{st.recoveryCodesLeft} recovery code{st.recoveryCodesLeft === 1 ? "" : "s"} left for when the camera isn't available.</p>}
              <div className="btn-row">
                <button className="secondary" disabled={busy === "face"} onClick={() => setFaceSetup(true)}><RotateCcw size={16} /> Scan again</button>
                {!st.totpEnabled && <button className="secondary" disabled={busy === "rc"} onClick={newCodes}><KeyRound size={16} /> New recovery codes</button>}
                <button className="ghost" disabled={busy === "face"} onClick={disableFace}>Turn off</button>
              </div>
            </>
          ) : (
            <button disabled={busy === "face"} onClick={() => setFaceSetup(true)}><Plus size={16} /> Set up face sign-in</button>
          )}
        </section>

        {/* ---------- Authenticator app ---------- */}
        <section className="panel">
          <h3 className="panel-title"><Smartphone size={18} /> Authenticator app</h3>
          <p className="muted">After your password, enter a 6-digit code from Google Authenticator, Microsoft Authenticator or similar.</p>
          {st.totpEnabled ? (
            <>
              <p className="sec-on"><ShieldCheck size={16} /> On · {st.recoveryCodesLeft} recovery code{st.recoveryCodesLeft === 1 ? "" : "s"} left</p>
              <div className="btn-row">
                <button className="secondary" disabled={busy === "rc"} onClick={newCodes}><KeyRound size={16} /> New recovery codes</button>
                <button className="ghost" disabled={busy === "totp"} onClick={disableTotp}>Turn off</button>
              </div>
            </>
          ) : setup ? (
            <form className="totp-setup" onSubmit={confirmTotp}>
              <ol>
                <li>Open your authenticator app and scan this code:</li>
              </ol>
              <img src={setup.qr} alt="QR code for your authenticator app" width={180} height={180} />
              <small className="muted">Can't scan? Enter this key: <code className="key">{setup.secret.match(/.{1,4}/g).join(" ")}</code></small>
              <label>2. Type the 6-digit code it shows
                <input required autoFocus inputMode="numeric" className="code-input" placeholder="123 456" maxLength={7}
                  value={setupCode} onChange={(e) => setSetupCode(e.target.value)} />
              </label>
              <div className="btn-row">
                <button disabled={busy === "totp"}>Turn on</button>
                <button type="button" className="secondary" onClick={() => setSetup(null)}>Cancel</button>
              </div>
            </form>
          ) : (
            <button disabled={busy === "totp"} onClick={beginTotp}><Plus size={16} /> Set up authenticator app</button>
          )}
        </section>

        {/* ---------- Password ---------- */}
        <section className="panel">
          <h3 className="panel-title"><Lock size={18} /> Password</h3>
          {st.passwordFromEnv ? (
            <p className="muted">{st.passwordChangedAt ? `Last changed ${fmtDate(st.passwordChangedAt)}. ` : ""}The admin username and password come from <b>ADMIN_USER</b> and <b>ADMIN_PASS</b> in the server settings (Render → Environment). To change the password, change ADMIN_PASS there and redeploy — every admin session is then signed out.</p>
          ) : (<>
          <p className="muted">{st.passwordChangedAt ? `Last changed ${fmtDate(st.passwordChangedAt)}.` : ""} Use 12+ characters — a short sentence is easy to remember and hard to guess. Changing it signs out every other session.</p>
          <form className="form bare" onSubmit={changePassword}>
            <input type="password" required placeholder="Current password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
            <input type="password" required minLength={12} placeholder="New password (12+ characters)" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
            <input type="password" required placeholder="New password again" autoComplete="new-password" value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} />
            {pw.next && <PasswordMeter value={pw.next} />}
            <div><button disabled={busy === "pw"}>Change password</button></div>
          </form>
          </>)}
        </section>

        {/* ---------- Sessions ---------- */}
        <section className="panel">
          <h3 className="panel-title"><MonitorSmartphone size={18} /> Where you're signed in</h3>
          <p className="muted">Admin sessions end after 30 minutes without activity, and after 8 hours at most.</p>
          <ul className="sec-list">
            {sessions.map((s) => (
              <li key={s.id}>
                <MonitorSmartphone size={18} />
                <div className="grow">
                  <b>{s.device}{s.current && <span className="badge-soft">This browser</span>}</b>
                  <small>IP {s.ip} · signed in {fmtDateTime(s.createdAt)} with {s.method} · active {fmtDateTime(s.lastSeenAt)}</small>
                </div>
                {!s.current && <button className="ghost" disabled={busy === "s-" + s.id} onClick={() => signOut(s)}><LogOut size={16} /></button>}
              </li>
            ))}
          </ul>
          {sessions.length > 1 && <button className="secondary" disabled={busy === "so"} onClick={signOutOthers}><LogOut size={16} /> Sign out everywhere else</button>}
        </section>
      </div>

      {codes && <RecoveryCodes codes={codes} onClose={() => setCodes(null)} />}
      {faceSetup && <FaceSetup busy={busy === "face"} onDone={saveFace} onClose={() => setFaceSetup(false)} />}
    </div>
  );
}

// Camera dialog for setting up face sign-in: a blink, then five scans
function FaceSetup({ busy, onDone, onClose }) {
  useEscape(onClose);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="face-title" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Close">×</button>
        <h2 id="face-title" className="with-icon"><ScanFace size={22} /> Set up face sign-in</h2>
        <p className="muted">Sit in good light, look straight at the camera, and blink when asked. Remove sunglasses or a mask.</p>
        <Suspense fallback={<div className="face-scanner loading"><div className="face-frame" /><p className="face-status">Loading…</p></div>}>
          <FaceScanner mode="enroll" busy={busy} onResult={onDone} />
        </Suspense>
      </div>
    </div>
  );
}

function PasswordMeter({ value }) {
  const score = Math.min(4, (value.length >= 12) + (value.length >= 16) + (/\s/.test(value) || /[^A-Za-z0-9]/.test(value)) + (new Set(value).size >= 10));
  const label = ["Too weak", "Weak", "OK", "Good", "Strong"][score];
  return <div className={`pw-meter s${score}`}><span style={{ width: `${(score / 4) * 100}%` }} /><small>{label}</small></div>;
}

// Shown once after turning on two-step / creating new codes
function RecoveryCodes({ codes, onClose }) {
  const [saved, setSaved] = useState(false);
  useEscape(() => saved && onClose());
  const text = `Campus Lost & Found — admin recovery codes\nCreated ${new Date().toLocaleString()}\nEach code works once. Keep them somewhere safe and offline.\n\n${codes.join("\n")}\n`;
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "lost-found-recovery-codes.txt" });
    a.click();
    URL.revokeObjectURL(url);
    setSaved(true);
  };
  const copy = async () => { await navigator.clipboard.writeText(text).catch(() => {}); setSaved(true); };
  const print = () => {
    const w = window.open("", "_blank", "width=480,height=640");
    if (!w) return;
    w.document.write(`<pre style="font:16px monospace;padding:24px">${text.replace(/</g, "&lt;")}</pre>`);
    w.document.close();
    w.print();
    setSaved(true);
  };
  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="rc-title">
        <h2 id="rc-title" className="with-icon"><KeyRound size={22} /> Save your recovery codes</h2>
        <p className="muted">If you lose your phone, each of these codes lets you sign in <b>once</b>. This is the only time they're shown.</p>
        <div className="rc-grid">{codes.map((c) => <code key={c}>{c}</code>)}</div>
        <div className="btn-row">
          <button className="secondary" onClick={download}><Download size={16} /> Download</button>
          <button className="secondary" onClick={print}><Printer size={16} /> Print</button>
          <button className="secondary" onClick={copy}><Copy size={16} /> Copy</button>
        </div>
        <label className="check"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I've saved these codes somewhere safe</label>
        <div><button disabled={!saved} onClick={onClose}>Done</button></div>
      </div>
    </div>
  );
}
