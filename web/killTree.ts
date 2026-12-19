
import { spawn, type ChildProcess } from "node:child_process";

/**
 * End an abandoned child. Under `shell: true` (needed to find a `.cmd` shim on
 * Windows) the child is the shell, and killing it alone would orphan the real
 * process, so `taskkill /t` takes the tree. Elsewhere the shell execs in place.
 */
export function killTree(child: ChildProcess): void {
  if (child.pid === undefined) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(child.pid), "/f", "/t"]).on("error", () => {});
  } else {
    child.kill();
  }
}
