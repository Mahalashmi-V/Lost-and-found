import { useEffect, useState } from "react";
import { PageHeader, Skeleton } from "../components/Kit";
import { Search } from "lucide-react";
import api from "../api";
import { useNavigate } from "react-router-dom";
import ClaimForm from "../components/ClaimForm";
import { useSession } from "../session";
import { usePolling } from "../format";
import { ItemCard } from "../components/ItemBits";

const EMPTY_FILTERS = { q: "", category: "", location: "", from: "", to: "", showClaimed: false };

export default function Home() {
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [claiming, setClaiming] = useState(null); // item being claimed
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const { session } = useSession();
  const navigate = useNavigate();

  const set = (key) => (e) =>
    setFilters({ ...filters, [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  useEffect(() => {
    api.get("/items/categories").then((r) => setCategories(r.data)).catch(() => {});
  }, []);

  // silent = background refresh: no loading state, keep the current list if it fails
  const fetchItems = (silent = false) => {
    const { showClaimed, ...rest } = filters;
    const params = Object.fromEntries(Object.entries(rest).filter(([, v]) => v));
    if (showClaimed) params.status = "all";
    if (!silent) setLoading(true);
    return api.get("/items", { params })
      .then((r) => { setItems(r.data); setError(""); })
      .catch(() => { if (!silent) setError("Could not load items. Please try again later."); })
      .finally(() => { if (!silent) setLoading(false); });
  };

  useEffect(() => {
    const t = setTimeout(() => fetchItems(), 300); // debounce typing
    return () => clearTimeout(t);
  }, [filters]);

  // New uploads from the Admin Office appear within 30 seconds, no reload needed
  usePolling(() => fetchItems(true), 30000);

  // Students must be logged in to claim; come back here afterwards
  const startClaim = (item) => {
    if (session?.isMember) setClaiming(item);
    else navigate("/login?next=/");
  };

  const hasFilters =JSON.stringify(filters) !== JSON.stringify(EMPTY_FILTERS);

  return (
    <div className={session?.role === "admin" ? "admin-page" : session?.role === "faculty" ? "student-page faculty-page" : "student-page"}>
    <div className="container">
      <PageHeader
        icon={Search}
        title={session?.role === "admin" ? "Public item list" : "Found items"}
        subtitle={session?.role === "admin"
          ? "Exactly what students and faculty see when they browse"
          : "Everything handed in to the Admin Office that's waiting for its owner"}
      />
      <div className="search-panel">
      <input
        className="search"
        placeholder="Search lost items (e.g. wallet, library)..."
        value={filters.q}
        onChange={set("q")}
      />

      <div className="filters">
        <select value={filters.category} onChange={set("category")} aria-label="Category">
          <option value="">All categories</option>
          {categories.map((c) => <option key={c}>{c}</option>)}
        </select>
        <input placeholder="Location" value={filters.location} onChange={set("location")} />
        <label>From <input type="date" value={filters.from} onChange={set("from")} /></label>
        <label>To <input type="date" value={filters.to} onChange={set("to")} /></label>
        <label className="check">
          <input type="checkbox" checked={filters.showClaimed} onChange={set("showClaimed")} /> Show reserved and returned items
        </label>
        {hasFilters && (
          <button type="button" className="link" onClick={() => setFilters(EMPTY_FILTERS)}>Clear</button>
        )}
      </div>

      <p className="hint">
        {session?.role === "admin" ? (
          <>This is the public list students see. Add, edit and hand over items from the <b>Admin</b> page.</>
        ) : session?.isMember ? (
          <>See your item? Click <b>This is mine</b> and describe something only the owner would know.
            Follow your request on your <b>Dashboard</b>.</>
        ) : (
          <>See your item? Log in as a student or faculty member, click <b>This is mine</b> and
            describe something only the owner would know. Follow your request on your <b>Dashboard</b>.</>
        )}
      </p>
      </div>

      {error && <p className="error panel-msg">{error}</p>}

      {loading && items.length === 0 && <Skeleton count={6} />}
      <div className="grid">
        {items.map((it) => (
          <ItemCard
            key={it._id}
            item={it}
            action={it.status === "available" && session?.role !== "admin" && (
              <button className="accent full" onClick={() => startClaim(it)}>This is mine</button>
            )}
          />
        ))}
        {!loading && !error && items.length === 0 && (
          <div className="empty-state" style={{ gridColumn: "1 / -1" }}>
            <span className="empty-icon"><Search size={28} /></span>
            <h3>No items match your search</h3>
            <p>Try a different word, or clear the filters.</p>
          </div>
        )}
      </div>

      {claiming && <ClaimForm item={claiming} onClose={() => setClaiming(null)} />}
    </div>
    </div>
  );
}
