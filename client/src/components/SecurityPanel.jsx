import { useEffect, useState } from "react";
import { startRegistration, browserSupportsWebAuthn } from "@simplewebauthn/browser";
import {
  ShieldCheck, ShieldAlert, Fingerprint, Smartphone, KeyRound, Lock, MonitorSmartphone, Trash2, Plus, Download, Copy, Printer, LogOut,
} from "lucide-react";
import api, { errMsg } from "../api";
import { useUI } from "../ui";
import { useSession } from "../session";
import { fmtDate, fmtDateTime, useEscape } from "../format";

// Admin → Security: passkeys, authenticator app, recovery codes, password, sessions.
export default function SecurityPanel() {
  const { toast, confirm } = useUI();
  const { refresh } = useSession();
  const [st, setSt] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [setup, setSetup] = useState(null);      // { qr, secret } while setting up the authenticator
  const [setupCode, setSetupCode] = useState("");
  const [codes, setCodes] = useState(null);      // recovery codes to show once
  const [pkName, setPkName] = useState("");
  const [pw, setPw] = useState({ current: "", next: "", again: "" });
  const [busy, setBusy] = useState("");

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

  // ---------- Passkeys ----------
  const addPasskey = () => run("pk", async () => {
    const { data: opt } = await api.post("/security/passkeys/options", {});
    let response;
    try { response = await startRegistration({ optionsJSON: opt.options }); }
    catch (e) { throw Object.assign(new Error(), { response: { data: { message: e.name === "NotAllowedError" ? "Passkey setup was cancelled" : "This device couldn't create a passkey" } } }); }
    await api.post("/security/passkeys/verify", { challengeToken: opt.challengeToken, response, name: pkName || guessDeviceName() });
    setPkName("");
  }, "Passkey added — you can now sign in with it");

  const removePasskey = async (p) => {
    if (!(await confirm({ title: `Remove passkey "${p.name}"?`, message: "You won't be able to sign in with it any more.", confirmText: "Remove", danger: true }))) return;
    run("pk-" + p.id, () => api.delete(`/security/passkeys/${p.id}`), "Passkey removed");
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
    if (!(await confirm({ title: "Turn off two-step verification?", message: "Your account will be protected by the password only" + (st.passkeys.length ? " (and your passkeys)." : ". This is much less safe."), confirmText: "Turn off", danger: true }))) return;
    run("totp", () => api.post("/security/totp/disable", {}), "Two-step verification turned off");
  };
  const newCodes = async () => {
    if (!(await confirm({ title: "Create new recovery codes?", message: "Your old recovery codes will stop working.", confirmText: "Create new codes" }))) return;
    run("rc", async () => { const { data } = await api.post("/security/recovery-codes", {}); setCodes(data.recoveryCodes); });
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

  const level = st.passkeys.length && st.totpEnabled ? "strong" : st.passkeys.length || st.totpEnabled ? "good" : "weak";

  return (
    <div className="security">
      <div className={`sec-banner ${level}`}>
        {level === "weak" ? <ShieldAlert size={28} /> : <ShieldCheck size={28} />}
        <div>
          <b>{level === "strong" ? "Your account is strongly protected" : level === "good" ? "Your account is protected" : "Your account is protected by a password only"}</b>
          <p>{level === "weak"
            ? "Anyone who learns the password can sign in. Add a passkey or an authenticator app below."
            : level === "good" ? "Add the other method too, so you always have a backup way in." : "Passkey + authenticator app + recovery codes."}</p>
        </div>
      </div>

      <div className="sec-grid">
        {/* ---------- Passkeys ---------- */}
        <section className="panel">
          <h3 className="panel-title"><Fingerprint size={18} /> Passkeys <span className="badge-soft">Recommended</span></h3>
          <p className="muted">Sign in with your fingerprint, face or Windows Hello. Nothing to type or steal, and it only works on this website.</p>
          {st.passkeys.length > 0 && (
            <ul className="sec-list">
              {st.passkeys.map((p) => (
                <li key={p.id}>
                  <KeyRound size={18} />
                  <div className="grow"><b>{p.name}</b><small>Added {fmtDate(p.createdAt)} · {p.lastUsedAt ? `last used ${fmtDateTime(p.lastUsedAt)}` : "not used yet"}</small></div>
                  <button className="ghost" disabled={busy === "pk-" + p.id} onClick={() => removePasskey(p)} aria-label={`Remove ${p.name}`}><Trash2 size={16} /></button>
                </li>
              ))}
            </ul>
          )}
          {browserSupportsWebAuthn() ? (
            <div className="inline-form">
              <input placeholder="Name, e.g. Office PC" maxLength={60} value={pkName} onChange={(e) => setPkName(e.target.value)} />
              <button disabled={busy === "pk"} onClick={addPasskey}><Plus size={16} /> Add a passkey</button>
            </div>
          ) : <p className="error">This browser doesn't support passkeys.</p>}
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
          <p className="muted">{st.passwordChangedAt ? `Last changed ${fmtDate(st.passwordChangedAt)}.` : ""} Use 12+ characters — a short sentence is easy to remember and hard to guess. Changing it signs out every other session.</p>
          <form className="form bare" onSubmit={changePassword}>
            <input type="password" required placeholder="Current password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
            <input type="password" required minLength={12} placeholder="New password (12+ characters)" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
            <input type="password" required placeholder="New password again" autoComplete="new-password" value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} />
            {pw.next && <PasswordMeter value={pw.next} />}
            <div><button disabled={busy === "pw"}>Change password</button></div>
          </form>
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
    </div>
  );
}

function guessDeviceName() {
  const ua = navigator.userAgent;
  return /Windows/.test(ua) ? "Windows PC" : /Android/.test(ua) ? "Android phone" : /iPhone/.test(ua) ? "iPhone" : /Mac/.test(ua) ? "Mac" : "This device";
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
