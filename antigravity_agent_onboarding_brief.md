# Project Brief: CourseLink Dropbox `.py` & `.png` Multi-Viewer + Runner

## 1. Objective & Context
We are developing and maintaining a Tampermonkey/Violentmonkey userscript (`courselink_dropbox_viewer.user.js`) for **CourseLink / Brightspace** (`https://courselink.uoguelph.ca/d2l/*`) to streamline grading undergraduate physics Python assignments in the Dropbox evaluation view.

### Core Goals
1. **Zero-Download File Inspection:** Automatically detect `.py` and `.png` attachments inside D2L's nested Shadow DOM (`d2l-list-item-content[file-id]` and `d2l-menu-item[data-href]`) and render them in a floating, syntax-highlighted overlay aligned to the left of D2L's split-pane divider slider.
2. **Smooth Student Navigation:** Detect when the grader clicks "Next Student" / "Previous Student", clear stale tabs, and auto-load the next student's `.py` and `.png` files without requiring a page reload.
3. **Side-by-Side Split View:** Allow toggling between single-tab view and a 2-pane split view (`.py` code on the left, student-submitted `.png` plot on the right).
4. **In-Browser / Local Python Execution (`▶️ Run .py`):** Execute student `.py` scripts safely (including multi-file imports, `numpy`, and `matplotlib` figures rendered inline as base64 PNGs) without freezing the browser tab or getting blocked by CourseLink's Content Security Policy (CSP).
5. **Heuristic AI Triage (`🤖 AI Est`):** Provide a quick visual indicator and gold line-highlighting for common LLM stylistic/structural fingerprints (type hints, step comments, smart quotes, `if __name__ == "__main__":`, unprompted Matplotlib polish).

---

## 2. Technical Constraints & Solved Edge Cases
* **Brightspace Shadow DOM & Iframes:** CourseLink wraps file lists, menu items, and split-pane dividers inside deeply nested Web Components and `<iframe>` elements. All DOM queries must use `queryShadowAll()`.
* **CourseLink CSP & Proxy Traps:**
  * Main-thread `fetch()` and `importScripts()` to external CDNs (`cdn.jsdelivr.net`) are blocked by CourseLink's CSP.
  * Routing Pyodide inside a `Blob` Web Worker and tunneling all network fetches through main-thread `GM_xmlhttpRequest` bypasses `connect-src` and `worker-src` CSP restrictions while isolating infinite loops (`15s` timeout + `worker.terminate()`).
  * Local relay requests (`http://127.0.0.1:8765/run`) must set `anonymous: true` so Violentmonkey does not attach `courselink.uoguelph.ca` session cookies (which otherwise triggers proxy/server `HTTP 400` errors).
* **Firefox Xray Compartment Isolation:** `ArrayBuffer` responses from `GM_xmlhttpRequest` must be cloned via `new Uint8Array(res.response).buffer` and posted without a transfer list to prevent `DataCloneError` in Firefox.

---

## 3. Current Status & Next Tasks for the Agent
* **Current Version (`v9.9`):** Maintained in `courselink_dropbox_viewer.user.js` (with `courselink_dropbox_viewer_v9_8.js` kept as the v9.8 handoff backup).
* **Completed in `v9.9`:**
  1. **Hardened & Pre-warmed `▶️ Run .py` Pipeline:** Background Pyodide + `numpy`/`matplotlib` pre-warming on first `.py` load, split boot/package timeout (90s) vs. execution timeout (15s via `exec-start` signal), fast local relay health probe (350ms) + 15s `/run` timeout, cross-student `pyodide.FS` & `sys.modules` cleanup, `__file__` & `SystemExit` handling, worker `onerror` handling, and Blob URL cleanup.
  2. **Draggable Vertical Console Splitter:** Added `#vm-py-drawer-splitter` above `#vm-py-runner-drawer` with persisted height via `GM_setValue`.
  3. **Starter Template AI Diffing:** Added `📄 Starter` panel (paste or `.py` file upload, persisted via `GM_getValue`/`GM_setValue`) to exclude starter template lines and docstrings from `analyzePythonForAI()`, plus gold line-highlighting for flagged docstrings.
  4. **UI & Navigation Reliability:** Balanced multi-line `hljs` `<span>` tags per table row, CSP-safe delegated image/plot zoom, active-tab-aware Split Mode, race-free student navigation with generation tokens, and single-pass `queryShadowMulti()` DOM polling.
* **Next Verification Step:**
  * Install `courselink_dropbox_viewer.user.js` in Tampermonkey/Violentmonkey and live-test on a CourseLink Dropbox evaluation page (cold-start Pyodide run, Next Student transition, console splitter drag, and starter template diffing).