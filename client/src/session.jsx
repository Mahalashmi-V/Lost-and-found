import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import api, { setHadSession } from "./api";
import { Logo } from "./components/Kit";

// Session state comes from the server (GET /auth/me) — the login cookie is httpOnly,
// so the page itself never sees or stores the token.
function toSession(me) {
  if (!me) return null;
  if (me.role === "admin") return { role: "admin", name: me.username, username: me.username, isMember: false, mfaEnabled: me.mfaEnabled, expiresAt: me.session?.expiresAt };
  const p = me.student || me.faculty;
  const memberId = p.registerNo || p.facultyId;
  return { role: me.role, name: p.name, memberId, registerNo: memberId, isMember: true, expiresAt: me.session?.expiresAt };
}

const SessionContext = createContext(null);

export function SessionProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [ready, setReady] = useState(false);
  const [expiredRole, setExpiredRole] = useState(null);

  // Ask the server who's signed in
  const refresh = useCallback(async () => {
    try {
      const { data } = await api.get("/auth/me");
      const s = toSession(data);
      setSession(s);
      setProfile(data.student || data.faculty || null);
      setHadSession(!!s);
      return s;
    } catch {
      setSession(null);
      setProfile(null);
      setHadSession(false);
      return null;
    }
  }, []);

  useEffect(() => { refresh().finally(() => setReady(true)); }, [refresh]);

  // Call after a successful login / registration (the server has set the cookie)
  const login = useCallback(async () => {
    setExpiredRole(null);
    return refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    setHadSession(false);
    await api.post("/auth/logout").catch(() => {});
    setSession(null);
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(() => { refresh(); }, [refresh]);

  // api.js fires this when the server says the session has ended
  const current = useRef(session);
  useEffect(() => { current.current = session; }, [session]);
  useEffect(() => {
    const onExpired = () => {
      if (current.current) setExpiredRole(current.current.role);
      setSession(null);
      setProfile(null);
    };
    window.addEventListener("auth-expired", onExpired);
    return () => window.removeEventListener("auth-expired", onExpired);
  }, []);

  if (!ready)
    return (
      <div className="boot" aria-busy="true" aria-label="Loading">
        <Logo size={44} />
      </div>
    );

  return (
    <SessionContext.Provider value={{ session, profile, refreshProfile, refresh, login, logout, expiredRole, clearExpired: () => setExpiredRole(null) }}>
      {children}
    </SessionContext.Provider>
  );
}

export const useSession = () => useContext(SessionContext);
