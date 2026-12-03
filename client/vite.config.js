import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development the website runs on :5173 and forwards API / photo requests to the
// Node server, so the browser sees ONE address — exactly like in production, where
// the Node server delivers the built website itself.
const API_TARGET = process.env.VITE_PROXY_TARGET || "http://localhost:5000";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: API_TARGET },
      "/uploads": { target: API_TARGET },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false, // don't publish source code maps
    chunkSizeWarningLimit: 900,
  },
});
