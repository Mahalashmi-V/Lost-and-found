import { useState } from "react";
import { startAuthentication, browserSupportsWebAuthn } from "@simplewebauthn/browser";
import { Fingerprint, ShieldCheck, KeyRound } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import api, { errMsg } from "../api";
import { useSession } from "../session";

// Only allow redirects inside this app ("/path", not "//other-site")
const safeNext = (p) => (p && p.startsWith("/") && !p.startsWith("//") ? p : null);

const ROLES = [
  { key: "student", label: "Student" },
  { key: "faculty", label: "Faculty" },
  { key: "admin", label: "Admin" },
];

export default function Login() {
  const [params] = useSearchParams();
  const asParam = params.get("as");
  const [role, setRole] = useState(ROLES.some((r) => r.key === asParam) ? asParam : "student");
  const [student, setStudent] = useState({ registerNo: "", dob: "" });
  const [faculty, setFaculty] = useState({ facultyId: "", department: "", dob: "" });
  const [admin, setAdmin] = useState({ username: "", password: "" });
  const [mfa, setMfa] = useState(null);          // { mfaToken, methods } after a correct admin password
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const passkeysSupported = browserSupportsWebAuthn();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { login } = useSession();
  const navigate = useNavigate();
  const next = safeNext(params.get("next"));

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const { data } =
        role === "student" ? await api.post("/auth/student/login", student)
        : role === "faculty" ? await api.post("/auth/faculty/login", faculty)
        : mfa ? await api.post("/auth/admin/mfa", useRecovery ? { mfaToken: mfa.mfaToken, recoveryCode: code } : { mfaToken: mfa.mfaToken, code })
        : await api.post("/auth/admin/login", admin);
      if (data.mfaRequired) {             // correct password -> second step
        setMfa(data);
        setCode("");
        setUseRecovery(!data.methods.totp && !data.methods.passkey);
        return;
      }
      await login();
      navigate(next || (role === "admin" ? "/admin" : "/dashboard"));
    } catch (err) {
      setError(errMsg(err, "Login failed. Please try again."));
      if (err.response?.status === 401 && mfa && /timed out/.test(err.response.data?.message || "")) setMfa(null);
    } finally {
      setBusy(false);
    }
  };

  // Passkey: fingerprint / face / Windows Hello — no password needed
  const passkeyLogin = async () => {
    setError("");
    setBusy(true);
    try {
      const { data: opt } = await api.post("/auth/admin/passkey/options", {});
      const response = await startAuthentication({ optionsJSON: opt.options });
      await api.post("/auth/admin/passkey/verify", { challengeToken: opt.challengeToken, response });
      await login();
      navigate(next || "/admin");
    } catch (err) {
      setError(err.name === "NotAllowedError" ? "Passkey sign-in was cancelled" : errMsg(err, "Passkey sign-in failed"));
    } finally {
      setBusy(false);
    }
  };

  const switchTo = (r) => { setRole(r); setError(""); setMfa(null); };
  const registerLink = `/register?as=${role}${next ? `&next=${encodeURIComponent(next)}` : ""}`;

  return (
    <div className={`auth-page ${role === "admin" ? "admin-bg" : role === "faculty" ? "faculty-bg" : ""}`}>
    <div className="container narrow">
      <div className="form">
        <div className="tabs full">
          {ROLES.map((r) => (
            <button key={r.key} type="button" className={role === r.key ? "active" : ""} onClick={() => switchTo(r.key)}>
              {r.label}
            </button>
          ))}
        </div>

        {params.get("expired") && <p className="notice">Your session has expired. Please log in again.</p>}
        {params.get("next") && role !== "admin" && !params.get("expired") && (
          <p className="notice">Please log in to claim an item.</p>
        )}

        <form className="form bare" onSubmit={submit}>
          {role === "student" && (
            <>
              <h2>Student Login</h2>
              <label>
                Register number
                <input
                  required autoFocus maxLength={30} placeholder="e.g. 21CS001"
                  value={student.registerNo}
                  onChange={(e) => setStudent({ ...student, registerNo: e.target.value })}
                />
              </label>
              <label>
                Date of birth
                <input
                  required type="date" max={new Date().toISOString().slice(0, 10)}
                  value={student.dob}
                  onChange={(e) => setStudent({ ...student, dob: e.target.value })}
                />
              </label>
            </>
          )}

          {role === "faculty" && (
            <>
              <h2>Faculty Login</h2>
              <label>
                Faculty ID
                <input
                  required autoFocus maxLength={30} placeholder="e.g. FAC1024"
                  value={faculty.facultyId}
                  onChange={(e) => setFaculty({ ...faculty, facultyId: e.target.value })}
                />
              </label>
              <label>
                Department
                <input
                  required maxLength={60} placeholder="e.g. Computer Science"
                  value={faculty.department}
                  onChange={(e) => setFaculty({ ...faculty, department: e.target.value })}
                />
              </label>
              <label>
                Date of birth
                <input
                  required type="date" max={new Date().toISOString().slice(0, 10)}
                  value={faculty.dob}
                  onChange={(e) => setFaculty({ ...faculty, dob: e.target.value })}
                />
              </label>
            </>
          )}

          {role === "admin" && !mfa && (
            <>
              <h2>Admin Login</h2>
              <input required autoFocus placeholder="Username" autoComplete="username" value={admin.username}
                onChange={(e) => setAdmin({ ...admin, username: e.target.value })} />
              <input required type="password" placeholder="Password" autoComplete="current-password" value={admin.password}
                onChange={(e) => setAdmin({ ...admin, password: e.target.value })} />
            </>
          )}

          {role === "admin" && mfa && (
            <>
              <h2 className="with-icon"><ShieldCheck size={22} /> Two-step verification</h2>
              {!mfa.methods.totp ? (
                <p className="notice">Your password is right. Now confirm with your passkey below.</p>
              ) : !useRecovery ? (
                <label>
                  6-digit code from your authenticator app
                  <input required autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7}
                    className="code-input" placeholder="123 456" value={code} onChange={(e) => setCode(e.target.value)} />
                </label>
              ) : (
                <label>
                  One of your recovery codes
                  <input required autoFocus autoComplete="off" className="code-input" placeholder="ABCD-EFGH" maxLength={12}
                    value={code} onChange={(e) => setCode(e.target.value)} />
                </label>
              )}
              {mfa.methods.totp && (
                <button type="button" className="link" onClick={() => { setUseRecovery(!useRecovery); setCode(""); setError(""); }}>
                  {useRecovery ? "Use the authenticator app instead" : "Lost your phone? Use a recovery code"}
                </button>
              )}
            </>
          )}

          {error && <p className="error">{error}</p>}
          {!(role === "admin" && mfa && !mfa.methods.totp && !useRecovery) && (
            <button disabled={busy}>{busy ? "Checking..." : role === "admin" && mfa ? "Verify" : "Login"}</button>
          )}
          {role === "admin" && mfa && (
            <button type="button" className="secondary" onClick={() => { setMfa(null); setError(""); }}>Back</button>
          )}
        </form>

        {role === "admin" && passkeysSupported && (
          <div className="passkey-login">
            <span className="or">or</span>
            <button type="button" className="secondary passkey-btn" disabled={busy} onClick={passkeyLogin}>
              <Fingerprint size={18} /> Sign in with a passkey
            </button>
            <small className="muted"><KeyRound size={12} /> Fingerprint, face or Windows Hello — set it up in Admin → Security</small>
          </div>
        )}

        {role !== "admin" && (
          <p className="muted">
            Not registered yet? <Link to={registerLink}>Create your {role} account</Link>
          </p>
        )}
      </div>
    </div>
    </div>
  );
}
