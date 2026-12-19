/**
 * The Editor's Pass entry point, loaded only by `web/editor.html` and not a
 * route in the player's app (ADR-0016).
 */

import { createRoot } from "react-dom/client";
import { EditorApp } from "./EditorApp.tsx";
import "./editor.css";

const root = document.getElementById("root");
if (root === null) throw new Error("Missing #root element.");
createRoot(root).render(<EditorApp />);
