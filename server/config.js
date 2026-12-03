// Central settings. Locally everything has sensible defaults; in production you
// normally only set NODE_ENV=production and APP_URL (plus the secrets).

export const isProd = () => process.env.NODE_ENV === "production";

// Public address of the site, e.g. https://lostfound.onrender.com (no trailing slash)
export const appUrl = () => (process.env.APP_URL || "").replace(/\/+$/, "");

// Websites allowed to call the API with cookies.
// CLIENT_ORIGIN (comma-separated) > APP_URL > local Vite dev server.
export const origins = () => {
  if (process.env.CLIENT_ORIGIN) return process.env.CLIENT_ORIGIN.split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);
  if (appUrl()) return [appUrl()];
  return ["http://localhost:5173"];
};

// Passkeys are tied to this domain (no protocol, no port)
export const rpID = () => {
  if (process.env.RP_ID) return process.env.RP_ID;
  try { return new URL(appUrl() || origins()[0]).hostname; } catch { return "localhost"; }
};

// Where photos are kept: "gridfs" (inside MongoDB — survives redeploys) or "local" (server/uploads)
export const storageMode = () => process.env.STORAGE || (isProd() ? "gridfs" : "local");

// Behind a hosting proxy (Render, Railway, Nginx) the real client IP / https come from headers
export const trustProxy = () => process.env.TRUST_PROXY ?? (isProd() ? "1" : "");

// Cookies only over HTTPS in production
export const cookieSecure = () =>
  process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === "true" : isProd();
