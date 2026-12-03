import { API } from "../api";

// Small shared building blocks for a consistent, professional look.

// App logo: a rounded square with a backpack mark
export function Logo({ size = 30 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="logo-mark">
      <defs>
        <linearGradient id="lf-logo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#dcd3f8" /><stop offset="1" stopColor="#c9e0f4" /></linearGradient>
        <linearGradient id="lf-gloss" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".8" /><stop offset=".5" stopColor="#fff" stopOpacity=".1" /><stop offset=".51" stopColor="#fff" stopOpacity="0" /></linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#lf-logo)" />
      <rect width="32" height="32" rx="9" fill="url(#lf-gloss)" />
      <path d="M11 12.5a5 5 0 0 1 10 0V24a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2z" fill="#5b4da0" />
      <path d="M13 12.5a3 3 0 0 1 6 0" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <rect x="13" y="17" width="6" height="4" rx="1.2" fill="#fff" />
    </svg>
  );
}

// Page title with an optional icon, subtitle and actions on the right
export function PageHeader({ icon: Icon, title, subtitle, children }) {
  return (
    <header className="page-header">
      <div className="page-header-text">
        <h1>{Icon && <span className="page-icon"><Icon size={22} strokeWidth={2} /></span>}{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children && <div className="page-header-actions">{children}</div>}
    </header>
  );
}

const initials = (name = "") =>
  name.replace(/^(dr|mr|mrs|ms|prof)\.?\s+/i, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";

// Soft background colour picked from the name, so everyone's initials look different
const TINTS = ["#e6d5ca", "#fff2cc", "#c8eae3", "#c9e0f4", "#dcd3f8", "#f8c8d0"];
const tint = (name = "") => TINTS[[...name].reduce((h, c) => h + c.charCodeAt(0), 0) % TINTS.length];

// Profile photo, or initials when there's no photo
export function Avatar({ name, src, size = 36, className = "" }) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.38) };
  if (src) return <img className={`avatar ${className}`} src={src.startsWith("blob:") ? src : API + src} alt={name} style={style} />;
  return <span className={`avatar initials ${className}`} style={{ ...style, background: tint(name) }} aria-hidden="true">{initials(name)}</span>;
}

// Grey placeholders while content loads
export function Skeleton({ variant = "cards", count = 3 }) {
  if (variant === "rows")
    return <div className="list" aria-busy="true" aria-label="Loading">{Array.from({ length: count }, (_, i) => <div key={i} className="skeleton sk-row" />)}</div>;
  return (
    <div className="grid compact" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="card sk-card">
          <div className="skeleton sk-img" />
          <div className="skeleton sk-line w70" />
          <div className="skeleton sk-line w50" />
          <div className="skeleton sk-line w90" />
        </div>
      ))}
    </div>
  );
}

// Empty state with an icon
export function Empty({ icon: Icon, title, children, action }) {
  return (
    <div className="empty-state">
      {Icon && <span className="empty-icon"><Icon size={28} strokeWidth={1.75} /></span>}
      {title && <h3>{title}</h3>}
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
