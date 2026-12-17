// Throwaway: screenshots round4.html in headless Chrome, stepping a fake clock so frames are exact.
// node shots.mjs out.png cols cellWidth "query|WxH|ms,ms,..." ...   (no ms = still)
import { spawn } from "node:child_process"; import { mkdtempSync, rmSync } from "node:fs"; import { tmpdir } from "node:os"; import { join, resolve } from "node:path"; import { pathToFileURL } from "node:url"; import { createRequire } from "node:module"; const sharp = createRequire(resolve("../../../web/package.json"))("sharp");
const [out, cols, cell, ...jobs] = process.argv.slice(2), prof = mkdtempSync(join(tmpdir(), "rbshots-"));
const ch = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${prof}`, "--mute-audio", "--hide-scrollbars", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const base = await new Promise(r => { let s = ""; ch.stderr.on("data", d => { s += d; const m = s.match(/ws:\/\/([^/]+)/); if (m) r(m[1]); }); });
const tab = (await (await fetch(`http://${base}/json`)).json()).find(t => t.type === "page"), ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let n = 0; const wait = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) wait.get(m.id)(m.result ?? m); else if (m.method === "Runtime.exceptionThrown") console.log("PAGE ERROR", m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); };
const cdp = (method, params = {}) => new Promise(r => { wait.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async x => { const r = await cdp("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) console.log("EVAL", r.exceptionDetails.exception?.description); return r.result?.value; };
await cdp("Page.enable"); await cdp("Runtime.enable");
await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `{let t=0,q=[],n=0;performance.now=()=>t;window.requestAnimationFrame=f=>{q.push(f);return ++n};window.__step=async ms=>{const end=t+ms;while(t<end){t=Math.min(end,t+16);const r=q;q=[];for(const f of r)f(t);await new Promise(r=>setTimeout(r,0));}}}` });
const shots = [];
for (const j of jobs) {
  const [query, dim, ms, js] = j.split("|"), [w, h] = dim.split("x").map(Number);
  await cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h + 88, deviceScaleFactor: +(process.env.DSF ?? 1), mobile: false });
  await cdp("Page.navigate", { url: pathToFileURL(resolve("round4.html")) + "?" + query }); await new Promise(r => setTimeout(r, 900)); await ev("document.fonts.ready.then(()=>1)");
  const snap = async () => shots.push({ w, h, b: Buffer.from((await cdp("Page.captureScreenshot", { clip: { x: 0, y: 0, width: w, height: h, scale: 1 } })).data, "base64") });
  if (!ms) { await new Promise(r => setTimeout(r, 400)); await snap(); continue; }
  await ev("void start()"); let at = 0;
  for (const t of ms.split(",").map(Number)) { await ev(`__step(${t - at})`); at = t; if (t > 250) await new Promise(r => setTimeout(r, 350)); await snap(); }
  if (js) { console.log(await ev(js)); await new Promise(r => setTimeout(r, 400)); await snap(); }
}
const C = +cols, cw = +cell, hs = shots.map(s => Math.round(s.h * cw / s.w)), rows = []; for (let i = 0; i < shots.length; i += C) rows.push(Math.max(...hs.slice(i, i + C)));
const comp = await Promise.all(shots.map(async (s, i) => ({ input: await sharp(s.b).resize(cw).png().toBuffer(), left: (i % C) * (cw + 8), top: rows.slice(0, Math.floor(i / C)).reduce((a, b) => a + b + 8, 0) })));
await sharp({ create: { width: C * (cw + 8), height: rows.reduce((a, b) => a + b + 8, 0), channels: 3, background: "#f0f" } }).composite(comp).png().toFile(out);
ws.close(); ch.kill(); await new Promise(r => setTimeout(r, 500)); try { rmSync(prof, { recursive: true, force: true }); } catch {}
console.log("ok", shots.length);
