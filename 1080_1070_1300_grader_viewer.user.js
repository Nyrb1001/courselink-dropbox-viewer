// ==UserScript==
// @name         CourseLink Quiz Grading PDF, Written Answer & Grade Mirror
// @namespace    https://github.com/Nyrb1001/courselink-dropbox-viewer
// @version      1.11
// @description  A helper for grading CourseLink quizzes: renders attached PDFs, images (PNG/JPG/HEIC), DOCX, Apple Pages & text files, mirrors manual grade boxes, and syncs question feedback
// @downloadURL  https://raw.githubusercontent.com/Nyrb1001/courselink-dropbox-viewer/main/1080_1070_1300_grader_viewer.user.js
// @updateURL    https://raw.githubusercontent.com/Nyrb1001/courselink-dropbox-viewer/main/1080_1070_1300_grader_viewer.user.js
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
    let lastQuestionsSignature = '';
    let showWrittenDrawer = true;
    let showAllGrades = false;
    let currentScale = 1.35;
    let currentStudentName = '';
    let currentPdfList = [];
    let activePdfIdx = 0; // -1 = Stack All mode
    const pdfBufferCache = new Map();
    const MAX_CACHE_ENTRIES = 20;
    const activeBlobUrls = [];
    let currentRenderToken = 0;
    const localFeedbackDrafts = new Map();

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

        #vm-quiz-grades-bar {
            background: #090d11; border-bottom: 1px solid #30363d; padding: 8px 12px;
            display: flex; flex-direction: column; gap: 6px; flex-shrink: 0; max-height: 25%; overflow-y: auto;
        }
        .vm-grades-header-row { display: flex; justify-content: space-between; align-items: center; font-size: 11.5px; color: #8b949e; }
        .vm-grades-grid { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
        .vm-grade-pill {
            display: flex; align-items: center; gap: 5px; background: #161b22;
            border: 1px solid #30363d; border-radius: 6px; padding: 3px 8px; font-size: 12px;
        }
        .vm-grade-pill.is-pdf-pill { border-color: #a371f7; background: rgba(163, 113, 247, 0.12); }
        .vm-grade-label { color: #58a6ff; font-weight: 700; cursor: pointer; user-select: none; }
        .vm-grade-input {
            width: 50px; background: #0d1117; color: #e6edf3; border: 1px solid #30363d;
            border-radius: 4px; padding: 2px 6px; font-size: 12.5px; font-family: inherit; text-align: right;
        }
        .vm-grade-input:focus { outline: none; border-color: #58a6ff; }
        .vm-grade-unit { color: #8b949e; font-size: 12px; white-space: nowrap; }
        .vm-grade-max-btn {
            background: #21262d; color: #3fb950; border: 1px solid #2ea043;
            border-radius: 3px; padding: 1px 5px; font-size: 10.5px; cursor: pointer; font-weight: bold;
        }
        .vm-grade-max-btn:hover { background: #238636; color: #fff; }

        #vm-quiz-written-panel {
            height: 32vh; min-height: 50px; max-height: 75vh; overflow-y: auto;
            background: #161b22; padding: 10px 14px; font-size: 12.5px; line-height: 1.5; flex-shrink: 0;
        }
        #vm-quiz-splitter {
            height: 7px; background: #21262d; border-top: 1px solid #30363d; border-bottom: 1px solid #30363d;
            cursor: ns-resize; display: flex; align-items: center; justify-content: center; flex-shrink: 0; z-index: 10;
        }
        #vm-quiz-splitter:hover { background: #38bdf8; }
        #vm-quiz-splitter::after { content: '•••'; font-size: 10px; color: #8b949e; letter-spacing: 2px; line-height: 0; }

        .vm-qa-entry { background: #0d1117; border: 1px solid #30363d; border-radius: 6px; margin-bottom: 10px; overflow: hidden; }
        .vm-qa-entry.is-pdf-entry { border-color: #a371f7; }
        .vm-qa-header {
            background: #1f242c; padding: 6px 10px; display: flex; justify-content: space-between;
            align-items: center; border-bottom: 1px solid #30363d; font-size: 11.5px;
        }
        .vm-qa-question {
            padding: 8px 12px; color: #c9d1d9; background: #131820; border-bottom: 1px dashed #30363d;
            font-family: system-ui, -apple-system, sans-serif; font-size: 12.5px;
        }
        .vm-qa-question p, .vm-qa-answer p { margin: 0 0 6px 0; }
        .vm-qa-question p:last-child, .vm-qa-answer p:last-child { margin-bottom: 0; }
        .vm-qa-answer {
            padding: 9px 12px; color: #e6edf3; border-left: 3px solid #3fb950;
            font-family: system-ui, -apple-system, sans-serif; font-size: 13px;
        }
        .vm-qa-choices {
            padding: 8px 12px; display: flex; flex-direction: column; gap: 5px;
            font-family: system-ui, -apple-system, sans-serif; font-size: 12.5px;
        }
        .vm-choice-row {
            display: flex; align-items: flex-start; gap: 8px; padding: 4px 8px;
            border-radius: 4px; color: #8b949e; border: 1px solid transparent;
        }
        .vm-choice-row.checked {
            background: rgba(56, 189, 248, 0.12); color: #e6edf3; font-weight: 600; border-color: rgba(56, 189, 248, 0.35);
        }
        .vm-choice-row input { margin-top: 3px; accent-color: #38bdf8; pointer-events: none; }

        /* Synchronized Feedback Box inside each Question Card */
        .vm-qa-feedback-box {
            background: #11161d; border-top: 1px solid #30363d; padding: 7px 12px;
            display: flex; flex-direction: column; gap: 4px;
        }
        .vm-qa-feedback-label {
            font-size: 11px; color: #8b949e; display: flex; justify-content: space-between; align-items: center;
        }
        .vm-feedback-input {
            width: 100%; min-height: 38px; resize: vertical; box-sizing: border-box;
            background: #0d1117; color: #e6edf3; border: 1px solid #30363d; border-radius: 4px;
            padding: 5px 8px; font-size: 12.5px; font-family: system-ui, -apple-system, sans-serif;
            line-height: 1.4;
        }
        .vm-feedback-input:focus {
            outline: none; border-color: #38bdf8; box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.2);
        }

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
            width: 100%; box-sizing: border-box; padding: 14px 16px;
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

    // Chromium + Firefox Main-World Bridge for LitElement properties AND Feedback Sync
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
                                if (el.questionText && !el.getAttribute('question-text')) el.setAttribute('question-text', el.questionText);
                                if (el.responseText && !el.getAttribute('response-text')) el.setAttribute('response-text', el.responseText);
                            }
                            if (tag === 'D2L-CONSISTENT-EVALUATION-QUIZZING-ATTEMPT-RESULT') {
                                if (typeof el.feedback === 'string') {
                                    el.setAttribute('data-vm-feedback', el.feedback);
                                }
                                if (typeof el.isAutoGraded === 'boolean') {
                                    el.setAttribute('data-vm-auto-graded', el.isAutoGraded ? 'true' : 'false');
                                }
                            }
                            if (tag === 'D2L-HTMLEDITOR' || tag === 'D2L-INPUT-TEXTAREA') {
                                if (typeof el.html === 'string') {
                                    el.setAttribute('data-vm-editor-html', el.html);
                                } else if (typeof el.value === 'string') {
                                    el.setAttribute('data-vm-editor-html', el.value);
                                }
                            }
                            if (tag === 'INPUT' || tag === 'D2L-INPUT-CHECKBOX' || tag === 'D2L-SELECTION-INPUT' ||
                                el.getAttribute?.('role') === 'radio' || el.getAttribute?.('role') === 'checkbox') {
                                if (typeof el.checked === 'boolean') {
                                    el.setAttribute('data-vm-checked', el.checked ? 'true' : 'false');
                                } else if (typeof el.selected === 'boolean') {
                                    el.setAttribute('data-vm-checked', el.selected ? 'true' : 'false');
                                }
                            }
                            if (el.shadowRoot) walk(el.shadowRoot);
                        }
                    }
                    walk(document);
                });

                window.addEventListener('vm-set-question-feedback', function(e) {
                    const detail = e.detail || {};
                    const targetQNum = String(detail.qNumber);
                    const rawText = String(detail.text || '');
                    const htmlVal = rawText
                        ? rawText.split(/\\r?\\n/).map(line => '<p>' + (line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') || '<br>') + '</p>').join('')
                        : '';

                    function findAllDeep(selector, root = document) {
                        let out = [];
                        try {
                            out.push(...root.querySelectorAll(selector));
                            const all = root.querySelectorAll('*');
                            for (const n of all) {
                                if (n.shadowRoot) out.push(...findAllDeep(selector, n.shadowRoot));
                            }
                        } catch (err) {}
                        return out;
                    }

                    const qComps = findAllDeep('d2l-consistent-evaluation-quizzing-attempt-result');
                    const qEl = qComps.find((el, idx) => {
                        const n = el.getAttribute('question-number') || String(idx + 1);
                        return String(n) === targetQNum;
                    });
                    if (!qEl) return;

                    const qRoot = qEl.shadowRoot || qEl;

                    // 1. If D2L's "Add Feedback" button hasn't been clicked yet to expand the editor, click it once
                    let editor = findAllDeep('d2l-htmleditor, d2l-input-textarea, textarea', qRoot)[0];
                    if (!editor) {
                        const btns = findAllDeep('d2l-button-subtle, d2l-button, button', qRoot);
                        const addFbBtn = btns.find(b => {
                            const t = ((b.getAttribute('text') || '') + ' ' + (b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '')).toLowerCase();
                            return t.includes('feedback') && !t.includes('clear');
                        });
                        if (addFbBtn && !qEl.dataset.vmFbExpanded) {
                            qEl.dataset.vmFbExpanded = 'true';
                            addFbBtn.click();
                        }
                    }

                    const applyFeedbackToElements = () => {
                        try { qEl.feedback = htmlVal; } catch (err) {}
                        qEl.setAttribute('data-vm-feedback', htmlVal);

                        const editors = findAllDeep('d2l-htmleditor, d2l-input-textarea, textarea', qRoot);
                        editors.forEach(ed => {
                            const tag = ed.tagName;
                            if (tag === 'D2L-HTMLEDITOR') {
                                try { ed.html = htmlVal; } catch (err) {}
                                ed.setAttribute('data-vm-editor-html', htmlVal);
                                // Also sync underlying TinyMCE instance if initialized
                                const tinymceRoot = ed.shadowRoot || ed;
                                const ifr = tinymceRoot.querySelector('iframe.tox-edit-area__iframe');
                                if (ifr && ifr.contentDocument && ifr.contentDocument.body) {
                                    ifr.contentDocument.body.innerHTML = htmlVal;
                                    ifr.contentDocument.body.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
                                    ifr.contentDocument.body.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
                                    ifr.contentDocument.body.dispatchEvent(new Event('keyup', { bubbles: true, composed: true }));
                                    ifr.contentDocument.body.dispatchEvent(new Event('blur', { bubbles: true, composed: true }));
                                }
                                ed.dispatchEvent(new CustomEvent('d2l-htmleditor-update', { bubbles: true, composed: true, detail: { html: htmlVal } }));
                                ed.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
                                ed.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
                                ed.dispatchEvent(new Event('blur', { bubbles: true, composed: true }));
                            } else {
                                const proto = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
                                if (proto && tag === 'TEXTAREA') proto.call(ed, rawText);
                                else ed.value = rawText;
                                ed.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
                                ed.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
                                ed.dispatchEvent(new Event('blur', { bubbles: true, composed: true }));
                            }
                        });

                        qEl.dispatchEvent(new CustomEvent('d2l-consistent-evaluation-quizzing-attempt-feedback-changed', {
                            bubbles: true, composed: true, detail: { feedback: htmlVal }
                        }));
                        qEl.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
                        qEl.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
                    };

                    applyFeedbackToElements();
                    if (!editor) {
                        setTimeout(applyFeedbackToElements, 180);
                        setTimeout(applyFeedbackToElements, 450);
                    }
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

    function setD2LQuestionFeedback(qNumber, textValue) {
        localFeedbackDrafts.set(qNumber, textValue);
        injectMainWorldBridge(document);
        window.dispatchEvent(new CustomEvent('vm-set-question-feedback', {
            detail: { qNumber, text: textValue }
        }));
        document.querySelectorAll('iframe').forEach(f => {
            try {
                if (f.contentDocument && f.contentWindow) {
                    injectMainWorldBridge(f.contentDocument);
                    f.contentWindow.dispatchEvent(new CustomEvent('vm-set-question-feedback', {
                        detail: { qNumber, text: textValue }
                    }));
                }
            } catch (e) {}
        });
    }

    function queryShadowAll(selector, root = document) {
        let results = [];
        try {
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

    function makeOverlayResizableAndDraggable(overlay, headerEl, splitterEl, writtenPanelEl) {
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
            if (e.target.closest('button, input, textarea, label')) return;
            e.preventDefault();
            const startX = e.clientX;
            const startY = e.clientY;
            const rect = overlay.getBoundingClientRect();

            bindDragListeners((me) => {
                overlay.style.left = Math.max(0, Math.min(window.innerWidth - 100, rect.left + (me.clientX - startX))) + 'px';
                overlay.style.top = Math.max(0, Math.min(window.innerHeight - 60, rect.top + (me.clientY - startY))) + 'px';
            });
        });

        splitterEl.addEventListener('mousedown', (e) => {
            e.preventDefault();
            const startY = e.clientY;
            const startHeight = writtenPanelEl.getBoundingClientRect().height;
            const maxH = overlay.getBoundingClientRect().height - 160;

            bindDragListeners((me) => {
                const newHeight = Math.min(Math.max(50, startHeight + (me.clientY - startY)), Math.max(120, maxH));
                writtenPanelEl.style.height = newHeight + 'px';
            });
        });
    }

    function setD2LInputValue(d2lInput, newValue) {
        if (!d2lInput) return;
        const win = (d2lInput.ownerDocument && d2lInput.ownerDocument.defaultView) || window;
        const protoSetter = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')?.set;
        if (protoSetter) protoSetter.call(d2lInput, newValue);
        else d2lInput.value = newValue;

        d2lInput.dispatchEvent(new win.Event('input', { bubbles: true, composed: true }));
        d2lInput.dispatchEvent(new win.Event('change', { bubbles: true, composed: true }));
        d2lInput.dispatchEvent(new win.Event('blur', { bubbles: true, composed: true }));

        const root = d2lInput.getRootNode();
        if (root && root.host) {
            try { root.host.value = newValue; } catch (e) {}
            root.host.dispatchEvent(new win.Event('input', { bubbles: true, composed: true }));
            root.host.dispatchEvent(new win.Event('change', { bubbles: true, composed: true }));
        }
    }

    function htmlToPlainText(htmlStr) {
        if (!htmlStr) return '';
        const tmp = document.createElement('div');
        tmp.innerHTML = htmlStr.replace(/<\/p>\s*<p[^>]*>/gi, '\n').replace(/<br\s*\/?>/gi, '\n');
        return (tmp.innerText || tmp.textContent || '').trim();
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
    const KNOWN_ATT_EXT_RE = /\.(pdf|png|jpe?g|gif|webp|bmp|svg|heic|heif|pages(?:\.zip)?|py|txt|csv|tsv|md|json|log|c|cpp|cc|h|hpp|m|r|tex|html?|xml|js|ts|css|ya?ml|ini|cfg|sh|docx?|xlsx?|pptx?|zip|ipynb)$/i;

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
            const hasKnownExt = KNOWN_ATT_EXT_RE.test(txt) || KNOWN_ATT_EXT_RE.test(label);
            if (!isExplicitAttachment && !hasKnownExt) return;
            // Avoid picking up generic non-attachment links outside attachment widgets unless they match a directly renderable document/image extension
            if (!isExplicitAttachment && !DIRECT_RENDER_EXT_RE.test(txt) && !DIRECT_RENDER_EXT_RE.test(label)) return;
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

    function extractFeedbackFromQuestion(qEl, qRoot, qNumber) {
        if (localFeedbackDrafts.has(qNumber)) {
            return localFeedbackDrafts.get(qNumber);
        }
        const rawQ = qEl.wrappedJSObject || qEl;
        let fbHtml = qEl.getAttribute('data-vm-feedback') || qEl.getAttribute('feedback') || rawQ.feedback || '';

        if (!fbHtml) {
            const editor = queryShadowAll('d2l-htmleditor, d2l-input-textarea, textarea', qRoot)[0];
            if (editor) {
                const rawEd = editor.wrappedJSObject || editor;
                fbHtml = editor.getAttribute('data-vm-editor-html') || rawEd.html || rawEd.value || '';
            }
        }
        return htmlToPlainText(fbHtml);
    }

    function parseQuizQuestions() {
        syncLitPropertiesAcrossFrames();
        const questionComponents = queryShadowAll('d2l-consistent-evaluation-quizzing-attempt-result');
        let pdfQuestionNumber = null;
        let pdfQuestionElement = null;

        const allQuestions = questionComponents.map((qEl, idx) => {
            const qNumAttr = parseInt(qEl.getAttribute('question-number'), 10);
            const qNumber = !isNaN(qNumAttr) ? qNumAttr : (idx + 1);
            const rawQ = qEl.wrappedJSObject || qEl;
            const autoAttr = qEl.getAttribute('data-vm-auto-graded');
            const isAutoGraded = autoAttr !== null
                ? autoAttr === 'true'
                : (qEl.hasAttribute('is-auto-graded') || Boolean(rawQ.isAutoGraded));
            const maxScore = qEl.getAttribute('out-of') || '?';
            const currentScoreAttr = qEl.getAttribute('score') || '';

            const qRoot = qEl.shadowRoot || qEl;
            const inputEl = queryShadowAll('input.d2l-input[aria-label*="score out of"], input[aria-label^="Question score out of"], input.d2l-input', qRoot)[0] || null;
            const wrPres = queryShadowAll('d2l-questions-written-response-presentational', qRoot)[0] || null;
            const wrHost = queryShadowAll('d2l-questions-written-response', qRoot)[0] || null;

            const feedbackText = extractFeedbackFromQuestion(qEl, qRoot, qNumber);

            let hasPdfAttachment = false;
            if (wrPres || wrHost) {
                const wrPresAtts = extractAttachmentListFromElement(wrPres);
                const attArr = wrPresAtts.length > 0 ? wrPresAtts : extractAttachmentListFromElement(wrHost);
                if (attArr.length > 0) hasPdfAttachment = true;
            }
            if (!hasPdfAttachment) {
                hasPdfAttachment = queryShadowAll('d2l-questions-attachment-list a, a[aria-label*="download attachment"]', qRoot).length > 0;
            }

            if (hasPdfAttachment && pdfQuestionElement === null) {
                pdfQuestionElement = qEl;
                pdfQuestionNumber = qNumber;
            }

            let questionHtml = '';
            let responseHtml = '';
            let isSkeleton = false;
            const choices = [];

            if (wrPres) {
                const rawWr = wrPres.wrappedJSObject || wrPres;
                isSkeleton = wrPres.hasAttribute('skeleton');
                questionHtml = wrPres.getAttribute('question-text') || rawWr.questionText || '';
                responseHtml = wrPres.getAttribute('response-text') || rawWr.responseText || '';
            } else {
                const isChoiceElChecked = (el) => {
                    if (!el) return false;
                    const raw = el.wrappedJSObject || el;
                    if (el.getAttribute?.('data-vm-checked') === 'true') return true;
                    if (raw.checked === true || raw.selected === true) return true;
                    if (el.hasAttribute?.('checked') || el.hasAttribute?.('selected')) return true;
                    if (el.getAttribute?.('aria-checked') === 'true' || el.getAttribute?.('aria-selected') === 'true') return true;
                    const iconAttr = (el.getAttribute?.('icon') || '').toLowerCase();
                    if (/radio-selected|checkbox-checked|check(?:mark)?$/.test(iconAttr) || iconAttr.includes(':check')) return true;
                    if (el.shadowRoot && el.shadowRoot.querySelector('input:checked, [aria-checked="true"], [data-vm-checked="true"]')) return true;
                    return false;
                };

                const isChoiceRowSelected = (row) => {
                    if (!row) return false;
                    if (isChoiceElChecked(row)) return true;
                    const nodes = queryShadowAll('input:checked, [data-vm-checked="true"], [aria-checked="true"], [checked], [selected], [aria-selected="true"], d2l-icon, svg, [aria-label], [class*="selected"], [class*="checked"]', row);
                    for (const n of nodes) {
                        if (isChoiceElChecked(n)) return true;
                        const aria = (n.getAttribute?.('aria-label') || n.getAttribute?.('title') || '').toLowerCase();
                        if (aria && /\b(?:selected|checked)\b/.test(aria) && !/\b(?:unselected|not\s+selected|unchecked)\b/.test(aria)) return true;
                        const cls = (typeof n.className === 'string' ? n.className : '').toLowerCase();
                        if (cls && /\b(?:selected|checked|is-selected|d2l-selected)\b/.test(cls) && !/\b(?:unselected|unchecked)\b/.test(cls)) return true;
                    }
                    return false;
                };

                const hasRadioContext = queryShadowAll(
                    'input[type="radio"], [role="radio"], d2l-icon[icon*="radio"], d2l-questions-multiple-choice-presentational, d2l-questions-multiple-choice, d2l-questions-true-false-presentational, d2l-questions-true-false, [class*="radio"]',
                    qRoot
                ).length > 0;
                const defaultInputType = hasRadioContext ? 'radio' : 'checkbox';

                const checkboxItems = queryShadowAll(
                    'd2l-input-checkbox, d2l-selection-input, input[type="checkbox"], input[type="radio"], [role="radio"], [role="checkbox"], d2l-icon[icon*="radio"], d2l-icon[icon*="checkbox"]',
                    qRoot
                );
                const htmlBlocks = queryShadowAll('d2l-html-block', qRoot);

                if (htmlBlocks.length > 0) {
                    questionHtml = htmlBlocks[0].getAttribute('html') || htmlBlocks[0].innerHTML || '';
                }

                const seenChoiceTexts = new Set();
                checkboxItems.forEach(cb => {
                    if (cb.tagName === 'INPUT' && cb.getRootNode() && cb.getRootNode().host &&
                        /^(D2L-INPUT-CHECKBOX|D2L-SELECTION-INPUT)$/i.test(cb.getRootNode().host.tagName)) {
                        return;
                    }

                    const isRadio = (cb.type === 'radio') || (cb.getAttribute?.('type') === 'radio') ||
                        (cb.getAttribute?.('role') === 'radio') || (cb.getAttribute?.('icon') || '').toLowerCase().includes('radio') ||
                        hasRadioContext;

                    let rowContainer = cb.parentNode || cb.host;
                    for (let k = 0; k < 5 && rowContainer && rowContainer !== qRoot; k++) {
                        const rowBlocks = queryShadowAll('d2l-html-block, div.d2l-html-block-rendered', rowContainer);
                        if (rowBlocks.length === 1) {
                            const labelBlock = rowBlocks[0];
                            const h = labelBlock.getAttribute ? (labelBlock.getAttribute('html') || labelBlock.innerHTML) : labelBlock.innerHTML;
                            const plain = htmlToPlainText(h);
                            if (plain && !seenChoiceTexts.has(plain)) {
                                seenChoiceTexts.add(plain);
                                const checked = isChoiceElChecked(cb) || isChoiceRowSelected(rowContainer);
                                choices.push({ html: h, plain, checked, inputType: isRadio ? 'radio' : 'checkbox' });
                                break;
                            }
                        } else if (rowBlocks.length > 1) {
                            break;
                        }
                        const rawTxt = (rowContainer.innerText || rowContainer.textContent || '').trim();
                        if (rawTxt && rawTxt.length < 300 && !seenChoiceTexts.has(rawTxt)) {
                            seenChoiceTexts.add(rawTxt);
                            const checked = isChoiceElChecked(cb) || isChoiceRowSelected(rowContainer);
                            choices.push({ html: rawTxt, plain: rawTxt, checked, inputType: isRadio ? 'radio' : 'checkbox' });
                            break;
                        }
                        rowContainer = rowContainer.parentNode || rowContainer.host;
                    }
                });

                if (choices.length === 0 && htmlBlocks.length > 1) {
                    htmlBlocks.slice(1).forEach(b => {
                        const h = b.getAttribute('html') || b.innerHTML || '';
                        const plain = htmlToPlainText(h);
                        if (!plain || seenChoiceTexts.has(plain)) return;
                        seenChoiceTexts.add(plain);

                        // Walk up to the highest ancestor that still contains only this single choice block
                        let bestRow = b.parentNode || b.host;
                        let curr = bestRow;
                        for (let k = 0; k < 5 && curr && curr !== qRoot; k++) {
                            const blocksInCurr = queryShadowAll('d2l-html-block', curr);
                            if (blocksInCurr.length === 1) {
                                bestRow = curr;
                                curr = curr.parentNode || curr.host;
                            } else {
                                break;
                            }
                        }
                        const checked = isChoiceRowSelected(bestRow);
                        choices.push({ html: h, plain, checked, inputType: defaultInputType });
                    });
                }
            }

            return {
                qEl, qNumber, isWrittenResponseQuestion: Boolean(wrPres), isSkeleton,
                isAutoGraded, hasPdfAttachment, maxScore, currentScoreAttr, inputEl,
                questionHtml, responseHtml, choices, feedbackText
            };
        }).sort((a, b) => a.qNumber - b.qNumber);

        const isAfterSubmission = (q) => {
            if (q.hasPdfAttachment) return false;
            if (pdfQuestionNumber !== null) return q.qNumber > pdfQuestionNumber;
            if (pdfQuestionElement) {
                const pos = pdfQuestionElement.compareDocumentPosition(q.qEl);
                return Boolean(pos & Node.DOCUMENT_POSITION_FOLLOWING);
            }
            return false;
        };

        const gradeQuestions = allQuestions.filter(q => {
            if (showAllGrades) return true;
            return !q.isAutoGraded || q.hasPdfAttachment;
        });

        const qaQuestions = showAllGrades
            ? allQuestions
            : gradeQuestions.filter(q => !isAfterSubmission(q));

        return {
            allQuestions,
            gradeQuestions,
            qaQuestions,
            totalCount: allQuestions.length,
            hiddenCount: allQuestions.length - gradeQuestions.length
        };
    }

    function isUserTypingInOverlay() {
        const active = document.activeElement;
        return Boolean(
            active && active.classList &&
            (active.classList.contains('vm-grade-input') || active.classList.contains('vm-feedback-input'))
        );
    }

    function populateGradesBar(parsed) {
        const bar = document.getElementById('vm-quiz-grades-bar');
        if (!bar || isUserTypingInOverlay()) return;

        const { gradeQuestions, totalCount } = parsed || parseQuizQuestions();
        if (gradeQuestions.length === 0) {
            bar.innerHTML = `<div style="color:#8b949e;font-size:12px;">Waiting for questions to load...</div>`;
            return;
        }

        bar.innerHTML = `
            <div class="vm-grades-header-row">
                <span>🎯 <b>Grade Boxes</b></span>
                <label style="cursor:pointer;user-select:none;color:#c9d1d9;">
                    <input type="checkbox" id="vm-quiz-show-all" ${showAllGrades ? 'checked' : ''} style="vertical-align:middle;margin-right:4px;">
                    Show all (${totalCount})
                </label>
            </div>
            <div class="vm-grades-grid" id="vm-grades-grid"></div>
        `;

        document.getElementById('vm-quiz-show-all').onchange = (e) => {
            showAllGrades = e.target.checked;
            refreshQuestionsUI();
        };

        const grid = document.getElementById('vm-grades-grid');
        gradeQuestions.forEach((q) => {
            const pill = document.createElement('div');
            pill.className = 'vm-grade-pill' + (q.hasPdfAttachment ? ' is-pdf-pill' : '');
            const curVal = q.inputEl ? q.inputEl.value : q.currentScoreAttr;
            const pdfBadge = q.hasPdfAttachment ? ' 📄' : '';

            pill.innerHTML = `
                <span class="vm-grade-label" title="Scroll to Question ${q.qNumber}">Q${q.qNumber}${pdfBadge}</span>
                <input type="text" class="vm-grade-input" data-qnum="${q.qNumber}" value="${escapeHtml(curVal)}" placeholder="0" />
                <span class="vm-grade-unit">/ ${q.maxScore}</span>
                <button type="button" class="vm-grade-max-btn" title="Set full marks (${q.maxScore})">Full</button>
            `;

            const mirrorInput = pill.querySelector('.vm-grade-input');
            const labelEl = pill.querySelector('.vm-grade-label');
            const maxBtn = pill.querySelector('.vm-grade-max-btn');

            mirrorInput.addEventListener('input', () => {
                if (q.inputEl) setD2LInputValue(q.inputEl, mirrorInput.value);
                pill.style.borderColor = '#3fb950';
                document.querySelectorAll(`.vm-grade-input[data-qnum="${q.qNumber}"]`).forEach(other => {
                    if (other !== mirrorInput) other.value = mirrorInput.value;
                });
            });

            maxBtn.onclick = () => {
                if (q.maxScore !== '?') {
                    mirrorInput.value = q.maxScore;
                    if (q.inputEl) setD2LInputValue(q.inputEl, q.maxScore);
                    pill.style.borderColor = '#3fb950';
                    document.querySelectorAll(`.vm-grade-input[data-qnum="${q.qNumber}"]`).forEach(other => {
                        other.value = q.maxScore;
                    });
                }
            };

            labelEl.onclick = () => {
                q.qEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                const target = q.inputEl || q.qEl;
                const oldOutline = target.style.outline;
                target.style.outline = '3px solid #38bdf8';
                setTimeout(() => { target.style.outline = oldOutline; }, 1500);
            };

            if (q.inputEl && !q.inputEl.dataset.vmMirrorReverseBound) {
                q.inputEl.dataset.vmMirrorReverseBound = 'true';
                q.inputEl.addEventListener('input', () => {
                    document.querySelectorAll(`.vm-grade-input[data-qnum="${q.qNumber}"]`).forEach(inp => {
                        if (document.activeElement !== inp) inp.value = q.inputEl.value;
                    });
                });
            }

            grid.appendChild(pill);
        });
    }

    function populateWrittenPanel(parsed) {
        const panel = document.getElementById('vm-quiz-written-panel');
        if (!panel || isUserTypingInOverlay()) return;

        const { qaQuestions } = parsed || parseQuizQuestions();
        const qaEntries = qaQuestions;

        if (qaEntries.length === 0) {
            panel.innerHTML = `<div style="color:#8b949e;font-style:italic;">No questions found.</div>`;
            return;
        }

        panel.innerHTML = qaEntries.map((q) => {
            const curVal = q.inputEl ? q.inputEl.value : q.currentScoreAttr;
            const plainAnswer = htmlToPlainText(q.responseHtml);
            const curFeedback = q.feedbackText || '';

            const promptHtml = (!q.hasPdfAttachment && q.questionHtml)
                ? `<div class="vm-qa-question"><strong style="color:#58a6ff;">Q${q.qNumber} Question:</strong><div style="margin-top:4px;">${q.questionHtml}</div></div>`
                : '';

            let bodyHtml = '';
            if (q.hasPdfAttachment) {
                bodyHtml = ''; // Omit prompt & written block for the PDF submission question, keeping only its header & feedback box
            } else if (q.isWrittenResponseQuestion) {
                if (q.isSkeleton) {
                    bodyHtml = `<div style="padding:8px 12px;color:#58a6ff;">⏳ Loading response...</div>`;
                } else if (plainAnswer.length > 0) {
                    bodyHtml = `
                        <div class="vm-qa-answer">
                            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                                <span style="font-size:11px;color:#3fb950;font-weight:bold;">✍️ Student Written Response</span>
                                <button class="vm-q-btn vm-copy-ans" data-text="${encodeURIComponent(plainAnswer)}" style="padding:1px 6px;font-size:10.5px;">📋 Copy Answer</button>
                            </div>
                            <div>${q.responseHtml}</div>
                        </div>
                    `;
                } else {
                    bodyHtml = `<div style="padding:8px 12px;color:#6e7681;font-style:italic;">- No text entered -</div>`;
                }
            } else if (q.choices.length > 0) {
                bodyHtml = `<div class="vm-qa-choices">${q.choices.map(c => `
                    <label class="vm-choice-row ${c.checked ? 'checked' : ''}">
                        <input type="${c.inputType}" name="vm-q-${q.qNumber}-choice" ${c.checked ? 'checked' : ''} disabled />
                        ${c.checked ? '<span style="color:#3fb950;font-weight:bold;">✓</span>' : ''}
                        <span>${c.html}</span>
                    </label>
                `).join('')}</div>`;
            } else {
                bodyHtml = `<div style="padding:6px 12px;color:#6e7681;font-size:11.5px;font-style:italic;">Auto-graded question</div>`;
            }

            const qTypeBadge = q.hasPdfAttachment ? '📄' : '';

            return `
                <div class="vm-qa-entry ${q.hasPdfAttachment ? 'is-pdf-entry' : ''}">
                    <div class="vm-qa-header">
                        <span class="vm-grade-label" data-qscroll="${q.qNumber}" title="Scroll to Question ${q.qNumber}">
                            📌 Question ${q.qNumber} ${qTypeBadge}
                        </span>
                        <div style="display:flex;align-items:center;gap:6px;">
                            <span style="color:#8b949e;">Score:</span>
                            <input type="text" class="vm-grade-input" data-qnum="${q.qNumber}" value="${escapeHtml(curVal)}" placeholder="0" />
                            <span class="vm-grade-unit">/ ${q.maxScore}</span>
                            <button type="button" class="vm-grade-max-btn" data-qmax="${q.qNumber}" title="Set full marks (${q.maxScore})">Full</button>
                        </div>
                    </div>
                    ${promptHtml}
                    ${bodyHtml}
                    <div class="vm-qa-feedback-box">
                        <div class="vm-qa-feedback-label">
                            <span>💬 <b>Question ${q.qNumber} Feedback</b></span>
                            <span class="vm-fb-status" data-fbstatus="${q.qNumber}" style="color:#3fb950;display:none;">✓ Synced</span>
                        </div>
                        <textarea class="vm-feedback-input" data-qfb="${q.qNumber}" rows="2" placeholder="Type feedback for Question ${q.qNumber}...">${escapeHtml(curFeedback)}</textarea>
                    </div>
                </div>
            `;
        }).join('');

        qaEntries.forEach(q => {
            const qNum = q.qNumber;
            const d2lInput = q.inputEl;
            const maxScore = q.maxScore;

            panel.querySelectorAll(`.vm-grade-input[data-qnum="${qNum}"]`).forEach(inp => {
                inp.addEventListener('input', () => {
                    if (d2lInput) setD2LInputValue(d2lInput, inp.value);
                    document.querySelectorAll(`.vm-grade-input[data-qnum="${qNum}"]`).forEach(other => {
                        if (other !== inp) other.value = inp.value;
                    });
                });
            });

            panel.querySelectorAll(`.vm-grade-max-btn[data-qmax="${qNum}"]`).forEach(btn => {
                btn.onclick = () => {
                    if (maxScore !== '?') {
                        if (d2lInput) setD2LInputValue(d2lInput, maxScore);
                        document.querySelectorAll(`.vm-grade-input[data-qnum="${qNum}"]`).forEach(inp => {
                            inp.value = maxScore;
                        });
                    }
                };
            });

            panel.querySelectorAll(`.vm-feedback-input[data-qfb="${qNum}"]`).forEach(fbInp => {
                let debounceTimer = null;
                const statusBadge = panel.querySelector(`.vm-fb-status[data-fbstatus="${qNum}"]`);

                const syncNow = () => {
                    setD2LQuestionFeedback(qNum, fbInp.value);
                    fbInp.style.borderColor = '#3fb950';
                    if (statusBadge) {
                        statusBadge.style.display = 'inline';
                        clearTimeout(statusBadge._hideTimer);
                        statusBadge._hideTimer = setTimeout(() => { statusBadge.style.display = 'none'; }, 1800);
                    }
                };

                fbInp.addEventListener('input', () => {
                    localFeedbackDrafts.set(qNum, fbInp.value);
                    clearTimeout(debounceTimer);
                    debounceTimer = setTimeout(syncNow, 150);
                });

                fbInp.addEventListener('blur', () => {
                    clearTimeout(debounceTimer);
                    syncNow();
                });
            });

            panel.querySelectorAll(`[data-qscroll="${qNum}"]`).forEach(lbl => {
                lbl.onclick = () => q.qEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            });
        });

        panel.querySelectorAll('.vm-copy-ans').forEach(btn => {
            btn.onclick = () => {
                const text = decodeURIComponent(btn.getAttribute('data-text') || '');
                navigator.clipboard.writeText(text).then(() => {
                    btn.textContent = '✅ Copied';
                    setTimeout(() => { btn.textContent = '📋 Copy Answer'; }, 1000);
                }).catch(() => {
                    btn.textContent = '⚠️ Copy failed';
                    setTimeout(() => { btn.textContent = '📋 Copy Answer'; }, 1200);
                });
            };
        });
    }

    function refreshQuestionsUI() {
        if (isUserTypingInOverlay()) return false;
        const parsed = parseQuizQuestions();
        populateGradesBar(parsed);
        populateWrittenPanel(parsed);
        return true;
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
                        <button id="vm-quiz-refresh" class="vm-q-btn" title="Re-sync grade boxes & written text">🔄 Sync</button>
                        <button id="vm-quiz-toggle-text" class="vm-q-btn active" title="Show/Hide Q&A cards">📝 Q&A Cards</button>
                        <button id="vm-quiz-dock" class="vm-q-btn" title="Snap window Left or Right">⬅️ Snap Left</button>
                        <button id="vm-quiz-close" style="background:#da3633;color:#fff;border:none;border-radius:4px;padding:4px 10px;cursor:pointer;font-weight:bold;">✕</button>
                    </div>
                </div>
                <div id="vm-quiz-grades-bar"></div>
                <div id="vm-quiz-written-panel"></div>
                <div id="vm-quiz-splitter" title="Drag up or down to resize Q&A cards vs PDF viewer"></div>
                <div id="vm-quiz-pdf-tabs"></div>
                <div id="vm-quiz-pdf-scroll"></div>
            `;
            document.body.appendChild(overlay);

            makeOverlayResizableAndDraggable(
                overlay,
                document.getElementById('vm-quiz-header'),
                document.getElementById('vm-quiz-splitter'),
                document.getElementById('vm-quiz-written-panel')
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

            const writtenPanelEl = document.getElementById('vm-quiz-written-panel');
            const splitterEl = document.getElementById('vm-quiz-splitter');
            const toggleTextBtn = document.getElementById('vm-quiz-toggle-text');
            writtenPanelEl.style.display = showWrittenDrawer ? 'block' : 'none';
            splitterEl.style.display = showWrittenDrawer ? 'flex' : 'none';
            toggleTextBtn.classList.toggle('active', showWrittenDrawer);

            toggleTextBtn.onclick = (e) => {
                showWrittenDrawer = !showWrittenDrawer;
                writtenPanelEl.style.display = showWrittenDrawer ? 'block' : 'none';
                splitterEl.style.display = showWrittenDrawer ? 'flex' : 'none';
                e.target.classList.toggle('active', showWrittenDrawer);
            };

            document.getElementById('vm-quiz-refresh').onclick = () => {
                localFeedbackDrafts.clear();
                refreshQuestionsUI();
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
        refreshQuestionsUI();
        return overlay;
    }

    function clearActiveBlobUrls() {
        while (activeBlobUrls.length > 0) {
            try { URL.revokeObjectURL(activeBlobUrls.pop()); } catch (e) {}
        }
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
                scrollContainer.innerHTML = `<div style="color:#ff7b72;padding:16px;">❌ Error rendering attachment: ${escapeHtml(err.message)}</div>`;
            }
        }
    }

    function scanQuizForPdfAttachments() {
        if (document.hidden) return;

        syncLitPropertiesAcrossFrames();
        refreshStudentName();

        const overlay = document.getElementById('vm-quiz-overlay');
        if (overlay && !isUserTypingInOverlay()) {
            const qComps = queryShadowAll('d2l-consistent-evaluation-quizzing-attempt-result');
            const liveSig = qComps.map(q => {
                const root = q.shadowRoot || q;
                const wr = queryShadowAll('d2l-questions-written-response-presentational', root)[0];
                const skel = wr ? wr.hasAttribute('skeleton') : 'nowr';
                const rLen = wr ? (wr.getAttribute('response-text') || '').length : 0;
                const hasInput = Boolean(queryShadowAll('input.d2l-input', root)[0]);
                return `${q.getAttribute('question-number')}:${skel}:${rLen}:${hasInput}`;
            }).join('|');

            if (liveSig && liveSig !== lastQuestionsSignature) {
                if (refreshQuestionsUI()) {
                    lastQuestionsSignature = liveSig;
                }
            }
        }

        const pdfs = collectAllPdfsOnPage();
        if (pdfs.length === 0) return;

        const sig = pdfs.map(p => `${p.name}|${p.url || 'nourl'}`).join(';;') + '|' + window.location.search;
        if (sig !== lastAttemptSignature) {
            lastAttemptSignature = sig;
            localFeedbackDrafts.clear();
            currentPdfList = pdfs;
            activePdfIdx = pdfs.length > 1 ? -1 : 0;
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