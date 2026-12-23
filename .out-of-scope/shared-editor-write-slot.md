# A shared write slot for the Editor's Pass

The Editor's Pass does not hold its word writes (Tier verdicts, demotions and
Declines) in one shared state that refuses a second write while one is running.

## Why this is out of scope

The overlap is real: the Candidate Queue disables only the row being written, so
a Decline or a demotion can start on one word while another is still going out.
It does little harm.

- **No write is lost.** Each route checks and appends to its file in one
  synchronous step on the dev server, so two requests cannot interleave.
- **What can go wrong is on screen.** A button can come back early, a banner can
  name the other word, or a second click can get "already demoted" straight after
  a success. The files stay right.
- **The window is small.** The demotion route answers a read in about 10 ms. A
  write may wait longer behind the queue's re-read, which takes about a second.
- **The fix costs more than the fault.** One slot would lock the whole queue
  during each write, which slows an editor declining several words in a row.

It was tried once and reverted. Held inside the day view, the state was lost when
the editor switched tabs, and two demotions could run at once.

If the overlap ever does harm, start smaller: have the demotion hook refuse a
second demotion while one is running.

## Prior requests

- #354: "Hold the editor's word writes in one shared slot in EditorApp"
