/** A pinned picture's entry (pin.html): a transparent window, the picture in a box with room for its shadow. */
import "../common/theme.css";
import { createRoot } from "react-dom/client";
import { Pin } from "./Pin.tsx";

document.documentElement.style.background = "transparent";
document.body.style.background = "transparent";

createRoot(document.getElementById("root")!).render(<Pin />);
