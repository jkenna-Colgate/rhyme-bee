import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { startSessionRecords } from "./sessionRecords.ts";
import { indexLoadSettled } from "./useRhymeIndex.ts";
import "./styles.css";

// No StrictMode: the mount effects drive the index fetch and speech, which must each fire once.
const root = document.getElementById("root");
if (root === null) throw new Error("Missing #root element.");
createRoot(root).render(<App />);

// Never waited on, so sending Session Records cannot delay play (ADR-0019).
startSessionRecords(indexLoadSettled);
