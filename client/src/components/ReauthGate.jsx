import { useEffect, useRef, useState } from "react";
import { startAuthentication, browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { ShieldCheck, Fingerprint } from "lucide-react";
import api, { errMsg, setReauthHandler } from "../api";

// "Confirm it's you" — shown when the server asks for re-confirmation before a
// dangerous action (delete, clear items, security changes). On success the original
// request is retried automatically; confirmation lasts 10 minutes.
export default function ReauthGate() {
  const [open, setOpen] = useState(false);
  const [methods, setMethods] = useState({ totp: false, passkeys: 0 });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const resolver = useRef(null);

  useEffect(() => {
    setReauthHandler(() => new Promise((resolve) => {
      resolver.current = resolve;
      setPassword(""); setCode(""); setError("");
      setOpen(true);
      api.get("/security/status").then((r) => setMethods({ totp: r.data.totpEnabled, passkeys: r.data.passkeys.length })).catch(() => {});
    }));
    return () => setReauthHandler(null);
  }, []);

  const finish = (ok) => { setOpen(false); resolver.current?.(ok); resolver.current = null; };

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === "Escape") finish(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post("/auth/admin/reauth", { password, code });
      finish(true);
    } catch (err) {
      setError(errMsg(err, "Couldn't confirm"));
    } finally {
      setBusy(false);
    }
  };

  const withPasskey = async () => {
    setBusy(true);
    setError("");
    try {
      const { data: opt } = await api.post("/auth/admin/reauth/passkey/options", {});
      const response = await startAuthentication({ optionsJSON: opt.options });
      await api.post("/auth/admin/reauth/passkey/verify", { challengeToken: opt.challengeToken, response });
      finish(true);
    } catch (err) {
      setError(err.name === "NotAllowedError" ? "Cancelled" : errMsg(err, "Passkey not accepted"));
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={() => finish(false)}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="reauth-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="reauth-title" className="with-icon"><ShieldCheck size={22} /> Confirm it's you</h2>
        <p className="muted">This action can't easily be undone, so please confirm. You won't be asked again for 10 minutes.</p>
        {methods.passkeys > 0 && browserSupportsWebAuthn() && (
          <>
            <button type="button" className="passkey-btn full-width" disabled={busy} onClick={withPasskey}>
              <Fingerprint size={18} /> Confirm with passkey
            </button>
            <p className="or">or</p>
          </>
        )}
        <form className="form bare" onSubmit={submit}>
          <input type="password" required autoFocus placeholder="Your admin password" autoComplete="current-password"
            value={password} onChange={(e) => setPassword(e.target.value)} />
          {methods.totp && (
            <input required inputMode="numeric" autoComplete="one-time-code" className="code-input" placeholder="6-digit code"
              maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} />
          )}
          {error && <p className="error">{error}</p>}
          <div>
            <button disabled={busy}>{busy ? "Checking..." : "Confirm"}</button>
            <button type="button" className="secondary" onClick={() => finish(false)}>Cancel</button>
          </div>
        </form>
      </div>
    </div>
  );
}
