import React from "react";
import ReactDOM from "react-dom/client";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/react";

import App from "./App";

import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import "./index.css";
import "./workspace.css";

// Only report known screens. Hash suffixes can contain private IDs or tokens.
const screens = new Set([
  "login", "register", "forgot", "reset", "verify", "privacy", "help",
  "dashboard", "assessments", "new", "progress", "result", "settings",
]);

function screenPath() {
  const page = location.hash.slice(1).split("/")[0];
  return screens.has(page) ? "/" + page : "/";
}

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

function SiteMetrics() {
  const path = React.useSyncExternalStore(subscribe, screenPath);
  return (
    <>
      <Analytics route={path} path={path} />
      <SpeedInsights
        route={path}
        beforeSend={(event) => ({ ...event, url: location.origin + path })}
      />
    </>
  );
}

ReactDOM.createRoot(
  document.getElementById(
    "root"
  )!
).render(
  <React.StrictMode>
    <App />
    {import.meta.env.PROD && <SiteMetrics />}
  </React.StrictMode>
);
