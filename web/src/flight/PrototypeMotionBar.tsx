// PROTOTYPE, throwaway, never merge: the floating bar that switches flight and motion variant.
// Every switch reloads the page, so the start gate comes back and the next tap flies the new motion.
import { useEffect } from "react";
import { VARIANTS } from "./prototypeMotion.ts";

const FLIGHTS = ["lands", "underlines"] as const;

function go(flight: string, variant: string) {
  const params = new URLSearchParams(window.location.search);
  params.set("flight", flight);
  params.set("variant", variant);
  window.location.search = params.toString();
}

export function PrototypeMotionBar() {
  const params = new URLSearchParams(window.location.search);
  const flight = (FLIGHTS as readonly string[]).includes(params.get("flight") ?? "") ? params.get("flight")! : "lands";
  const variants = VARIANTS[flight as (typeof FLIGHTS)[number]] ?? [];
  const index = Math.max(0, variants.findIndex((v) => v.key === params.get("variant")));
  const current = variants[index];
  const step = (by: number) => go(flight, variants[(index + by + variants.length) % variants.length]!.key);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable]")) return;
      if (e.key === "ArrowLeft") step(-1);
      if (e.key === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const button = { background: "none", border: "none", color: "inherit", font: "inherit", padding: "6px 10px", cursor: "pointer" };
  return (
    <div
      style={{
        position: "fixed", left: "50%", bottom: 12, transform: "translateX(-50%)", zIndex: 99999,
        display: "flex", alignItems: "center", gap: 2, padding: "2px 4px", borderRadius: 999,
        background: "#111", color: "#fff", font: "600 13px system-ui, sans-serif", boxShadow: "0 2px 10px rgba(0,0,0,.35)",
      }}
    >
      <button style={button} onClick={() => go(flight === "lands" ? "underlines" : "lands", "main")}>
        {flight === "lands" ? "🛬 lands" : "✍️ underlines"}
      </button>
      <button style={button} onClick={() => step(-1)} aria-label="Previous variant">◀</button>
      <span style={{ padding: "0 4px", whiteSpace: "nowrap" }}>
        {current ? `${current.key} (${current.name})` : "none"} {index + 1}/{variants.length}
      </span>
      <button style={button} onClick={() => step(1)} aria-label="Next variant">▶</button>
    </div>
  );
}
