import { lazy, Suspense, useEffect, useState } from "react";
import { ShieldCheck, ScanFace } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import api, { errMsg } from "../api";
import { useSession } from "../session";

// The face scanner (and its recognition library) only loads when it's needed
const FaceScanner = lazy(() => import("../components/FaceScanner"));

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
  const [mfaMode, setMfaMode] = useState("code");   // face | code | recovery
  const [faceTry, setFaceTry] = useState(0);         // remounts the scanner for another attempt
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
        : mfa ? await api.post("/auth/admin/mfa", mfaMode === "recovery" ? { mfaToken: mfa.mfaToken, recoveryCode: code } : { mfaToken: mfa.mfaToken, code })
        : await api.post("/auth/admin/login", admin);
      if (data.mfaRequired) {             // correct password -> second step
        setMfa(data);
        setCode("");
        setMfaMode(data.methods.face ? "face" : data.methods.totp ? "code" : "recovery");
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

  // Face scan finished: send the face descriptor (numbers only, no photo) for checking
  const verifyFace = async (descriptor) => {
    setError("");
    setBusy(true);
    try {
      await api.post("/auth/admin/mfa", { mfaToken: mfa.mfaToken, face: descriptor });
      await login();
      navigate(next || "/admin");
    } catch (err) {
      setError(errMsg(err, "Face sign-in failed. Please try again."));
      if (err.response?.status === 401 && /timed out/.test(err.response.data?.message || "")) setMfa(null);
      else setFaceTry((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };
  const useMode = (m) => { setMfaMode(m); setCode(""); setError(""); };

  // Admin tab chosen: start downloading and warming up face recognition in the
  // background, so it is ready by the time the password has been checked
  useEffect(() => {
    if (role === "admin") import("../face").then((m) => m.loadFace()).catch(() => {});
  }, [role]);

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
              <h2 className="with-icon">{mfaMode === "face" ? <ScanFace size={22} /> : <ShieldCheck size={22} />} {mfaMode === "face" ? "Face verification" : "Two-step verification"}</h2>
              {mfaMode === "face" ? (
                <>
                  <p className="muted">Your password is right. Look at the camera and blink when asked.</p>
                  <Suspense fallback={<div className="face-scanner loading"><div className="face-frame" /><p className="face-status">Loading…</p></div>}>
                    <FaceScanner key={faceTry} mode="verify" busy={busy} onResult={verifyFace} />
                  </Suspense>
                </>
              ) : mfaMode === "code" ? (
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
              <div className="mfa-switch">
                {mfa.methods.face && mfaMode !== "face" && <button type="button" className="link" onClick={() => useMode("face")}>Scan my face instead</button>}
                {mfa.methods.totp && mfaMode !== "code" && <button type="button" className="link" onClick={() => useMode("code")}>Use the authenticator app</button>}
                {mfaMode !== "recovery" && <button type="button" className="link" onClick={() => useMode("recovery")}>Use a recovery code</button>}
              </div>
            </>
          )}

          {error && <p className="error">{error}</p>}
          {!(role === "admin" && mfa && mfaMode === "face") && (
            <button disabled={busy}>{busy ? "Checking..." : role === "admin" && mfa ? "Verify" : "Login"}</button>
          )}
          {role === "admin" && mfa && (
            <button type="button" className="secondary" onClick={() => { setMfa(null); setError(""); }}>Back</button>
          )}
        </form>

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
