// ==UserScript==
// @name         CourseLink Quiz Grading PDF Viewer Only
// @namespace    https://github.com/Nyrb1001/courselink-dropbox-viewer
// @version      1.6
// @description  Renders attached quiz PDFs in a movable, resizable floating window with Snap Left/Right and multi-PDF support
// @downloadURL  https://raw.githubusercontent.com/Nyrb1001/courselink-dropbox-viewer/main/pdf_viewer.user.js
// @updateURL    https://raw.githubusercontent.com/Nyrb1001/courselink-dropbox-viewer/main/pdf_viewer.user.js
// @match        https://courselink.uoguelph.ca/d2l/lms/quizzing/*
// @match        https://courselink.uoguelph.ca/d2l/le/*
// @match        https://courselink.uoguelph.ca/d2l/*
// @require      https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js
// @require      https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      courselink.uoguelph.ca
// @connect      *.uoguelph.ca
// @connect      *.brightspace.com
// @connect      cdnjs.cloudflare.com
// @connect      *
// @run-at       document-idle
// ==/UserScript==

(function() {
    'use strict';

    let lastAttemptSignature = '';
    let lastRubricScrollKey = '';
    let lastRubricNode = null;
    let hasExpandedCurrentRubric = false;
    let rubricScrollTimers = [];
    let currentScale = 1.35;
    let currentStudentName = '';
    let currentPdfList = [];
    let activePdfIdx = 0; // -1 = Stack All mode
    let pdfBufferCache = new Map();
    let currentRenderToken = 0;

    GM_addStyle(`
        #vm-quiz-overlay {
            position: fixed; top: 52px; left: calc(52vw - 16px); width: 47vw; height: calc(100vh - 68px);
            min-width: 340px; min-height: 260px; background: #0d1117; color: #e6edf3;
            border: 2px solid #38bdf8; border-radius: 8px; z-index: 999998;
            display: flex; flex-direction: column; box-shadow: 0 12px 35px rgba(0,0,0,0.75);
            font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", Menlo, monospace;
            overflow: hidden; box-sizing: border-box;
        }
        .vm-resize-handle { position: absolute; z-index: 1000000; user-select: none; }
        .vm-resize-w { top: 0; bottom: 0; left: 0; width: 7px; cursor: ew-resize; }
        .vm-resize-e { top: 0; bottom: 0; right: 0; width: 7px; cursor: ew-resize; }
        .vm-resize-n { top: 0; left: 0; right: 0; height: 6px; cursor: ns-resize; }
        .vm-resize-s { bottom: 0; left: 0; right: 0; height: 7px; cursor: ns-resize; }
        .vm-resize-nw { top: 0; left: 0; width: 12px; height: 12px; cursor: nwse-resize; z-index: 1000001; }
        .vm-resize-ne { top: 0; right: 0; width: 12px; height: 12px; cursor: nesw-resize; z-index: 1000001; }
        .vm-resize-sw { bottom: 0; left: 0; width: 12px; height: 12px; cursor: nesw-resize; z-index: 1000001; }
        .vm-resize-se { bottom: 0; right: 0; width: 12px; height: 12px; cursor: nwse-resize; z-index: 1000001; }
        .vm-resize-w:hover, .vm-resize-e:hover, .vm-resize-n:hover, .vm-resize-s:hover { background: rgba(56, 189, 248, 0.35); }

        #vm-quiz-header {
            background: #161b22; padding: 8px 12px; border-bottom: 1px solid #30363d;
            display: flex; justify-content: space-between; align-items: center;
            font-size: 13px; font-weight: bold; color: #58a6ff; gap: 8px; cursor: move; user-select: none;
            flex-shrink: 0; flex-wrap: wrap;
        }
        #vm-quiz-title-group {
            display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0;
        }
        #vm-quiz-student-name {
            display: none; background: #1f2937; color: #f0f6fc; border: 1px solid #38bdf8;
            border-radius: 12px; padding: 2px 10px; font-size: 12px; font-weight: 600;
            max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
        }
        .vm-q-btn {
            background: #21262d; color: #c9d1d9; border: 1px solid #30363d; border-radius: 4px;
            padding: 4px 9px; cursor: pointer; font-size: 12px; font-weight: 600;
        }
        .vm-q-btn:hover { background: #30363d; }
        .vm-q-btn.active { background: #1f6feb; color: #fff; border-color: #38bdf8; }

        #vm-quiz-pdf-tabs {
            background: #090d11; border-bottom: 1px solid #30363d; padding: 5px 10px 0 10px;
            display: none; gap: 6px; overflow-x: auto; flex-shrink: 0;
        }
        .vm-pdf-tab {
            padding: 4px 10px; background: #161b22; color: #8b949e; border: 1px solid #30363d;
            border-bottom: none; border-radius: 5px 5px 0 0; cursor: pointer; font-size: 11.5px; white-space: nowrap;
        }
        .vm-pdf-tab.active { background: #0d1117; color: #38bdf8; font-weight: bold; border-top: 2px solid #38bdf8; }

        #vm-quiz-pdf-scroll {
            flex: 1; overflow: auto; background: #090d11; padding: 16px;
            display: flex; flex-direction: column; align-items: center; gap: 16px; min-height: 100px;
        }
        .vm-pdf-doc-banner {
            width: 100%; background: #161b22; color: #58a6ff; padding: 6px 12px;
            border-radius: 4px; border-left: 3px solid #38bdf8; font-size: 12px; font-weight: bold; box-sizing: border-box;
        }
        .vm-pdf-page-canvas {
            background: #ffffff; border-radius: 4px; box-shadow: 0 4px 18px rgba(0,0,0,0.65); max-width: 100%; height: auto;
        }
    `);

    function injectMainWorldBridge(doc = document) {
        try {
            if (!doc || doc.documentElement.dataset.vmBridgeInjected) return;
            doc.documentElement.dataset.vmBridgeInjected = 'true';
            const script = doc.createElement('script');
            script.textContent = `
                window.addEventListener('vm-sync-lit-props', function() {
                    function walk(root) {
                        if (!root) return;
                        const els = root.querySelectorAll('*');
                        for (let i = 0; i < els.length; i++) {
                            const el = els[i];
                            const tag = el.tagName;
                            if (tag === 'D2L-QUESTIONS-WRITTEN-RESPONSE-PRESENTATIONAL' ||
                                tag === 'D2L-QUESTIONS-WRITTEN-RESPONSE' ||
                                tag === 'D2L-QUESTIONS-ATTACHMENT-LIST') {
                                const atts = el.responseAttachments || el._responseAttachments || el.attachments || el._attachments;
                                if (Array.isArray(atts) && atts.length > 0) {
                                    try { el.setAttribute('data-vm-attachments', JSON.stringify(atts)); } catch (e) {}
                                }
                            }
                            if (tag === 'D2L-RUBRIC' || tag === 'D2L-CONSISTENT-EVALUATION') {
                                const evalKey = el.assessmentHref || el.href || el._href || '';
                                if (evalKey && typeof evalKey === 'string') {
                                    try { el.setAttribute('data-vm-eval-key', evalKey); } catch (e) {}
                                }
                            }
                            if (el.shadowRoot) walk(el.shadowRoot);
                        }
                    }
                    walk(document);
                });
            `;
            (doc.head || doc.documentElement).appendChild(script);
            script.remove();
        } catch (e) {}
    }

    function syncLitPropertiesAcrossFrames() {
        injectMainWorldBridge(document);
        window.dispatchEvent(new CustomEvent('vm-sync-lit-props'));
        document.querySelectorAll('iframe').forEach(f => {
            try {
                if (f.contentDocument && f.contentWindow) {
                    injectMainWorldBridge(f.contentDocument);
                    f.contentWindow.dispatchEvent(new CustomEvent('vm-sync-lit-props'));
                }
            } catch (e) {}
        });
    }

    function queryShadowAll(selector, root = document) {
        let results = [];
        try {
            if (root.shadowRoot) {
                results.push(...queryShadowAll(selector, root.shadowRoot));
            }
            results.push(...root.querySelectorAll(selector));
            const allElements = root.querySelectorAll('*');
            for (const el of allElements) {
                if (el.shadowRoot) results.push(...queryShadowAll(selector, el.shadowRoot));
                if (el.tagName === 'IFRAME') {
                    try {
                        if (el.contentDocument) results.push(...queryShadowAll(selector, el.contentDocument));
                    } catch (e) {}
                }
            }
        } catch (e) {}
        return results;
    }

    function bindDragListeners(onMove) {
        const onUp = () => {
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
            window.removeEventListener('blur', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
        window.addEventListener('blur', onUp);
    }

    function makeOverlayResizableAndDraggable(overlay, headerEl) {
        ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'].forEach(dir => {
            const handle = document.createElement('div');
            handle.className = `vm-resize-handle vm-resize-${dir}`;
            overlay.appendChild(handle);

            handle.addEventListener('mousedown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const startX = e.clientX;
                const startY = e.clientY;
                const rect = overlay.getBoundingClientRect();

                bindDragListeners((me) => {
                    const dx = me.clientX - startX;
                    const dy = me.clientY - startY;
                    if (dir.includes('e')) overlay.style.width = Math.max(340, rect.width + dx) + 'px';
                    if (dir.includes('s')) overlay.style.height = Math.max(260, rect.height + dy) + 'px';
                    if (dir.includes('w')) {
                        const newWidth = Math.max(340, rect.width - dx);
                        if (newWidth > 340) {
                            overlay.style.left = (rect.left + dx) + 'px';
                            overlay.style.width = newWidth + 'px';
                        }
                    }
                    if (dir.includes('n')) {
                        const newHeight = Math.max(260, rect.height - dy);
                        if (newHeight > 260) {
                            overlay.style.top = (rect.top + dy) + 'px';
                            overlay.style.height = newHeight + 'px';
                        }
                    }
                });
            });
        });

        headerEl.addEventListener('mousedown', (e) => {
            if (e.target.closest('button, input, label')) return;
            e.preventDefault();
            const startX = e.clientX;
            const startY = e.clientY;
            const rect = overlay.getBoundingClientRect();

            bindDragListeners((me) => {
                overlay.style.left = Math.max(0, Math.min(window.innerWidth - 100, rect.left + (me.clientX - startX))) + 'px';
                overlay.style.top = Math.max(0, Math.min(window.innerHeight - 60, rect.top + (me.clientY - startY))) + 'px';
            });
        });
    }

    function escapeHtml(str) {
        return (str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function extractAttachmentListFromElement(el) {
        if (!el) return [];
        const raw = el.wrappedJSObject || el;
        let arr = raw.responseAttachments || raw._responseAttachments || raw.attachments || raw._attachments;
        if (!Array.isArray(arr) && el.getAttribute) {
            const attrJson = el.getAttribute('data-vm-attachments');
            if (attrJson) {
                try { arr = JSON.parse(attrJson); } catch (e) {}
            }
        }
        return Array.isArray(arr) ? arr : [];
    }

    function findDirectUrlForAttachment(linkEl, scopeRoot = document) {
        let curr = linkEl;
        for (let i = 0; i < 10 && curr; i++) {
            if (curr.getAttribute) {
                for (const attr of ['href', 'data-href', 'download-url', 'src', 'data-url', 'file-url', 'onclick']) {
                    const val = curr.getAttribute(attr);
                    if (val) {
                        const m = val.match(/(\/d2l\/[^'"\s)]+|https?:\/\/[^'"\s)]+)/i);
                        if (m) return m[1];
                        if (!val.startsWith('javascript:') && val !== '#') return val;
                    }
                }
            }
            const atts = extractAttachmentListFromElement(curr);
            if (atts.length > 0) {
                const targetName = (linkEl ? (linkEl.textContent || '').trim().toLowerCase() : '');
                for (const item of atts) {
                    const itemStr = JSON.stringify(item);
                    const urlMatch = itemStr.match(/(\/d2l\/[^"'\s\\]+|https?:\/\/[^"'\s\\]+)/i);
                    if (urlMatch) {
                        if (!targetName || itemStr.toLowerCase().includes(targetName)) return urlMatch[1];
                    }
                }
                const firstMatch = JSON.stringify(atts[0]).match(/(\/d2l\/[^"'\s\\]+|https?:\/\/[^"'\s\\]+)/i);
                if (firstMatch) return firstMatch[1];
            }
            curr = curr.parentNode || curr.host;
        }

        const holders = queryShadowAll('[data-vm-attachments], d2l-questions-written-response-presentational, d2l-questions-attachment-list', scopeRoot);
        for (const h of holders) {
            const atts = extractAttachmentListFromElement(h);
            if (atts.length > 0) {
                const m = JSON.stringify(atts).match(/(\/d2l\/[^"'\s\\]+|https?:\/\/[^"'\s\\]+)/i);
                if (m) return m[1];
            }
        }
        return null;
    }

    function collectAllPdfsOnPage() {
        syncLitPropertiesAcrossFrames();
        const found = [];
        const seen = new Set();

        const holders = queryShadowAll('[data-vm-attachments], d2l-questions-written-response-presentational, d2l-questions-attachment-list');
        holders.forEach(h => {
            const atts = extractAttachmentListFromElement(h);
            atts.forEach(att => {
                const name = (att.name || att.title || att.fileName || 'Attachment.pdf').trim();
                const url = att.href || att.url || att.downloadUrl || (JSON.stringify(att).match(/(\/d2l\/[^"'\s\\]+|https?:\/\/[^"'\s\\]+)/i) || [])[1];
                if (url && name.toLowerCase().endsWith('.pdf')) {
                    const key = `${name}|${url}`;
                    if (!seen.has(key)) {
                        seen.add(key);
                        found.push({ name, url });
                    }
                }
            });
        });

        const links = queryShadowAll('a.d2l-link[aria-label^="Click to download attachment"], a[aria-label*="download attachment"], a.d2l-link');
        links.forEach(a => {
            const txt = (a.textContent || '').trim();
            const label = (a.getAttribute('aria-label') || '').trim();
            if (!txt.toLowerCase().endsWith('.pdf') && !label.toLowerCase().endsWith('.pdf')) return;
            const name = txt || label.replace(/^Click to download attachment\s*/i, '') || 'Attachment.pdf';
            const url = findDirectUrlForAttachment(a);
            const key = `${name}|${url || 'nourl'}`;
            if (!seen.has(key) && (!url || !found.some(f => f.url === url))) {
                seen.add(key);
                found.push({ name, url });
            }
        });

        return found;
    }

    function updatePdfTabsBar() {
        const tabsEl = document.getElementById('vm-quiz-pdf-tabs');
        const titleEl = document.getElementById('vm-quiz-title');
        if (!tabsEl) return;

        if (currentPdfList.length > 0 && titleEl) {
            const activeDoc = currentPdfList[Math.max(0, activePdfIdx)];
            titleEl.textContent = currentPdfList.length > 1
                ? `📄 ${activePdfIdx === -1 ? `All ${currentPdfList.length} PDFs` : activeDoc.name} (${currentPdfList.length} files)`
                : `📄 ${currentPdfList[0].name}`;
        }

        if (currentPdfList.length <= 1) {
            tabsEl.style.display = 'none';
            tabsEl.innerHTML = '';
            return;
        }

        tabsEl.style.display = 'flex';
        let html = `<div class="vm-pdf-tab ${activePdfIdx === -1 ? 'active' : ''}" data-pdfidx="-1">📚 Stack All (${currentPdfList.length})</div>`;
        currentPdfList.forEach((p, idx) => {
            html += `<div class="vm-pdf-tab ${activePdfIdx === idx ? 'active' : ''}" data-pdfidx="${idx}">📄 ${escapeHtml(p.name)}</div>`;
        });
        tabsEl.innerHTML = html;

        tabsEl.querySelectorAll('.vm-pdf-tab').forEach(tab => {
            tab.onclick = () => {
                activePdfIdx = parseInt(tab.getAttribute('data-pdfidx'), 10);
                updatePdfTabsBar();
                renderActivePdfSelection();
            };
        });
    }

    const STUDENT_NAME_SELECTORS = [
        '.d2l-consistent-evaluation-lcb-user-name',
        'd2l-consistent-evaluation-lcb-user-context .d2l-body-standard',
        'd2l-consistent-evaluation-lcb-user-context .d2l-heading-3',
        'd2l-consistent-evaluation-lcb-user-context',
        'd2l-consistent-evaluation-learner-context-bar [class*="user-name"]',
        'd2l-consistent-evaluation-learner-context-bar [class*="learner-name"]',
        '[class*="consistent-evaluation"][class*="user-name"]',
        '[class*="consistent-evaluation"][class*="learner-name"]',
        'd2l-consistent-evaluation-nav-bar [slot="middle"]',
        'h1.d2l-page-title'
    ].join(', ');

    function cleanStudentName(raw) {
        let name = String(raw || '').replace(/\s+/g, ' ').trim();
        if (!name) return '';
        name = name.replace(/^(?:Evaluate\s+(?:Submission|Attempt)\s*[-–—:]\s*|Submission\s+for\s+|Attempt\s+\d+\s*[-–—:]\s*|User\s*:\s*|Student\s*:\s*|Learner\s*:\s*)/i, '').trim();
        if (name.length < 2 || name.length > 80) return '';
        if (/^(?:next|previous|back|close|evaluate|submissions?|assignments?|dropbox|courselink|loading|quizzes?|attempts?|rubrics?)\b/i.test(name)) return '';
        return name;
    }

    function detectStudentName() {
        const nodes = queryShadowAll(STUDENT_NAME_SELECTORS);
        for (const el of nodes) {
            if (!el) continue;
            const raw = el.wrappedJSObject || el;
            const attrName = el.getAttribute && (
                el.getAttribute('user-name') ||
                el.getAttribute('learner-name') ||
                el.getAttribute('student-name') ||
                el.getAttribute('display-name')
            );
            const cleanedAttr = cleanStudentName(attrName || raw.userName || raw.learnerName || raw.displayName);
            if (cleanedAttr) return cleanedAttr;

            const txt = cleanStudentName(el.textContent);
            if (txt) return txt;
        }
        return '';
    }

    function updateStudentNameUI() {
        const badge = document.getElementById('vm-quiz-student-name');
        if (!badge) return;
        if (currentStudentName) {
            badge.textContent = '👤 ' + currentStudentName;
            badge.style.display = 'inline-block';
            badge.title = 'Student: ' + currentStudentName;
        } else {
            badge.style.display = 'none';
            badge.textContent = '';
        }
    }

    function refreshStudentName() {
        const detected = detectStudentName();
        if (detected !== currentStudentName) {
            currentStudentName = detected;
            updateStudentNameUI();
        }
    }

    function ensureOverlayExists(pdfTitle) {
        let overlay = document.getElementById('vm-quiz-overlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'vm-quiz-overlay';

            overlay.innerHTML = `
                <div id="vm-quiz-header" title="Drag header to move window, or drag any side/corner to resize">
                    <div id="vm-quiz-title-group">
                        <span id="vm-quiz-title">📄 Quiz PDF Viewer</span>
                        <span id="vm-quiz-student-name" title="Detected student name"></span>
                    </div>
                    <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
                        <button id="vm-quiz-zoom-out" class="vm-q-btn" title="Zoom Out PDF">➖</button>
                        <button id="vm-quiz-zoom-in" class="vm-q-btn" title="Zoom In PDF">➕</button>
                        <button id="vm-quiz-dock" class="vm-q-btn" title="Snap window Left or Right">⬅️ Snap Left</button>
                        <button id="vm-quiz-close" style="background:#da3633;color:#fff;border:none;border-radius:4px;padding:4px 10px;cursor:pointer;font-weight:bold;">✕</button>
                    </div>
                </div>
                <div id="vm-quiz-pdf-tabs"></div>
                <div id="vm-quiz-pdf-scroll"></div>
            `;
            document.body.appendChild(overlay);

            makeOverlayResizableAndDraggable(
                overlay,
                document.getElementById('vm-quiz-header')
            );

            document.getElementById('vm-quiz-close').onclick = () => overlay.remove();

            let snappedLeft = false;
            document.getElementById('vm-quiz-dock').onclick = (e) => {
                snappedLeft = !snappedLeft;
                overlay.style.top = '52px';
                overlay.style.left = snappedLeft ? '16px' : 'calc(52vw - 16px)';
                e.target.textContent = snappedLeft ? '➡️ Snap Right' : '⬅️ Snap Left';
            };

            document.getElementById('vm-quiz-zoom-in').onclick = () => {
                currentScale = Math.min(3.0, currentScale + 0.25);
                renderActivePdfSelection();
            };

            document.getElementById('vm-quiz-zoom-out').onclick = () => {
                currentScale = Math.max(0.6, currentScale - 0.25);
                renderActivePdfSelection();
            };
        }

        if (pdfTitle && currentPdfList.length <= 1) {
            document.getElementById('vm-quiz-title').textContent = `📄 ${pdfTitle}`;
        }

        updateStudentNameUI();
        return overlay;
    }

    function fetchPdfBuffer(rawUrl) {
        const fullUrl = new URL(rawUrl, window.location.origin).href;
        if (pdfBufferCache.has(fullUrl)) return Promise.resolve(pdfBufferCache.get(fullUrl));

        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url: fullUrl,
                responseType: 'arraybuffer',
                anonymous: false,
                onload: (res) => {
                    if (res.status >= 200 && res.status < 400 && res.response) {
                        pdfBufferCache.set(fullUrl, res.response);
                        resolve(res.response);
                    } else {
                        reject(new Error(`HTTP ${res.status}`));
                    }
                },
                onerror: () => reject(new Error('Network error'))
            });
        });
    }

    async function renderActivePdfSelection() {
        const scrollContainer = document.getElementById('vm-quiz-pdf-scroll');
        if (!scrollContainer || currentPdfList.length === 0) return;

        const token = ++currentRenderToken;
        const docsToRender = activePdfIdx === -1
            ? currentPdfList
            : [currentPdfList[Math.max(0, Math.min(activePdfIdx, currentPdfList.length - 1))]];

        scrollContainer.innerHTML = `<div style="color:#58a6ff;margin-top:30px;font-weight:bold;">⏳ Loading ${docsToRender.length} PDF document(s)...</div>`;

        try {
            const pdfjs = window.pdfjsLib || unsafeWindow.pdfjsLib;
            if (!pdfjs) throw new Error('pdf.js library not available');

            const buffers = [];
            for (const doc of docsToRender) {
                if (!doc.url) throw new Error(`Missing download URL for ${doc.name}`);
                const buf = await fetchPdfBuffer(doc.url);
                if (token !== currentRenderToken) return;
                buffers.push({ name: doc.name, buffer: buf });
            }

            scrollContainer.innerHTML = '';

            for (const item of buffers) {
                if (token !== currentRenderToken) return;
                const pdfDoc = await pdfjs.getDocument({ data: item.buffer.slice(0), disableWorker: true }).promise;

                if (docsToRender.length > 1) {
                    const banner = document.createElement('div');
                    banner.className = 'vm-pdf-doc-banner';
                    banner.textContent = `📄 ${item.name} (${pdfDoc.numPages} page${pdfDoc.numPages > 1 ? 's' : ''})`;
                    scrollContainer.appendChild(banner);
                } else {
                    const info = document.createElement('div');
                    info.style.cssText = 'color:#8b949e;font-size:11.5px;';
                    info.textContent = `📄 ${pdfDoc.numPages} page(s) — Drag header to move, or drag any border to resize`;
                    scrollContainer.appendChild(info);
                }

                for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
                    if (token !== currentRenderToken) return;
                    const page = await pdfDoc.getPage(pageNum);
                    const viewport = page.getViewport({ scale: currentScale });

                    const canvas = document.createElement('canvas');
                    canvas.className = 'vm-pdf-page-canvas';
                    canvas.width = viewport.width;
                    canvas.height = viewport.height;
                    scrollContainer.appendChild(canvas);

                    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
                }
            }
        } catch (err) {
            if (token === currentRenderToken) {
                scrollContainer.innerHTML = `<div style="color:#ff7b72;padding:16px;">❌ Error rendering PDF: ${escapeHtml(err.message)}</div>`;
            }
        }
    }

    function cancelPendingRubricScrolls() {
        rubricScrollTimers.forEach(id => clearTimeout(id));
        rubricScrollTimers = [];
    }

    ['wheel', 'touchstart', 'keydown'].forEach(evt => {
        window.addEventListener(evt, cancelPendingRubricScrolls, { passive: true, capture: true });
    });

    function findRubricScrollTarget() {
        const selectors = [
            'd2l-consistent-evaluation-left-panel-rubric',
            '.d2l-consistent-eval-rubrics',
            'd2l-rubric'
        ];
        for (const sel of selectors) {
            const matches = queryShadowAll(sel);
            for (const el of matches) {
                // If it's the host wrapper (often 0x0), prefer its rendered inner d2l-rubric or collapsible panel
                if (sel === 'd2l-consistent-evaluation-left-panel-rubric') {
                    const inner = queryShadowAll('d2l-rubric, d2l-collapsible-panel, h5.d2l-collapsible-panel-title', el)
                        .find(node => {
                            const r = node.getBoundingClientRect();
                            return r.height > 0 && r.width > 0;
                        });
                    if (inner) return inner;
                }
                const rect = el.getBoundingClientRect();
                if (rect.height > 0 && rect.width > 0) return el;
            }
        }
        return null;
    }

    function getRubricContextKey(rubricEl, pdfs) {
        const parts = [window.location.pathname + window.location.search + window.location.hash];

        const evalNodes = queryShadowAll('[data-vm-eval-key], d2l-rubric[href], d2l-consistent-evaluation[href]');
        for (const node of evalNodes) {
            const key = node.getAttribute('data-vm-eval-key') || node.getAttribute('href') || '';
            if (key) parts.push(key);
        }

        if (pdfs && pdfs.length > 0) {
            parts.push('pdfs:' + pdfs.map(p => p.url || p.name).join(','));
        }

        if (rubricEl) {
            const raw = rubricEl.wrappedJSObject || rubricEl;
            const directHref = raw.assessmentHref || raw.href || '';
            if (directHref && typeof directHref === 'string') parts.push(directHref);
        }

        return parts.join('|');
    }

    function expandRubricPanels(root) {
        if (!root) return false;
        const buttons = queryShadowAll('button.d2l-collapsible-panel-opener', root);
        if (buttons.length === 0) return false;

        let allReady = true;
        for (const btn of buttons) {
            if (btn.disabled) {
                allReady = false;
                continue;
            }
            if (btn.getAttribute('aria-expanded') === 'false') {
                btn.click();
            }
        }
        return allReady;
    }

    function scrollElementToTopOfPane(target) {
        if (!target || !target.isConnected) return;
        try {
            target.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' });
        } catch (e) {
            try { target.scrollIntoView(true); } catch (_) {}
        }
    }

    function tryAutoScrollToRubric(pdfs) {
        const rubricTarget = findRubricScrollTarget();
        if (!rubricTarget) return;

        const key = getRubricContextKey(rubricTarget, pdfs);
        const isNewStudentOrRubric = (key !== lastRubricScrollKey) || (rubricTarget !== lastRubricNode);
        if (!isNewStudentOrRubric) return;

        lastRubricScrollKey = key;
        lastRubricNode = rubricTarget;
        hasExpandedCurrentRubric = false;

        cancelPendingRubricScrolls();
        hasExpandedCurrentRubric = expandRubricPanels(rubricTarget);
        scrollElementToTopOfPane(rubricTarget);

        // Re-align once async Brightspace content above the rubric finishes expanding
        // (automatically cancelled if the user scrolls manually)
        [700, 1600].forEach(delay => {
            const timerId = setTimeout(() => {
                if (document.hidden) return;
                const currentTarget = findRubricScrollTarget() || rubricTarget;
                if (!hasExpandedCurrentRubric) {
                    hasExpandedCurrentRubric = expandRubricPanels(currentTarget);
                }
                scrollElementToTopOfPane(currentTarget);
            }, delay);
            rubricScrollTimers.push(timerId);
        });
    }

    function scanQuizForPdfAttachments() {
        if (document.hidden) return;

        refreshStudentName();
        const pdfs = collectAllPdfsOnPage();
        tryAutoScrollToRubric(pdfs);
        if (pdfs.length === 0) return;

        const sig = pdfs.map(p => `${p.name}|${p.url || 'nourl'}`).join(';;') + '|' + window.location.search;
        if (sig !== lastAttemptSignature) {
            lastAttemptSignature = sig;
            currentPdfList = pdfs;
            activePdfIdx = pdfs.length > 1 ? -1 : 0; // Default to "Stack All" when 2+ PDFs are attached
            ensureOverlayExists(pdfs[0].name);
            updatePdfTabsBar();
            if (pdfs.some(p => p.url)) {
                renderActivePdfSelection();
            }
        }
    }

    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) scanQuizForPdfAttachments();
    });

    setInterval(scanQuizForPdfAttachments, 900);
})();