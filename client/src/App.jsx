import { useEffect, useRef, useState } from "react";
import { Routes, Route, Link, NavLink, Navigate, useLocation, useNavigate } from "react-router-dom";
import { LayoutDashboard, Search, ShieldCheck, LogIn, LogOut, UserRound, ChevronDown, Menu, X } from "lucide-react";
import { useSession } from "./session";
import Home from "./pages/Home";
import Admin from "./pages/Admin";
import Login from "./pages/Login";
import Register from "./pages/Register";
import StudentDashboard from "./pages/StudentDashboard";
import Profile from "./pages/Profile";
import NotificationBell from "./components/NotificationBell";
import ReauthGate from "./components/ReauthGate";
import { Logo, Avatar } from "./components/Kit";

// Avatar button with a small menu: profile, dashboard, sign out
function UserMenu({ session, profile, onLogout }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const location = useLocation();
  useEffect(() => { setOpen(false); }, [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); window.removeEventListener("keydown", onKey); };
  }, [open]);

  const name = profile?.name || session.name;
  const roleLabel = session.role === "admin" ? "Administrator" : session.role === "faculty" ? "Faculty" : "Student";

  return (
    <div className="user-menu" ref={ref}>
      <button className="user-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu">
        <Avatar name={name} src={profile?.avatar} size={32} />
        <span className="user-btn-name">{name.split(" ").slice(0, 2).join(" ")}</span>
        <ChevronDown size={16} className={open ? "flip" : ""} />
      </button>
      {open && (
        <div className="menu-panel" role="menu">
          <div className="menu-head">
            <Avatar name={name} src={profile?.avatar} size={44} />
            <div>
              <b>{name}</b>
              <small>{roleLabel}{session.memberId && ` · ${session.memberId}`}</small>
            </div>
          </div>
          {session.isMember ? (
            <>
              <Link to="/profile" className="menu-item" role="menuitem"><UserRound size={16} /> My profile</Link>
              <Link to="/dashboard" className="menu-item" role="menuitem"><LayoutDashboard size={16} /> Dashboard</Link>
            </>
          ) : (
            <Link to="/admin" className="menu-item" role="menuitem"><ShieldCheck size={16} /> Admin dashboard</Link>
          )}
          <button className="menu-item danger-text" role="menuitem" onClick={onLogout}><LogOut size={16} /> Sign out</button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const { session, profile, logout, expiredRole, clearExpired } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  // Close the mobile menu whenever the page changes
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);

  // Session expired mid-use -> back to the right login form
  useEffect(() => {
    if (!expiredRole) return;
    navigate(`/login?as=${expiredRole}&expired=1`);
    clearExpired();
  }, [expiredRole]);

  const doLogout = () => { logout(); setMenuOpen(false); navigate("/"); };

  return (
    <div className="app-shell">
      <nav className="nav">
        <Link to="/" className="brand" aria-label="Campus Lost & Found — home">
          <Logo />
          <span className="brand-text">Campus <b>Lost & Found</b></span>
        </Link>

        <div id="nav-links" className={`nav-links ${menuOpen ? "open" : ""}`}>
          {session?.isMember && <NavLink to="/dashboard"><LayoutDashboard size={17} /> Dashboard</NavLink>}
          <NavLink to="/" end><Search size={17} /> {session?.isMember ? "Find items" : "Browse items"}</NavLink>
          {session?.role === "admin" && <NavLink to="/admin"><ShieldCheck size={17} /> Admin</NavLink>}
          {session?.isMember && <NavLink to="/profile" className="mobile-only"><UserRound size={17} /> My profile</NavLink>}
          {session && <button className="nav-btn mobile-only" onClick={doLogout}><LogOut size={17} /> Sign out</button>}
        </div>

        <div className="nav-right">
          {session && <NotificationBell key={session.role + session.memberId + session.username} />}
          {session
            ? <UserMenu session={session} profile={profile} onLogout={doLogout} />
            : <Link to="/login" className="login-link"><LogIn size={17} /> Log in</Link>}
          <button
            className="nav-toggle"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            aria-controls="nav-links"
            onClick={() => setMenuOpen((o) => !o)}
          >
            {menuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </nav>

      <main className="app-main">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/dashboard" element={<StudentDashboard />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/my-claims" element={<Navigate to="/dashboard" replace />} />
          <Route path="/admin" element={<Admin />} />
        </Routes>
      </main>

      {session?.role === "admin" && <ReauthGate />}
      <footer className="footer">
        <div className="footer-inner">
          <span className="footer-brand"><Logo size={22} /> Campus Lost &amp; Found</span>
          <span className="footer-note">Lost something? Report it. Found something? Hand it in at the Admin Office.</span>
          <span className="footer-copy">© {new Date().getFullYear()} Admin Office</span>
        </div>
      </footer>
    </div>
  );
}
