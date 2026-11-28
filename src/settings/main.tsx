/**
 * The settings window's entry (settings.html). Layers, bottom up: ink, the light from above
 * (common/glow.ts, mounted by the app), a faint grid of dots, the interface.
 */
import "../common/theme.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";

document.documentElement.classList.add("bg-ink0");
document.body.classList.add("bg-ink0");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[1]"
      style={{ background: "radial-gradient(circle at 1px 1px, rgba(237, 232, 225, 0.05) 1px, transparent 1.4px) 0 0 / 24px 24px" }}
    />
    <App />
  </StrictMode>,
);
