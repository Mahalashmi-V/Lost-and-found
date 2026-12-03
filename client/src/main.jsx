import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
// Headings (H1–H3): Playfair Display · Subheadings (H4–H6, labels, buttons): Montserrat · Body: Open Sans
import "@fontsource/playfair-display/600.css";
import "@fontsource/playfair-display/700.css";
import "@fontsource/montserrat/500.css";
import "@fontsource/montserrat/600.css";
import "@fontsource/montserrat/700.css";
import "@fontsource/open-sans/400.css";
import "@fontsource/open-sans/500.css";
import "@fontsource/open-sans/600.css";
import { SessionProvider } from "./session";
import { UIProvider } from "./ui";
import App from "./App.jsx";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <SessionProvider>
      <UIProvider>
        <App />
      </UIProvider>
    </SessionProvider>
  </BrowserRouter>
);
