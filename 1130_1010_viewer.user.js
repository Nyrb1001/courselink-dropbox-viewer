// ==UserScript==
// @name         CourseLink Quiz Grading PDF Viewer Only
// @namespace    https://github.com/Nyrb1001/courselink-dropbox-viewer
// @version      1.12
// @description  Renders attached quiz PDFs, images (PNG/JPG/HEIC), DOCX, Apple Pages, and text files in a movable, resizable floating window with Snap Left/Right and multi-file stacking
// @downloadURL  https://raw.githubusercontent.com/Nyrb1001/courselink-dropbox-viewer/main/1130_1010_viewer.user.js
// @updateURL    https://raw.githubusercontent.com/Nyrb1001/courselink-dropbox-viewer/main/1130_1010_viewer.user.js
// @match        https://courselink.uoguelph.ca/d2l/lms/quizzing/*
// @match        https://courselink.uoguelph.ca/d2l/le/*
// @match        https://courselink.uoguelph.ca/d2l/*
// @require      https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js
// @require      https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js
// @require      https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.13.1/mammoth.browser.min.js
// @require      https://cdnjs.cloudflare.com/ajax/libs/heic2any/0.0.4/heic2any.min.js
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
    const pdfBufferCache = new Map();
    const MAX_CACHE_ENTRIES = 20;
    const activeBlobUrls = [];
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
        .vm-att-image {
            max-width: 100%; height: auto; border-radius: 4px; box-shadow: 0 4px 18px rgba(0,0,0,0.65);
            background: #161b22;
        }
        .vm-att-docx {
            width: 100%; max-width: 860px; box-sizing: border-box; padding: 22px 26px;
            background: #ffffff; color: #1f2328; border-radius: 4px; box-shadow: 0 4px 18px rgba(0,0,0,0.65);
            font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; line-height: 1.55;
            overflow-wrap: break-word;
        }
        .vm-att-docx img { max-width: 100%; height: auto; }
        .vm-att-docx table { border-collapse: collapse; width: 100%; margin: 10px 0; }
        .vm-att-docx th, .vm-att-docx td { border: 1px solid #d0d7de; padding: 6px 8px; text-align: left; }
        .vm-att-docx th { background: #f6f8fa; }
        .vm-att-docx h1, .vm-att-docx h2, .vm-att-docx h3 { color: #1f2328; margin: 12px 0 6px; }
        .vm-att-docx p { margin: 0 0 8px; }
        .vm-att-text {
            width: 100%; box-sizing: border-box; margin: 0; padding: 12px 14px;
            background: #0d1117; color: #e6edf3; border: 1px solid #30363d; border-radius: 6px;
            font-size: 12px; line-height: 1.5; white-space: pre-wrap; word-break: break-word; overflow-x: auto;
        }
        .vm-att-other {
            width: 100%; box-sizing: border-box; padding: 12px 16px;
            background: #161b22; border: 1px solid #30363d; border-radius: 6px;
            display: flex; justify-content: space-between; align-items: center; gap: 12px; font-size: 12.5px;
        }
        .vm-att-other a, .vm-att-dl-link {
            color: #58a6ff; text-decoration: none; font-weight: 600;
            background: #21262d; border: 1px solid #30363d; border-radius: 4px; padding: 3px 9px; font-size: 11.5px;
        }
        .vm-att-other a:hover, .vm-att-dl-link:hover { background: #30363d; }
        .vm-pdf-doc-banner {
            display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;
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
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
    const HEIC_EXT_RE = /\.(heic|heif)$/i;
    const PAGES_EXT_RE = /\.pages(?:\.zip)?$/i;
    const TEXT_EXT_RE = /\.(py|txt|csv|tsv|md|json|log|c|cpp|cc|h|hpp|m|r|tex|html?|xml|js|ts|css|ya?ml|ini|cfg|sh)$/i;
    const DIRECT_RENDER_EXT_RE = /\.(pdf|png|jpe?g|gif|webp|bmp|svg|heic|heif|docx|pages(?:\.zip)?)$/i;

    function getAttachmentKind(name, url = '') {
        const clean = (s) => (s || '').trim().replace(/\s*\([^)]*\)\s*$/, '').split(/[?#]/)[0].toLowerCase();
        const lower = clean(name);
        const urlLower = clean(url);
        const test = (re) => re.test(lower) || re.test(urlLower);
        if (lower.endsWith('.pdf') || urlLower.endsWith('.pdf')) return 'pdf';
        if (test(HEIC_EXT_RE)) return 'heic';
        if (test(IMAGE_EXT_RE)) return 'image';
        if (lower.endsWith('.docx') || urlLower.endsWith('.docx')) return 'docx';
        if (test(PAGES_EXT_RE)) return 'pages';
        if (test(TEXT_EXT_RE)) return 'text';
        return 'other';
    }

    function getAttachmentIcon(kind) {
        if (kind === 'pdf') return '📄';
        if (kind === 'image' || kind === 'heic') return '🖼️';
        if (kind === 'docx') return '📘';
        if (kind === 'pages') return '📙';
        if (kind === 'text') return '📝';
        return '📎';
    }

    function getImageMimeType(name) {
        const lower = (name || '').toLowerCase();
        if (lower.endsWith('.png')) return 'image/png';
        if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
        if (lower.endsWith('.gif')) return 'image/gif';
        if (lower.endsWith('.webp')) return 'image/webp';
        if (lower.endsWith('.bmp')) return 'image/bmp';
        if (lower.endsWith('.svg')) return 'image/svg+xml';
        if (lower.endsWith('.heic')) return 'image/heic';
        if (lower.endsWith('.heif')) return 'image/heif';
        return 'application/octet-stream';
    }

    function clearActiveBlobUrls() {
        while (activeBlobUrls.length > 0) {
            try { URL.revokeObjectURL(activeBlobUrls.pop()); } catch (e) {}
        }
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
                const name = (att.name || att.title || att.fileName || 'Attachment').trim();
                const url = att.href || att.url || att.downloadUrl || (JSON.stringify(att).match(/(\/d2l\/[^"'\s\\]+|https?:\/\/[^"'\s\\]+)/i) || [])[1];
                if (url) {
                    const key = `${name}|${url}`;
                    if (!seen.has(key)) {
                        seen.add(key);
                        found.push({ name, url, kind: getAttachmentKind(name, url) });
                    }
                }
            });
        });

        const links = queryShadowAll('d2l-questions-attachment-list a, a.d2l-link[aria-label^="Click to download attachment"], a[aria-label*="download attachment"], a.d2l-link');
        links.forEach(a => {
            const txt = (a.textContent || '').trim();
            const label = (a.getAttribute('aria-label') || '').trim();
            const isExplicitAttachment = /download attachment/i.test(label) || Boolean(a.closest && a.closest('d2l-questions-attachment-list'));
            const hasRenderableExt = DIRECT_RENDER_EXT_RE.test(txt) || DIRECT_RENDER_EXT_RE.test(label);
            if (!isExplicitAttachment && !hasRenderableExt) return;
            const name = txt || label.replace(/^Click to download attachment\s*/i, '') || 'Attachment';
            const url = findDirectUrlForAttachment(a);
            const key = `${name}|${url || 'nourl'}`;
            if (!seen.has(key) && (!url || !found.some(f => f.url === url))) {
                seen.add(key);
                found.push({ name, url, kind: getAttachmentKind(name, url) });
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
            const icon = getAttachmentIcon(activeDoc.kind);
            titleEl.textContent = currentPdfList.length > 1
                ? (activePdfIdx === -1 ? `📚 All ${currentPdfList.length} Files` : `${icon} ${activeDoc.name}`)
                : `${icon} ${currentPdfList[0].name}`;
        }

        if (currentPdfList.length <= 1) {
            tabsEl.style.display = 'none';
            tabsEl.innerHTML = '';
            return;
        }

        tabsEl.style.display = 'flex';
        let html = `<div class="vm-pdf-tab ${activePdfIdx === -1 ? 'active' : ''}" data-pdfidx="-1">📚 Stack All (${currentPdfList.length})</div>`;
        currentPdfList.forEach((p, idx) => {
            html += `<div class="vm-pdf-tab ${activePdfIdx === idx ? 'active' : ''}" data-pdfidx="${idx}">${getAttachmentIcon(p.kind)} ${escapeHtml(p.name)}</div>`;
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

            document.getElementById('vm-quiz-close').onclick = () => {
                clearActiveBlobUrls();
                overlay.remove();
            };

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
            const icon = currentPdfList[0] ? getAttachmentIcon(currentPdfList[0].kind) : '📄';
            document.getElementById('vm-quiz-title').textContent = `${icon} ${pdfTitle}`;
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
                        const clonedBuf = new Uint8Array(res.response).buffer;
                        if (pdfBufferCache.size >= MAX_CACHE_ENTRIES) {
                            const oldestKey = pdfBufferCache.keys().next().value;
                            pdfBufferCache.delete(oldestKey);
                        }
                        pdfBufferCache.set(fullUrl, clonedBuf);
                        resolve(clonedBuf);
                    } else {
                        reject(new Error(`HTTP ${res.status}`));
                    }
                },
                onerror: () => reject(new Error('Network error'))
            });
        });
    }

    function appendDocBanner(scrollContainer, labelText, downloadUrl) {
        const banner = document.createElement('div');
        banner.className = 'vm-pdf-doc-banner';
        const span = document.createElement('span');
        span.textContent = labelText;
        banner.appendChild(span);
        if (downloadUrl) {
            const link = document.createElement('a');
            link.className = 'vm-att-dl-link';
            link.href = new URL(downloadUrl, window.location.origin).href;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.textContent = '⬇️ Download';
            banner.appendChild(link);
        }
        scrollContainer.appendChild(banner);
    }

    async function renderPdfPages(pdfBuffer, labelPrefix, scrollContainer, token, showBanner, downloadUrl) {
        const pdfjs = window.pdfjsLib || unsafeWindow.pdfjsLib;
        if (!pdfjs) throw new Error('pdf.js library not available');
        const pdfDoc = await pdfjs.getDocument({ data: new Uint8Array(pdfBuffer.slice(0)), disableWorker: true }).promise;

        if (showBanner) {
            appendDocBanner(scrollContainer, `${labelPrefix} — ${pdfDoc.numPages} ${pdfDoc.numPages === 1 ? 'page' : 'pages'}`, downloadUrl);
        } else {
            const info = document.createElement('div');
            info.style.cssText = 'color:#8b949e;font-size:11.5px;';
            info.textContent = `📄 ${pdfDoc.numPages} ${pdfDoc.numPages === 1 ? 'page' : 'pages'}`;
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

    function decompressSnappyBlock(src) {
        let pos = 0;
        let outLen = 0;
        let shift = 0;
        while (pos < src.length) {
            const b = src[pos++];
            outLen |= (b & 0x7f) << shift;
            if ((b & 0x80) === 0) break;
            shift += 7;
        }
        if (outLen <= 0 || outLen > 20 * 1024 * 1024) return new Uint8Array(0);
        const out = new Uint8Array(outLen);
        let outPos = 0;
        while (pos < src.length && outPos < outLen) {
            const tag = src[pos++];
            const type = tag & 0x03;
            if (type === 0) {
                let len = (tag >> 2) + 1;
                if (len > 60) {
                    const extra = len - 60;
                    len = 0;
                    for (let i = 0; i < extra; i++) len |= src[pos++] << (8 * i);
                    len += 1;
                }
                for (let i = 0; i < len && pos < src.length && outPos < outLen; i++) out[outPos++] = src[pos++];
            } else {
                let len, offset;
                if (type === 1) {
                    len = ((tag >> 2) & 0x07) + 4;
                    offset = ((tag & 0xe0) << 3) | src[pos++];
                } else if (type === 2) {
                    len = (tag >> 2) + 1;
                    offset = src[pos] | (src[pos + 1] << 8);
                    pos += 2;
                } else {
                    len = (tag >> 2) + 1;
                    offset = (src[pos] | (src[pos + 1] << 8) | (src[pos + 2] << 16) | (src[pos + 3] << 24)) >>> 0;
                    pos += 4;
                }
                if (offset <= 0 || offset > outPos) break;
                for (let i = 0; i < len && outPos < outLen; i++) {
                    out[outPos] = out[outPos - offset];
                    outPos++;
                }
            }
        }
        return out.subarray(0, outPos);
    }

    function extractTextFromIwaBytes(iwaBytes) {
        const chunks = [];
        let pos = 0;
        while (pos + 4 <= iwaBytes.length) {
            const chunkType = iwaBytes[pos];
            const chunkLen = iwaBytes[pos + 1] | (iwaBytes[pos + 2] << 8) | (iwaBytes[pos + 3] << 16);
            pos += 4;
            if (chunkLen <= 0 || pos + chunkLen > iwaBytes.length) break;
            const payload = iwaBytes.subarray(pos, pos + chunkLen);
            pos += chunkLen;
            if (chunkType === 0x00) {
                chunks.push(decompressSnappyBlock(payload));
            }
        }
        const totalLen = chunks.reduce((s, c) => s + c.length, 0);
        if (totalLen === 0) return '';
        const merged = new Uint8Array(totalLen);
        let off = 0;
        for (const c of chunks) { merged.set(c, off); off += c.length; }
        const decoded = new TextDecoder('utf-8', { fatal: false }).decode(merged);
        const matches = decoded.match(/[A-Za-z0-9][A-Za-z0-9\s.,;:'"!?()\-/%+=]{12,}/g) || [];
        return matches.map(s => s.trim()).filter(s => /[a-z]{3,}/i.test(s)).join('\n\n').slice(0, 30000);
    }

    function parseZipDirectory(bytes) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        let eocdPos = -1;
        const minPos = Math.max(0, bytes.length - 65557);
        for (let i = bytes.length - 22; i >= minPos; i--) {
            if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) {
                eocdPos = i;
                break;
            }
        }
        if (eocdPos < 0) throw new Error('Invalid ZIP archive (missing EOCD)');
        const cdSize = view.getUint32(eocdPos + 12, true);
        const cdOffset = view.getUint32(eocdPos + 16, true);
        const entries = new Map();
        const decoder = new TextDecoder('utf-8');
        let pos = cdOffset;
        const cdEnd = cdOffset + cdSize;
        while (pos + 46 <= cdEnd && pos + 46 <= bytes.length) {
            if (view.getUint32(pos, true) !== 0x02014b50) break;
            const method = view.getUint16(pos + 10, true);
            const compSize = view.getUint32(pos + 20, true);
            const uncompSize = view.getUint32(pos + 24, true);
            const nameLen = view.getUint16(pos + 28, true);
            const extraLen = view.getUint16(pos + 30, true);
            const commentLen = view.getUint16(pos + 32, true);
            const localHeaderOffset = view.getUint32(pos + 42, true);
            const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
            pos += 46 + nameLen + extraLen + commentLen;
            if (!name.endsWith('/')) {
                entries.set(name, { name, method, compSize, uncompSize, localHeaderOffset });
            }
        }
        return entries;
    }

    async function extractZipEntryBytes(bytes, entry) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const lh = entry.localHeaderOffset;
        if (view.getUint32(lh, true) !== 0x04034b50) throw new Error('Invalid ZIP local header');
        const nameLen = view.getUint16(lh + 26, true);
        const extraLen = view.getUint16(lh + 28, true);
        const dataStart = lh + 30 + nameLen + extraLen;
        const raw = bytes.subarray(dataStart, dataStart + entry.compSize);
        if (entry.method === 0) return raw;
        if (entry.method === 8) {
            const ds = new DecompressionStream('deflate-raw');
            const writer = ds.writable.getWriter();
            writer.write(raw);
            writer.close();
            const outBuf = await new Response(ds.readable).arrayBuffer();
            return new Uint8Array(outBuf);
        }
        throw new Error(`Unsupported ZIP compression method ${entry.method}`);
    }

    function uint8ToDataUrl(u8, mime) {
        let binary = '';
        const chunkSize = 0x8000;
        for (let i = 0; i < u8.length; i += chunkSize) {
            binary += String.fromCharCode.apply(null, u8.subarray(i, i + chunkSize));
        }
        return `data:${mime};base64,${btoa(binary)}`;
    }

    function appendImageBytes(scrollContainer, u8, mime, altText) {
        const img = document.createElement('img');
        img.className = 'vm-att-image';
        img.src = uint8ToDataUrl(u8, mime);
        img.alt = altText;
        img.style.width = `${Math.round(currentScale * 65)}%`;
        scrollContainer.appendChild(img);
    }

    async function appendImageBlob(scrollContainer, blob, altText, token) {
        const buf = await blob.arrayBuffer();
        if (token !== currentRenderToken) return;
        appendImageBytes(scrollContainer, new Uint8Array(buf), blob.type || 'image/png', altText);
    }

    async function renderSingleAttachment(item, scrollContainer, token, isStacked) {
        const fullUrl = new URL(item.url, window.location.origin).href;

        if (item.kind === 'pdf') {
            await renderPdfPages(item.buffer, `📄 ${item.name}`, scrollContainer, token, isStacked, item.url);
            return;
        }

        if (item.kind === 'image') {
            appendDocBanner(scrollContainer, `🖼️ ${item.name}`, item.url);
            appendImageBytes(scrollContainer, new Uint8Array(item.buffer), getImageMimeType(item.name), item.name);
            return;
        }

        if (item.kind === 'heic') {
            appendDocBanner(scrollContainer, `🖼️ ${item.name}`, item.url);
            const heicLib = (typeof heic2any !== 'undefined' ? heic2any : null) || window.heic2any || unsafeWindow.heic2any;
            if (!heicLib) throw new Error('heic2any library not available');
            const srcBlob = new Blob([new Uint8Array(item.buffer)], { type: getImageMimeType(item.name) });
            const converted = await heicLib({ blob: srcBlob, toType: 'image/png' });
            if (token !== currentRenderToken) return;
            const blobs = Array.isArray(converted) ? converted : [converted];
            for (let idx = 0; idx < blobs.length; idx++) {
                await appendImageBlob(scrollContainer, blobs[idx], `${item.name}${blobs.length > 1 ? ` ${idx + 1}` : ''}`, token);
            }
            return;
        }

        if (item.kind === 'docx') {
            appendDocBanner(scrollContainer, `📘 ${item.name}`, item.url);
            const mammothLib = (typeof mammoth !== 'undefined' ? mammoth : null) || window.mammoth || unsafeWindow.mammoth;
            if (!mammothLib) throw new Error('mammoth.js library not available');
            const res = await mammothLib.convertToHtml({ arrayBuffer: item.buffer.slice(0) });
            if (token !== currentRenderToken) return;
            const container = document.createElement('div');
            container.className = 'vm-att-docx';
            container.style.fontSize = `${Math.round(currentScale * 10.5)}px`;
            container.innerHTML = (res.value || '<p><em>Empty document</em></p>').replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
            scrollContainer.appendChild(container);
            return;
        }

        if (item.kind === 'pages') {
            let bytes = new Uint8Array(item.buffer);
            if (bytes.length < 2 || bytes[0] !== 0x50 || bytes[1] !== 0x4B) {
                throw new Error(`Not a ZIP package (header bytes: ${Array.from(bytes.slice(0, 4)).map(b => b.toString(16).padStart(2, '0')).join(' ')})`);
            }
            let entryMap = parseZipDirectory(bytes);
            let zipEntries = Array.from(entryMap.keys()).filter(k => !/(?:^|\/)__MACOSX(?:\/|$)/i.test(k));

            // Unwrap nested .pages archive if student uploaded a zipped .pages file (.pages.zip -> foo.pages)
            const nestedPagesKey = zipEntries.find(k => /\.pages$/i.test(k));
            if (nestedPagesKey) {
                const innerBytes = await extractZipEntryBytes(bytes, entryMap.get(nestedPagesKey));
                if (token !== currentRenderToken) return;
                if (innerBytes.length >= 2 && innerBytes[0] === 0x50 && innerBytes[1] === 0x4B) {
                    bytes = innerBytes;
                    entryMap = parseZipDirectory(bytes);
                    zipEntries = Array.from(entryMap.keys()).filter(k => !/(?:^|\/)__MACOSX(?:\/|$)/i.test(k));
                }
            }

            const previewPdfKey = zipEntries.find(k => /(?:^|\/)quicklook\/preview\.pdf$/i.test(k))
                || zipEntries.find(k => /(?:^|\/)quicklook\/[^/]+\.pdf$/i.test(k))
                || zipEntries.find(k => /\.pdf$/i.test(k));

            if (previewPdfKey) {
                const pdfBytes = await extractZipEntryBytes(bytes, entryMap.get(previewPdfKey));
                if (token !== currentRenderToken) return;
                await renderPdfPages(pdfBytes.buffer.slice(pdfBytes.byteOffset, pdfBytes.byteOffset + pdfBytes.byteLength), `📙 ${item.name}`, scrollContainer, token, true, item.url);
                return;
            }

            const previewImgPriority = [
                /(?:^|\/)preview\.jpe?g$/i, /(?:^|\/)preview\.png$/i,
                /(?:^|\/)quicklook\/preview\.jpe?g$/i, /(?:^|\/)quicklook\/preview\.png$/i,
                /(?:^|\/)preview-web\.jpe?g$/i, /(?:^|\/)quicklook\/thumbnail\.jpe?g$/i,
                /(?:^|\/)preview-micro\.jpe?g$/i
            ];
            let previewImgKey = null;
            for (const re of previewImgPriority) {
                previewImgKey = zipEntries.find(k => re.test(k));
                if (previewImgKey) break;
            }

            const dataImgKeys = zipEntries.filter(k =>
                /(?:^|\/)data\/[^/]+\.(?:png|jpe?g|gif|webp|bmp|heic|heif)$/i.test(k) &&
                k !== previewImgKey &&
                !/(?:preview|thumbnail|-small-)/i.test(k)
            );
            const fallbackImgKey = !previewImgKey && dataImgKeys.length === 0
                ? zipEntries.find(k => /\.(?:png|jpe?g|gif|webp|bmp)$/i.test(k))
                : null;

            let renderedAnything = false;

            if (previewImgKey || fallbackImgKey) {
                const keyToUse = previewImgKey || fallbackImgKey;
                appendDocBanner(scrollContainer, `📙 ${item.name}`, item.url);
                const imgBytes = await extractZipEntryBytes(bytes, entryMap.get(keyToUse));
                if (token !== currentRenderToken) return;
                appendImageBytes(scrollContainer, imgBytes, getImageMimeType(keyToUse), item.name);
                renderedAnything = true;
            }

            if (dataImgKeys.length > 0 && (!previewImgKey || dataImgKeys.length <= 12)) {
                if (!renderedAnything) {
                    appendDocBanner(scrollContainer, `📙 ${item.name}`, item.url);
                }
                const heicLib = (typeof heic2any !== 'undefined' ? heic2any : null) || window.heic2any || unsafeWindow.heic2any;
                for (const imgKey of dataImgKeys) {
                    if (token !== currentRenderToken) return;
                    try {
                        const imgBytes = await extractZipEntryBytes(bytes, entryMap.get(imgKey));
                        if (token !== currentRenderToken) return;
                        if (HEIC_EXT_RE.test(imgKey)) {
                            if (!heicLib) continue;
                            const srcBlob = new Blob([imgBytes], { type: getImageMimeType(imgKey) });
                            const converted = await heicLib({ blob: srcBlob, toType: 'image/png' });
                            if (token !== currentRenderToken) return;
                            const blobs = Array.isArray(converted) ? converted : [converted];
                            for (const b of blobs) {
                                await appendImageBlob(scrollContainer, b, imgKey.split('/').pop(), token);
                            }
                        } else {
                            appendImageBytes(scrollContainer, imgBytes, getImageMimeType(imgKey), imgKey.split('/').pop());
                        }
                        renderedAnything = true;
                    } catch (imgErr) {}
                }
            }

            const indexXmlKey = zipEntries.find(k => /(?:^|\/)index\.xml$/i.test(k));
            if (!renderedAnything && indexXmlKey) {
                appendDocBanner(scrollContainer, `📙 ${item.name}`, item.url);
                const xmlBytes = await extractZipEntryBytes(bytes, entryMap.get(indexXmlKey));
                if (token !== currentRenderToken) return;
                const xmlStr = new TextDecoder('utf-8', { fatal: false }).decode(xmlBytes);
                const parser = new DOMParser();
                const xmlDoc = parser.parseFromString(xmlStr, 'application/xml');
                const text = (xmlDoc.documentElement ? xmlDoc.documentElement.textContent : '').replace(/\n{3,}/g, '\n\n').trim();
                if (text) {
                    const pre = document.createElement('pre');
                    pre.className = 'vm-att-text';
                    pre.textContent = text;
                    scrollContainer.appendChild(pre);
                    renderedAnything = true;
                }
            }

            const docIwaKey = zipEntries.find(k => /(?:^|\/)index\/document\.iwa$/i.test(k));
            if (!renderedAnything && docIwaKey) {
                try {
                    const iwaBytes = await extractZipEntryBytes(bytes, entryMap.get(docIwaKey));
                    if (token !== currentRenderToken) return;
                    const extracted = extractTextFromIwaBytes(iwaBytes);
                    if (extracted) {
                        appendDocBanner(scrollContainer, `📙 ${item.name}`, item.url);
                        const pre = document.createElement('pre');
                        pre.className = 'vm-att-text';
                        pre.textContent = extracted;
                        scrollContainer.appendChild(pre);
                        renderedAnything = true;
                    }
                } catch (iwaErr) {}
            }

            if (renderedAnything) return;
            throw new Error(`No preview found in .pages: ${zipEntries.slice(0, 8).join(', ') || 'empty archive'}`);
        }

        if (item.kind === 'text') {
            appendDocBanner(scrollContainer, `📝 ${item.name}`, item.url);
            const decoded = new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(item.buffer));
            const pre = document.createElement('pre');
            pre.className = 'vm-att-text';
            pre.textContent = decoded;
            scrollContainer.appendChild(pre);
            return;
        }

        const card = document.createElement('div');
        card.className = 'vm-att-other';
        card.innerHTML = `
            <span>📎 <b>${escapeHtml(item.name)}</b></span>
            <a href="${escapeHtml(fullUrl)}" target="_blank" rel="noopener noreferrer">⬇️ Download</a>
        `;
        scrollContainer.appendChild(card);
    }

    async function renderActivePdfSelection() {
        const scrollContainer = document.getElementById('vm-quiz-pdf-scroll');
        if (!scrollContainer || currentPdfList.length === 0) return;

        const token = ++currentRenderToken;
        clearActiveBlobUrls();
        const docsToRender = activePdfIdx === -1
            ? currentPdfList
            : [currentPdfList[Math.max(0, Math.min(activePdfIdx, currentPdfList.length - 1))]];

        scrollContainer.innerHTML = `<div style="color:#58a6ff;margin-top:30px;font-weight:bold;">⏳ Loading ${docsToRender.length} ${docsToRender.length === 1 ? 'file' : 'files'}...</div>`;

        try {
            const items = [];
            for (const doc of docsToRender) {
                if (!doc.url) throw new Error(`Missing download URL for ${doc.name}`);
                const kind = doc.kind || getAttachmentKind(doc.name, doc.url);
                if (kind === 'other') {
                    items.push({ name: doc.name, url: doc.url, kind, buffer: null });
                } else {
                    const buf = await fetchPdfBuffer(doc.url);
                    if (token !== currentRenderToken) return;
                    items.push({ name: doc.name, url: doc.url, kind, buffer: buf });
                }
            }

            scrollContainer.innerHTML = '';

            for (const item of items) {
                if (token !== currentRenderToken) return;
                try {
                    await renderSingleAttachment(item, scrollContainer, token, docsToRender.length > 1);
                } catch (fileErr) {
                    if (token !== currentRenderToken) return;
                    const fullUrl = new URL(item.url, window.location.origin).href;
                    const errCard = document.createElement('div');
                    errCard.className = 'vm-att-other';
                    errCard.style.borderColor = '#da3633';
                    errCard.innerHTML = `
                        <span style="color:#ff7b72;">❌ Could not render <b>${escapeHtml(item.name)}</b>: ${escapeHtml(fileErr.message)}</span>
                        <a href="${escapeHtml(fullUrl)}" target="_blank" rel="noopener noreferrer">⬇️ Download</a>
                    `;
                    scrollContainer.appendChild(errCard);
                }
            }
        } catch (err) {
            if (token === currentRenderToken) {
                scrollContainer.innerHTML = `<div style="color:#ff7b72;padding:16px;">❌ Error loading attachment: ${escapeHtml(err.message)}</div>`;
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