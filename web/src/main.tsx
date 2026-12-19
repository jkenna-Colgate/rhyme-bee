import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { startSessionRecords } from "./sessionRecords.ts";
import { indexLoadSettled } from "./useRhymeIndex.ts";
import "./styles.css";

// No StrictMode: the mount effects drive the index fetch and speech, which must each fire once.
const root = document.getElementById("root");
if (root === null) throw new Error("Missing #root element.");
createRoot(root).render(<App />);

// Session Records (ADR-0019): started after the first render and never waited
// on, so sending cannot delay play. Only a production build sends.
startSessionRecords(indexLoadSettled);
