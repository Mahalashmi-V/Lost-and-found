import axios from "axios";

// Same address as the website by default (production: the Node server serves both;
// development: Vite forwards /api and /uploads). Set VITE_API_URL only if the API
// lives on a different address.
export const API = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");

// The login lives in an httpOnly cookie set by the server: page scripts can't read it,
// so a malicious script can't steal it. withCredentials sends the cookie with each request.
const api = axios.create({ baseURL: `${API}/api`, withCredentials: true });

let hadSession = false;
export const setHadSession = (v) => { hadSession = v; };

// Dangerous admin actions answer 403 REAUTH_REQUIRED. The app registers a handler that
// asks the admin to confirm (password + authenticator code); the request is then retried once.
let reauthHandler = null;
export const setReauthHandler = (fn) => { reauthHandler = fn; };

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const cfg = err.config || {};
    const isAuthCall = cfg.url?.startsWith("/auth/");

    if (err.response?.status === 403 && err.response.data?.code === "REAUTH_REQUIRED" && reauthHandler && !cfg._retried) {
      const ok = await reauthHandler();
      if (ok) return api({ ...cfg, _retried: true });
      err.response.data.message = "Cancelled";
      err.cancelledByUser = true;
    }

    // Session ended (timed out / signed out elsewhere / account deactivated)
    if (err.response?.status === 401 && !isAuthCall && hadSession) {
      hadSession = false;
      window.dispatchEvent(new Event("auth-expired"));
    }
    return Promise.reject(err);
  }
);

// Server error message, or a fallback (silent when the user cancelled a re-confirmation).
// When the server can't be reached at all, say so instead of a vague "failed".
export const errMsg = (err, fallback = "Something went wrong") => {
  if (err.cancelledByUser) return "Cancelled — nothing was changed";
  const msg = err.response?.data?.message;
  if (msg) return msg;
  const status = err.response?.status;
  if (!err.response || [502, 503, 504].includes(status) || (status === 500 && typeof err.response.data !== "object"))
    return "Can't reach the server right now. Please try again in a moment.";
  return fallback;
};

export default api;
