/**
 * The overlay's entry (shot.html). No StrictMode here: the engine attaches once to its elements and
 * the shell's events (a second attach in development would load the frame twice).
 */
import "../common/theme.css";
import { createRoot } from "react-dom/client";
import { Overlay } from "./Overlay.tsx";

createRoot(document.getElementById("root")!).render(<Overlay />);
