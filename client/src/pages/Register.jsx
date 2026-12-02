import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import api, { errMsg } from "../api";
import { useSession } from "../session";

const safeNext = (p) => (p && p.startsWith("/") && !p.startsWith("//") ? p : null);

const EMPTY = {
  student: { registerNo: "", name: "", dob: "", department: "", year: "", email: "", phone: "" },
  faculty: { facultyId: "", name: "", department: "", dob: "", designation: "", email: "", phone: "" },
};

// Self-registration for students and faculty
export default function Register() {
  const [params] = useSearchParams();
  const [role, setRole] = useState(params.get("as") === "faculty" ? "faculty" : "student");
  const [form, setForm] = useState(EMPTY[role]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { login } = useSession();
  const navigate = useNavigate();

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const switchTo = (r) => { setRole(r); setForm(EMPTY[r]); setError(""); };

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const { data } = await api.post(`/auth/${role}/register`, form);
      await login();
      navigate(safeNext(params.get("next")) || "/dashboard");
    } catch (err) {
      setError(errMsg(err, "Registration failed. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`auth-page ${role === "faculty" ? "faculty-bg" : ""}`}>
    <div className="container narrow">
      <form className="form" onSubmit={submit}>
        <div className="tabs full">
          <button type="button" className={role === "student" ? "active" : ""} onClick={() => switchTo("student")}>Student</button>
          <button type="button" className={role === "faculty" ? "active" : ""} onClick={() => switchTo("faculty")}>Faculty</button>
        </div>

        {role === "student" ? (
          <>
            <h2>Student Registration</h2>
            <p className="muted">You'll log in with your register number and date of birth.</p>
            <label>Register number *
              <input required maxLength={30} minLength={3}
                placeholder="e.g. 21CS001" value={form.registerNo} onChange={set("registerNo")} />
            </label>
            <label>Full name *
              <input required maxLength={100} value={form.name} onChange={set("name")} />
            </label>
            <label>Date of birth *
              <input required type="date" max={new Date().toISOString().slice(0, 10)} value={form.dob} onChange={set("dob")} />
            </label>
            <div className="row">
              <label>Department
                <input maxLength={60} placeholder="e.g. CSE" value={form.department} onChange={set("department")} />
              </label>
              <label>Year
                <select value={form.year} onChange={set("year")}>
                  <option value="">—</option>
                  {["1", "2", "3", "4", "5"].map((y) => <option key={y} value={y}>Year {y}</option>)}
                </select>
              </label>
            </div>
          </>
        ) : (
          <>
            <h2>Faculty Registration</h2>
            <p className="muted">You'll log in with your faculty ID, department and date of birth.</p>
            <label>Faculty ID *
              <input required maxLength={30} minLength={3}
                placeholder="e.g. FAC1024" value={form.facultyId} onChange={set("facultyId")} />
            </label>
            <label>Full name *
              <input required maxLength={100} value={form.name} onChange={set("name")} />
            </label>
            <label>Department * <small>(type it the same way each time you log in)</small>
              <input required maxLength={60} placeholder="e.g. Computer Science" value={form.department} onChange={set("department")} />
            </label>
            <label>Date of birth *
              <input required type="date" max={new Date().toISOString().slice(0, 10)} value={form.dob} onChange={set("dob")} />
            </label>
            <label>Designation
              <input maxLength={60} placeholder="e.g. Assistant Professor" value={form.designation} onChange={set("designation")} />
            </label>
          </>
        )}

        <label>Email
          <input type="email" maxLength={120} value={form.email} onChange={set("email")} />
        </label>
        <label>Phone
          <input type="tel" maxLength={20} value={form.phone} onChange={set("phone")} />
        </label>
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>{busy ? "Creating account..." : "Register"}</button>
        <p className="muted">Already registered? <Link to={`/login?as=${role}`}>Log in</Link></p>
      </form>
    </div>
    </div>
  );
}
