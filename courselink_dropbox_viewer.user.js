// ==UserScript==
// @name         CourseLink Dropbox .py & .png Multi-Viewer + Runner + AI Check
// @namespace    http://tampermonkey.net/
// @version      9.9.1
// @description  Hardened multi-viewer with pre-warmed Pyodide Worker, local relay health probe, resizable console, and starter-template AI diffing
// @downloadURL  https://raw.githubusercontent.com/Nyrb1001/courselink-dropbox-viewer/personal/courselink_dropbox_viewer.user.js
// @updateURL    https://raw.githubusercontent.com/Nyrb1001/courselink-dropbox-viewer/personal/courselink_dropbox_viewer.user.js
// @match        https://courselink.uoguelph.ca/d2l/*
// @require      https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.9.0/highlight.min.js
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      courselink.uoguelph.ca
// @connect      *.uoguelph.ca
// @connect      *.brightspace.com
// @connect      cdn.jsdelivr.net
// @connect      cdnjs.cloudflare.com
// @connect      unpkg.com
// @connect      pypi.org
// @connect      files.pythonhosted.org
// @connect      127.0.0.1
// @connect      localhost
// @connect      *
// @run-at       document-idle
// ==/UserScript==

(function() {
    'use strict';

    // Split protocol strings so chat/clipboard never converts URLs into [url](url) Markdown links
    const P_HTTPS = 'https' + '://';
    const P_HTTP = 'http' + '://';
    const PYODIDE_INDEX = P_HTTPS + 'cdn.jsdelivr.net/pyodide/v0.25.0/full/';
    const LOCAL_RELAY_ORIGIN = P_HTTP + '127.0.0.1:8765';
    const LOCAL_RELAY_URL = LOCAL_RELAY_ORIGIN + '/run';
    const LOCAL_RELAY_HEALTH_URL = LOCAL_RELAY_ORIGIN + '/health';

    const STORAGE_KEY_STARTER = 'vm_py_starter_template_v1';
    const STORAGE_KEY_STARTER_NAME = 'vm_py_starter_template_name_v1';
    const STORAGE_KEY_DRAWER_HEIGHT = 'vm_py_drawer_height_v1';

    const LOCAL_RELAY_PROBE_TIMEOUT_MS = 350;

    const openTabs = new Map();
    let activeTabKey = null;
    let splitMode = false;
    let showAiPanel = false;
    let lastStudentSignature = null;
    let awaitingTransitionFromSignature = null;
    let navGeneration = 0;
    let currentStudentName = '';

    let activeRelayRequest = null;
    let activeRunStartTime = 0;
    let activeRunElapsedTimer = null;
    let activeRunBaseStatus = '';

    let cachedSliderHandle = null;
    let lastDeepScanTime = 0;

    function gmGet(key, fallback) {
        try {
            if (typeof GM_getValue === 'function') return GM_getValue(key, fallback);
        } catch (e) {}
        try {
            const v = localStorage.getItem(key);
            return v !== null ? v : fallback;
        } catch (e) {}
        return fallback;
    }

    function gmSet(key, value) {
        try {
            if (typeof GM_setValue === 'function') { GM_setValue(key, value); return; }
        } catch (e) {}
        try { localStorage.setItem(key, String(value)); } catch (e) {}
    }

    let starterTemplateCode = String(gmGet(STORAGE_KEY_STARTER, '') || '');
    let starterTemplateName = String(gmGet(STORAGE_KEY_STARTER_NAME, '') || '');
    let savedDrawerHeight = parseInt(gmGet(STORAGE_KEY_DRAWER_HEIGHT, '0'), 10) || 0;

    // 1. Inject Styles
    GM_addStyle([
        '#vm-py-overlay {',
        '    position: fixed; top: 52px; left: 16px; height: calc(100vh - 68px);',
        '    background: #0d1117; color: #e6edf3; border: 2px solid #38bdf8; border-radius: 8px;',
        '    z-index: 999999; display: flex; flex-direction: column;',
        '    box-shadow: 0 12px 35px rgba(0,0,0,0.75);',
        '    font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", Menlo, monospace;',
        '    overflow: hidden; transition: width 0.05s ease-out;',
        '}',
        '#vm-py-header { background: #161b22; padding: 8px 12px; border-bottom: 1px solid #30363d; display: flex; justify-content: space-between; align-items: center; font-size: 13px; font-weight: bold; color: #58a6ff; gap: 8px; flex-wrap: wrap; }',
        '#vm-py-title-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }',
        '#vm-py-student-name { display: none; background: #1f2937; color: #f0f6fc; border: 1px solid #38bdf8; border-radius: 12px; padding: 2px 10px; font-size: 12px; font-weight: 600; max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
        '#vm-py-tabs { background: #090d11; display: flex; gap: 4px; padding: 6px 10px 0 10px; border-bottom: 1px solid #30363d; overflow-x: auto; min-height: 28px; }',
        '.vm-tab { padding: 5px 12px; background: #161b22; color: #8b949e; border: 1px solid #30363d; border-bottom: none; border-radius: 6px 6px 0 0; cursor: pointer; font-size: 12px; white-space: nowrap; display: flex; align-items: center; gap: 6px; }',
        '.vm-tab.active { background: #0d1117; color: #38bdf8; font-weight: bold; border-top: 2px solid #38bdf8; }',
        '.vm-tab-close { color: #6e7681; font-size: 11px; padding: 0 4px; border-radius: 3px; }',
        '.vm-tab-close:hover { background: #da3633; color: #fff; }',
        '#vm-py-ai-banner { background: #161b22; border-bottom: 1px solid #30363d; padding: 8px 14px; font-size: 12px; display: none; flex-direction: column; gap: 6px; max-height: 28%; overflow-y: auto; }',
        '.vm-ai-signal-list { margin: 0; padding-left: 18px; color: #c9d1d9; line-height: 1.45; }',
        '#vm-py-starter-panel { background: #111827; border-bottom: 1px solid #30363d; padding: 10px 14px; font-size: 12px; display: none; flex-direction: column; gap: 8px; }',
        '#vm-py-starter-textarea { width: 100%; height: 120px; background: #0d1117; color: #e6edf3; border: 1px solid #30363d; border-radius: 4px; padding: 8px; font-family: inherit; font-size: 12px; resize: vertical; box-sizing: border-box; }',
        '#vm-py-workspace { display: flex; flex: 1; overflow: hidden; min-height: 140px; position: relative; }',
        '.vm-pane { flex: 1; overflow: auto; padding: 12px 0; position: relative; }',
        '.vm-pane + .vm-pane { border-left: 2px solid #30363d; }',
        '#vm-py-drawer-splitter { height: 7px; background: #161b22; border-top: 1px solid #30363d; border-bottom: 1px solid #30363d; cursor: ns-resize; display: none; align-items: center; justify-content: center; flex-shrink: 0; user-select: none; }',
        '#vm-py-drawer-splitter::after { content: ""; width: 44px; height: 3px; border-radius: 2px; background: #484f58; }',
        '#vm-py-drawer-splitter:hover, #vm-py-drawer-splitter.dragging { background: #1f2937; border-top-color: #38bdf8; }',
        '#vm-py-drawer-splitter:hover::after, #vm-py-drawer-splitter.dragging::after { background: #38bdf8; }',
        '#vm-py-runner-drawer { height: 38%; min-height: 100px; background: #090d11; display: none; flex-direction: column; flex-shrink: 0; }',
        '#vm-py-runner-header { background: #161b22; padding: 5px 12px; font-size: 12px; color: #3fb950; font-weight: bold; display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #30363d; gap: 8px; }',
        '#vm-py-runner-output { flex: 1; padding: 10px 14px; overflow: auto; font-size: 12.5px; line-height: 1.45; white-space: pre-wrap; color: #e6edf3; }',
        '.vm-image-container { display: flex; flex-direction: column; align-items: center; justify-content: flex-start; padding: 16px; min-height: 100%; box-sizing: border-box; background: repeating-conic-gradient(#161b22 0% 25%, #0d1117 0% 50%) 50% / 20px 20px; }',
        '.vm-image-container img, .vm-plot-img { max-width: 100%; height: auto; border-radius: 4px; box-shadow: 0 4px 16px rgba(0,0,0,0.5); cursor: zoom-in; background: #fff; }',
        '.vm-image-container img.vm-zoomed, .vm-plot-img.vm-zoomed { max-width: none; cursor: zoom-out; }',
        '.vm-code-table { border-collapse: collapse; width: 100%; font-family: inherit; font-size: 13px; line-height: 1.5; }',
        '.vm-line-num { width: 1%; min-width: 40px; padding: 0 12px 0 8px; text-align: right; color: #6e7681; user-select: none; border-right: 1px solid #21262d; vertical-align: top; }',
        '.vm-line-code { padding: 0 16px; white-space: pre; vertical-align: top; color: #e6edf3; }',
        '.vm-line-flagged { background: rgba(210, 153, 34, 0.14); }',
        '.vm-line-flagged .vm-line-num { color: #e3b341; font-weight: bold; border-right: 2px solid #e3b341; }',
        '.vm-wrap .vm-line-code { white-space: pre-wrap; word-break: break-word; }',
        '.vm-btn { background: #21262d; color: #c9d1d9; border: 1px solid #30363d; border-radius: 4px; padding: 4px 9px; cursor: pointer; font-size: 12px; font-weight: 600; }',
        '.vm-btn:hover { background: #30363d; }',
        '.vm-btn.active { background: #1f6feb; color: #fff; border-color: #38bdf8; }',
        '.vm-btn-run { background: #238636; color: #ffffff; border: 1px solid #2ea043; }',
        '.vm-btn-run:hover { background: #2ea043; }',
        '.vm-btn-stop { background: #da3633; color: #ffffff; border: 1px solid #f85149; display: none; }',
        '.vm-btn-stop:hover { background: #f85149; }',
        '.hljs-doctag, .hljs-keyword, .hljs-meta .hljs-keyword, .hljs-template-tag, .hljs-template-variable, .hljs-type, .hljs-variable.language_ { color: #ff7b72 !important; font-weight: 600; }',
        '.hljs-title, .hljs-title.class_, .hljs-title.class_.inherited__, .hljs-title.function_ { color: #d2a8ff !important; }',
        '.hljs-attr, .hljs-attribute, .hljs-literal, .hljs-meta, .hljs-number, .hljs-operator, .hljs-variable, .hljs-selector-attr, .hljs-selector-class, .hljs-selector-id { color: #79c0ff !important; }',
        '.hljs-regexp, .hljs-string, .hljs-meta .hljs-string { color: #a5d6ff !important; }',
        '.hljs-built_in, .hljs-symbol, .hljs-params { color: #ffa657 !important; }',
        '.hljs-comment, .hljs-code, .hljs-formula { color: #8b949e !important; font-style: italic; }'
    ].join('\n'));

    function escapeHtml(str) {
        return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // Strip any accidental [url](url) Markdown formatting if copied through a rich-text clipboard
    function cleanUrl(rawUrl) {
        const s = String(rawUrl || '').trim();
        const mdMatch = s.match(/\((https?:\/\/[^)]+)\)/i);
        if (mdMatch) return mdMatch[1];
        const plainMatch = s.match(/(https?:\/\/[^\s\]")]+)/i);
        return plainMatch ? plainMatch[1] : s;
    }

    // Single-pass Shadow DOM + iframe query for multiple selectors
    function queryShadowMulti(selectorMap, root) {
        const keys = Object.keys(selectorMap);
        const results = {};
        for (const k of keys) results[k] = [];

        function walk(node) {
            if (!node || typeof node.querySelectorAll !== 'function') return;
            for (const k of keys) {
                try {
                    const matched = node.querySelectorAll(selectorMap[k]);
                    for (let i = 0; i < matched.length; i++) results[k].push(matched[i]);
                } catch (e) {}
            }
            try {
                const allElements = node.querySelectorAll('*');
                for (let i = 0; i < allElements.length; i++) {
                    const el = allElements[i];
                    if (el.shadowRoot) walk(el.shadowRoot);
                    if (el.tagName === 'IFRAME') {
                        try { if (el.contentDocument) walk(el.contentDocument); } catch (e) {}
                    }
                }
            } catch (e) {}
        }

        walk(root || document);
        return results;
    }

    function queryShadowAll(selector, root) {
        return queryShadowMulti({ q: selector }, root).q;
    }

    function trackDividerSlider() {
        const overlay = document.getElementById('vm-py-overlay');
        if (!overlay) return;

        if (cachedSliderHandle && cachedSliderHandle.isConnected) {
            const rect = cachedSliderHandle.getBoundingClientRect();
            if (rect && rect.left > 50) {
                const leftPos = parseInt(overlay.style.left, 10) || 16;
                overlay.style.width = Math.max(400, rect.left - leftPos - 12) + 'px';
                return;
            }
        }

        const now = Date.now();
        if (now - lastDeepScanTime > 1000) {
            lastDeepScanTime = now;
            const handleLines = queryShadowAll('.d2l-template-primary-secondary-divider-handle-line');
            if (handleLines.length > 0) {
                cachedSliderHandle = handleLines[0];
                const rect = cachedSliderHandle.getBoundingClientRect();
                if (rect && rect.left > 50) {
                    const leftPos = parseInt(overlay.style.left, 10) || 16;
                    overlay.style.width = Math.max(400, rect.left - leftPos - 12) + 'px';
                }
            } else {
                overlay.style.width = 'calc(65vw - 20px)';
            }
        }
    }
    setInterval(trackDividerSlider, 100);

    // 2. Heuristic AI Triage with Starter Template Diffing
    function buildStarterIndex(starterText) {
        const normalized = String(starterText || '').replace(/\r\n/g, '\n');
        const lineSet = new Set();
        const docstringSet = new Set();

        if (!normalized.trim()) return { hasStarter: false, lineSet: lineSet, docstringSet: docstringSet, totalLines: 0 };

        const starterLines = normalized.split('\n');
        for (const raw of starterLines) {
            const trimmed = raw.trim();
            if (trimmed) lineSet.add(trimmed);
        }

        const docMatches = normalized.match(/("""[\s\S]*?"""|'''[\s\S]*?''')/g) || [];
        for (const doc of docMatches) {
            docstringSet.add(doc.trim());
        }

        return { hasStarter: lineSet.size > 0, lineSet: lineSet, docstringSet: docstringSet, totalLines: lineSet.size };
    }

    function analyzePythonForAI(codeText, starterText) {
        const normalizedText = String(codeText || '').replace(/\r\n/g, '\n');
        const lines = normalizedText.split('\n');
        const starter = buildStarterIndex(starterText !== undefined ? starterText : starterTemplateCode);

        let score = 0;
        const reasons = [];
        const flaggedLines = new Set();
        let nonBlankLines = 0, starterExcludedLines = 0;
        let commentLines = 0, textbookComments = 0, stepComments = 0, trivialRestateComments = 0, typeHintCount = 0, sectionDividerComments = 0;
        let mainGuardCount = 0, mplPolishCount = 0, unicodeCount = 0;

        const stepRegex = /^(?:step\s*\d+|part\s*\d+|\d+\.\s+[A-Z])/i;
        const bannerRegex = /^[-=*]{3,}.*[-=*]{3,}$/;
        const trivialCommentRegex = /^(?:import(?:ing)?\s+(?:the\s+)?(?:necessary|required)?\s*(?:libraries|packages|modules)|define\s+(?:the\s+)?(?:constants|parameters|variables|function)|show\s+(?:the\s+)?plot|display\s+(?:the\s+)?(?:plot|figure|results)|initialize\s+(?:the\s+)?(?:arrays|lists|variables)|create\s+a\s+figure|set\s+(?:the\s+)?(?:title|labels)\s+and\s+legend)/i;
        const sentenceCommentRegex = /^[A-Z][a-z]+\s+[a-z]+/;
        const typeHintParamRegex = /^def\s+\w+\s*\([^)]*:\s*(?:float|int|str|list|dict|tuple|bool|np\.ndarray|Sequence|Optional|Iterable|Any)/i;
        const typeHintReturnRegex = /^def\s+\w+\s*\([^)]*\)\s*->\s*[^:]+:/;
        const typingImportRegex = /^from\s+typing\s+import\b/;
        const mainGuardRegex = /^if\s+__name__\s*==\s*['"]__main__['"]\s*:/;
        const mplPolishRegex = /plt\.tight_layout\(\)|grid\(\s*True\s*,\s*(?:linestyle|alpha)/;
        const unicodeArtifactsRegex = /[\u200B-\u200D\uFEFF\u2018\u2019\u201C\u201D]/;

        lines.forEach(function(rawLine, idx) {
            const lineNum = idx + 1;
            const trimmed = rawLine.trim();
            if (!trimmed) return;

            if (starter.hasStarter && starter.lineSet.has(trimmed)) {
                starterExcludedLines++;
                return;
            }

            nonBlankLines++;

            if (trimmed.charAt(0) === '#') {
                commentLines++;
                const commentBody = trimmed.replace(/^#+\s*/, '');
                if (stepRegex.test(commentBody)) { stepComments++; flaggedLines.add(lineNum); }
                if (bannerRegex.test(commentBody)) { sectionDividerComments++; flaggedLines.add(lineNum); }
                if (trivialCommentRegex.test(commentBody)) { trivialRestateComments++; flaggedLines.add(lineNum); }
                if (sentenceCommentRegex.test(commentBody) && commentBody.split(/\s+/).length >= 4) textbookComments++;
            }
            if (typeHintParamRegex.test(trimmed) || typeHintReturnRegex.test(trimmed) || typingImportRegex.test(trimmed)) {
                typeHintCount++;
                flaggedLines.add(lineNum);
            }
            if (mainGuardRegex.test(trimmed)) {
                mainGuardCount++;
                flaggedLines.add(lineNum);
                if (mainGuardCount === 1) reasons.push('Line ' + lineNum + ': Uses <code>if __name__ == "__main__":</code>');
            }
            if (mplPolishRegex.test(trimmed)) {
                mplPolishCount++;
                flaggedLines.add(lineNum);
                if (mplPolishCount <= 2) reasons.push('Line ' + lineNum + ': Polished Matplotlib formatting.');
            }
            if (unicodeArtifactsRegex.test(rawLine) || trimmed.indexOf('```') === 0) {
                unicodeCount++;
                flaggedLines.add(lineNum);
                if (unicodeCount <= 2) reasons.push('Line ' + lineNum + ': Contains non-ASCII smart quotes or Markdown artifacts.');
            }
        });

        // Multi-line docstring scan with line number tracking & starter exclusion
        const docstringRegex = /("""[\s\S]*?"""|'''[\s\S]*?''')/g;
        let docMatch;
        let formalDocCount = 0;
        let multiDocCount = 0;
        while ((docMatch = docstringRegex.exec(normalizedText)) !== null) {
            const doc = docMatch[0];
            if (starter.hasStarter && starter.docstringSet.has(doc.trim())) continue;

            const startLine = normalizedText.slice(0, docMatch.index).split('\n').length;
            const spanLines = doc.split('\n').length;
            const isFormal = /\b(?:Parameters|Args|Arguments|Returns|Yields|Raises)\s*:\s*\n/i.test(doc) || /:param\s+\w+:/.test(doc);
            const isMulti = spanLines >= 3;

            if (isFormal || isMulti) {
                for (let ln = startLine; ln < startLine + spanLines; ln++) flaggedLines.add(ln);
                if (isFormal) formalDocCount++;
                else multiDocCount++;
            }
        }

        if (formalDocCount > 0) {
            score += Math.min(35, formalDocCount * 26);
            reasons.push(formalDocCount + ' formal multi-line docstring(s) with parameter/return sections.');
        }
        if (multiDocCount > 0) {
            score += Math.min(20, multiDocCount * 10);
            reasons.push(multiDocCount + ' multi-line function/module docstring(s).');
        }
        if (mainGuardCount > 0) score += 14;
        if (mplPolishCount > 0) score += Math.min(16, mplPolishCount * 8);
        if (unicodeCount > 0) score += Math.min(35, unicodeCount * 25);

        if (stepComments > 0) { score += Math.min(25, stepComments * 10); reasons.push(stepComments + ' chain-of-thought step comment(s).'); }
        if (trivialRestateComments > 0) { score += Math.min(28, trivialRestateComments * 10); reasons.push(trivialRestateComments + ' tutorial-style boilerplate comment(s).'); }
        if (sectionDividerComments >= 2) { score += 12; reasons.push(sectionDividerComments + ' ASCII section banner comments.'); }
        if (typeHintCount > 0) { score += Math.min(25, typeHintCount * 12); reasons.push(typeHintCount + ' static Python type annotations.'); }

        if (nonBlankLines >= 10 && commentLines > 0) {
            const commentRatio = commentLines / nonBlankLines;
            const polishedRatio = textbookComments / commentLines;
            if (commentRatio >= 0.22 && polishedRatio >= 0.65 && commentLines >= 5) {
                score += 18; reasons.push('High density of uniform, capitalized full-sentence comments.');
            }
        }

        const clampedScore = Math.min(99, Math.max(0, Math.round(score)));
        let label = 'Low', color = '#3fb950';
        if (clampedScore >= 65) { label = 'High'; color = '#f85149'; }
        else if (clampedScore >= 35) { label = 'Moderate'; color = '#d29922'; }

        return {
            score: clampedScore,
            label: label,
            color: color,
            reasons: reasons,
            flaggedLines: flaggedLines,
            starterExcludedLines: starterExcludedLines,
            starterActive: starter.hasStarter
        };
    }

    function reanalyzeAllOpenCodeTabs() {
        for (const item of openTabs.values()) {
            if (item.type === 'code' && /\.py$/i.test(item.name)) {
                item.aiReport = analyzePythonForAI(item.content, starterTemplateCode);
            }
        }
        updateViewerUI();
    }

    // 3. Syntax Highlighting (Multi-line Span Balancing)
    function highlightPython(codeText) {
        const hl = (typeof hljs !== 'undefined') ? hljs : window.hljs;
        if (hl && typeof hl.highlight === 'function') {
            try { return hl.highlight(codeText, { language: 'python', ignoreIllegals: true }).value; } catch (e) {}
        }
        return escapeHtml(codeText);
    }

    // Preserve open <span ...> tags across \n so multi-line strings/docstrings keep syntax color per table row
    function splitHighlightedHtmlByLine(highlightedHtml) {
        const rawLines = String(highlightedHtml || '').split('\n');
        const openTags = [];
        const tagRegex = /<(\/?)span\b[^>]*>/gi;

        return rawLines.map(function(line) {
            const prefix = openTags.join('');
            let match;
            tagRegex.lastIndex = 0;
            while ((match = tagRegex.exec(line)) !== null) {
                if (match[1] === '/') {
                    openTags.pop();
                } else {
                    openTags.push(match[0]);
                }
            }
            const suffix = '</span>'.repeat(openTags.length);
            return prefix + line + suffix;
        });
    }

    function renderItemHtml(item) {
        if (item.type === 'image') {
            return (
                '<div class="vm-image-container">' +
                    '<div style="margin-bottom:8px;color:#8b949e;font-size:12px;">' + escapeHtml(item.name) + ' — Click image to toggle 100% zoom</div>' +
                    '<img class="vm-zoomable-img" src="' + escapeHtml(item.content) + '" alt="' + escapeHtml(item.name) + '" />' +
                '</div>'
            );
        }

        const highlightedHtml = highlightPython(String(item.content || '').replace(/\r\n/g, '\n'));
        const lines = splitHighlightedHtmlByLine(highlightedHtml);
        const flaggedSet = (item.aiReport && item.aiReport.flaggedLines) ? item.aiReport.flaggedLines : new Set();

        const rowsHtml = lines.map(function(lineHtml, idx) {
            const lineNum = idx + 1;
            const rowClass = (showAiPanel && flaggedSet.has(lineNum)) ? ' class="vm-line-flagged"' : '';
            return '<tr' + rowClass + '><td class="vm-line-num">' + lineNum + '</td><td class="vm-line-code">' + (lineHtml || ' ') + '</td></tr>';
        }).join('');

        return '<table class="vm-code-table"><tbody>' + rowsHtml + '</tbody></table>';
    }

    // 4. Hardened Web Worker Pyodide + Background Pre-warming + Local Relay Runner
    let pyWorker = null;
    let pyWorkerReadyPromise = null;
    let pyWorkerPrewarmed = false;
    let prewarmStarted = false;
    let workerReqId = 0;
    const pendingWorkerCalls = new Map();
    const cdnAssetCache = new Map();
    const cdnTextCache = new Map();

    function fetchCdnAssetBuffer(rawUrl) {
        const url = cleanUrl(rawUrl);
        if (cdnAssetCache.has(url)) {
            return Promise.resolve(cdnAssetCache.get(url).slice(0));
        }
        return new Promise(function(resolve, reject) {
            GM_xmlhttpRequest({
                method: 'GET',
                url: url,
                responseType: 'arraybuffer',
                onload: function(res) {
                    if (res.status >= 200 && res.status < 400 && res.response) {
                        // Clone into page compartment so Firefox Xray wrappers never fail structured clone
                        const localBuf = new Uint8Array(res.response).buffer;
                        cdnAssetCache.set(url, localBuf);
                        resolve(localBuf.slice(0));
                    } else {
                        reject(new Error('HTTP ' + res.status + ' from ' + url));
                    }
                },
                onerror: function() {
                    reject(new Error('Network error fetching ' + url));
                }
            });
        });
    }

    function fetchCdnText(rawUrl) {
        const url = cleanUrl(rawUrl);
        if (cdnTextCache.has(url)) {
            return Promise.resolve(cdnTextCache.get(url));
        }
        return new Promise(function(resolve, reject) {
            GM_xmlhttpRequest({
                method: 'GET',
                url: url,
                responseType: 'text',
                onload: function(res) {
                    if (res.status >= 200 && res.status < 400 && res.responseText) {
                        cdnTextCache.set(url, res.responseText);
                        resolve(res.responseText);
                    } else {
                        reject(new Error('HTTP ' + res.status + ' from ' + url));
                    }
                },
                onerror: function() {
                    reject(new Error('Network error fetching ' + url));
                }
            });
        });
    }

    function terminatePyWorker(reasonErr) {
        if (pyWorker) {
            try { pyWorker.terminate(); } catch (e) {}
            pyWorker = null;
        }
        pyWorkerReadyPromise = null;
        pyWorkerPrewarmed = false;
        prewarmStarted = false;
        for (const [, pending] of pendingWorkerCalls.entries()) {
            if (reasonErr) pending.reject(reasonErr);
        }
        pendingWorkerCalls.clear();
    }

    function getOrCreatePyWorker(statusEl) {
        if (pyWorkerReadyPromise) return pyWorkerReadyPromise;

        pyWorkerReadyPromise = (async function() {
            if (statusEl) statusEl.textContent = '⏳ Downloading Pyodide Core & ASM Engine...';

            // Pre-fetch both pyodide.js and pyodide.asm.js via GM_xmlhttpRequest so the Worker never calls network importScripts()
            const [pyodideCode, pyodideAsmCode] = await Promise.all([
                fetchCdnText(PYODIDE_INDEX + 'pyodide.js'),
                fetchCdnText(PYODIDE_INDEX + 'pyodide.asm.js')
            ]);

            const workerBootstrap = [
                '// Stub importScripts for pre-bundled pyodide.asm.js to bypass CourseLink worker-src CSP',
                'const _origImportScripts = self.importScripts ? self.importScripts.bind(self) : function(){};',
                'self.importScripts = function() {',
                '    for (let i = 0; i < arguments.length; i++) {',
                '        const u = String(arguments[i] || "");',
                '        if (u.indexOf("pyodide.asm.js") !== -1) return;',
                '    }',
                '    return _origImportScripts.apply(self, arguments);',
                '};',
                pyodideCode,
                pyodideAsmCode,
                '',
                'const pendingFetches = new Map();',
                'let fetchCounter = 0;',
                '',
                'function proxyFetchFromMain(url) {',
                '    return new Promise((resolve, reject) => {',
                '        const fid = ++fetchCounter;',
                '        pendingFetches.set(fid, { resolve, reject, url });',
                '        self.postMessage({ type: "gm-fetch", fid, url });',
                '    });',
                '}',
                '',
                'const origFetch = self.fetch.bind(self);',
                'self.fetch = async function(resource, init) {',
                '    let url = "";',
                '    if (typeof resource === "string") url = resource;',
                '    else if (resource && typeof resource.url === "string") url = resource.url;',
                '    else if (resource && typeof resource.href === "string") url = resource.href;',
                '    else if (resource) url = String(resource);',
                '',
                '    if (url.indexOf("http") === 0) {',
                '        const buf = await proxyFetchFromMain(url);',
                '        let ctype = "application/octet-stream";',
                '        if (url.indexOf(".wasm") !== -1) ctype = "application/wasm";',
                '        else if (url.indexOf(".json") !== -1) ctype = "application/json";',
                '        else if (url.indexOf(".js") !== -1) ctype = "application/javascript";',
                '        return new Response(buf, { status: 200, headers: { "Content-Type": ctype } });',
                '    }',
                '    return origFetch(resource, init);',
                '};',
                '',
                'if (typeof WebAssembly !== "undefined" && WebAssembly.instantiateStreaming) {',
                '    WebAssembly.instantiateStreaming = async function(source, importObj) {',
                '        const resp = await source;',
                '        const buf = await resp.arrayBuffer();',
                '        return await WebAssembly.instantiate(buf, importObj);',
                '    };',
                '}',
                '',
                'let pyodideReady = null;',
                'let prewarmPromise = null;',
                'const previousStudentFiles = new Set();',
                '',
                'async function getPyodide() {',
                '    if (!pyodideReady) {',
                '        pyodideReady = self.loadPyodide({ indexURL: "' + PYODIDE_INDEX + '" });',
                '    }',
                '    return await pyodideReady;',
                '}',
                '',
                'self.onmessage = async function(e) {',
                '    const msg = e.data;',
                '    if (msg.type === "gm-fetch-reply") {',
                '        const entry = pendingFetches.get(msg.fid);',
                '        if (entry) {',
                '            pendingFetches.delete(msg.fid);',
                '            if (msg.error) entry.reject(new Error(msg.error));',
                '            else entry.resolve(msg.buffer);',
                '        }',
                '        return;',
                '    }',
                '    if (msg.type === "prewarm") {',
                '        try {',
                '            if (!prewarmPromise) {',
                '                prewarmPromise = (async () => {',
                '                    const pyodide = await getPyodide();',
                '                    await pyodide.loadPackage(["numpy", "matplotlib"]);',
                '                })();',
                '            }',
                '            await prewarmPromise;',
                '            self.postMessage({ type: "prewarm-done" });',
                '        } catch (err) {',
                '            prewarmPromise = null;',
                '            self.postMessage({ type: "prewarm-error", error: err && err.message ? err.message : String(err) });',
                '        }',
                '        return;',
                '    }',
                '    if (msg.type === "run-python") {',
                '        try {',
                '            self.postMessage({ type: "status", text: "⚙️ Initializing Python & loading imported packages..." });',
                '            const pyodide = await getPyodide();',
                '',
                '            // Remove previous student files so submissions never leak across students',
                '            const prevModules = [];',
                '            for (const oldName of previousStudentFiles) {',
                '                try { pyodide.FS.unlink(oldName); } catch (unlinkErr) {}',
                '                if (oldName.endsWith(".py")) prevModules.push(oldName.slice(0, -3));',
                '            }',
                '            previousStudentFiles.clear();',
                '',
                '            const currentModules = [];',
                '            for (const f of msg.files) {',
                '                pyodide.FS.writeFile(f.name, f.content);',
                '                previousStudentFiles.add(f.name);',
                '                if (f.name.endsWith(".py")) currentModules.push(f.name.slice(0, -3));',
                '            }',
                '',
                '            await pyodide.loadPackagesFromImports(msg.code);',
                '',
                '            // Signal main thread that boot/package loading is done so the strict 15s exec timer starts now',
                '            self.postMessage({ type: "exec-start", reqId: msg.reqId });',
                '            self.postMessage({ type: "status", text: "▶️ Executing " + msg.filename + "..." });',
                '',
                '            const wrapper = [',
                '                "import sys, io, base64, builtins, importlib",',
                '                "for _m in list(_vm_evict_modules):",',
                '                "    for _k in list(sys.modules.keys()):",',
                '                "        if _k == _m or _k.startswith(_m + \\x27.\\x27):",',
                '                "            sys.modules.pop(_k, None)",',
                '                "importlib.invalidate_caches()",',
                '                "_vm_stdout, _vm_stderr = io.StringIO(), io.StringIO()",',
                '                "sys.stdout, sys.stderr = _vm_stdout, _vm_stderr",',
                '                "_vm_plots = []",',
                '                "builtins.input = lambda prompt=\\x27\\x27: \\x271\\x27",',
                '                "try:",',
                '                "    import matplotlib; matplotlib.use(\\x27Agg\\x27); import matplotlib.pyplot as plt; plt.close(\\x27all\\x27)",',
                '                "    def _vm_custom_show(*args, **kwargs):",',
                '                "        for num in plt.get_fignums():",',
                '                "            fig = plt.figure(num); buf = io.BytesIO(); fig.savefig(buf, format=\\x27png\\x27, bbox_inches=\\x27tight\\x27, dpi=120); buf.seek(0)",',
                '                "            _vm_plots.append(base64.b64encode(buf.read()).decode(\\x27ascii\\x27))",',
                '                "        plt.close(\\x27all\\x27)",',
                '                "    plt.show = _vm_custom_show",',
                '                "except ImportError:",',
                '                "    pass",',
                '                "try:",',
                '                "    exec(compile(_vm_user_code, _vm_filename, \\x27exec\\x27), {\\x27__name__\\x27: \\x27__main__\\x27, \\x27__file__\\x27: _vm_filename})",',
                '                "    if \\x27matplotlib.pyplot\\x27 in sys.modules and sys.modules[\\x27matplotlib.pyplot\\x27].get_fignums():",',
                '                "        sys.modules[\\x27matplotlib.pyplot\\x27].show()",',
                '                "except SystemExit as _vm_se:",',
                '                "    if _vm_se.code not in (None, 0):",',
                '                "        _vm_stderr.write(f\\x27SystemExit: {_vm_se.code}\\\\n\\x27)",',
                '                "except Exception:",',
                '                "    import traceback; traceback.print_exc(file=_vm_stderr)",',
                '                "finally:",',
                '                "    sys.stdout, sys.stderr = sys.__stdout__, sys.__stderr__",',
                '                "(_vm_stdout.getvalue(), _vm_stderr.getvalue(), _vm_plots)"',
                '            ].join("\\n");',
                '',
                '            pyodide.globals.set("_vm_user_code", msg.code);',
                '            pyodide.globals.set("_vm_filename", msg.filename);',
                '            pyodide.globals.set("_vm_evict_modules", pyodide.toPy(prevModules.concat(currentModules)));',
                '            const resProxy = await pyodide.runPythonAsync(wrapper);',
                '            const unpacked = resProxy.toJs();',
                '            resProxy.destroy();',
                '            self.postMessage({ type: "run-result", reqId: msg.reqId, stdout: unpacked[0], stderr: unpacked[1], plots: Array.from(unpacked[2] || []) });',
                '        } catch (err) {',
                '            self.postMessage({ type: "run-error", reqId: msg.reqId, error: err && err.message ? err.message : String(err) });',
                '        }',
                '    }',
                '};'
            ].join('\n');

            const blob = new Blob([workerBootstrap], { type: 'application/javascript' });
            const blobUrl = URL.createObjectURL(blob);
            pyWorker = new Worker(blobUrl);
            // Defer revoke so Firefox's async Worker script loader never races with immediate revocation
            setTimeout(function() { try { URL.revokeObjectURL(blobUrl); } catch (e) {} }, 5000);

            pyWorker.onerror = function(errEvt) {
                const msg = (errEvt && errEvt.message) ? errEvt.message : 'Uncaught Pyodide Web Worker error';
                terminatePyWorker(new Error(msg));
            };

            pyWorker.onmessage = async function(e) {
                const msg = e.data;
                if (msg.type === 'gm-fetch') {
                    try {
                        const buffer = await fetchCdnAssetBuffer(msg.url);
                        // Send without transfer array so Firefox Xray buffers never throw DataCloneError
                        if (pyWorker) pyWorker.postMessage({ type: 'gm-fetch-reply', fid: msg.fid, buffer: buffer });
                    } catch (err) {
                        if (pyWorker) pyWorker.postMessage({ type: 'gm-fetch-reply', fid: msg.fid, error: err.message });
                    }
                    return;
                }
                if (msg.type === 'prewarm-done') {
                    pyWorkerPrewarmed = true;
                    const runBtn = document.getElementById('vm-py-run');
                    if (runBtn) runBtn.title = 'Execute active script (Pyodide warm & ready)';
                    return;
                }
                if (msg.type === 'status') {
                    activeRunBaseStatus = msg.text;
                    updateRunningStatusText();
                    return;
                }
                if (msg.type === 'run-result' || msg.type === 'run-error') {
                    const pending = pendingWorkerCalls.get(msg.reqId);
                    if (pending) {
                        pendingWorkerCalls.delete(msg.reqId);
                        if (msg.type === 'run-error') pending.reject(new Error(msg.error));
                        else pending.resolve(msg);
                    }
                }
            };
            return pyWorker;
        })().catch(function(err) {
            pyWorkerReadyPromise = null;
            throw err;
        });

        return pyWorkerReadyPromise;
    }

    function maybePrewarmPyWorker() {
        if (prewarmStarted || pyWorkerPrewarmed) return;
        prewarmStarted = true;
        // Delay slightly so initial file rendering stays responsive
        setTimeout(function() {
            getOrCreatePyWorker(null).then(function(worker) {
                if (worker) worker.postMessage({ type: 'prewarm' });
            }).catch(function() {
                prewarmStarted = false;
            });
        }, 1200);
    }

    function probeLocalRelay() {
        return new Promise(function(resolve) {
            GM_xmlhttpRequest({
                method: 'GET',
                url: cleanUrl(LOCAL_RELAY_HEALTH_URL),
                timeout: LOCAL_RELAY_PROBE_TIMEOUT_MS,
                anonymous: true,
                onload: function(res) {
                    // Any HTTP response (200, 404, 405, etc.) confirms a local relay server is listening
                    resolve(res.status > 0);
                },
                onerror: function() { resolve(false); },
                ontimeout: function() { resolve(false); }
            });
        });
    }

    async function runViaLocalRelay(targetCodeItem, codeFiles) {
        const isListening = await probeLocalRelay();
        if (!isListening) throw new Error('Local relay offline');

        const filesDict = {};
        for (const f of codeFiles) filesDict[f.name] = f.content;

        const payload = {
            filename: targetCodeItem.name,
            name: targetCodeItem.name,
            code: targetCodeItem.content,
            script: targetCodeItem.content,
            files: filesDict
        };

        return new Promise(function(resolve, reject) {
            activeRelayRequest = GM_xmlhttpRequest({
                method: 'POST',
                url: cleanUrl(LOCAL_RELAY_URL),
                anonymous: true,
                headers: { 'Content-Type': 'application/json' },
                data: JSON.stringify(payload),
                onload: function(res) {
                    activeRelayRequest = null;
                    if (res.status >= 200 && res.status < 300) {
                        try { resolve(JSON.parse(res.responseText)); } catch (e) { resolve({ stdout: res.responseText, stderr: '', plots: [] }); }
                    } else { reject(new Error('Local Relay HTTP ' + res.status)); }
                },
                onerror: function() { activeRelayRequest = null; reject(new Error('Local relay connection error')); },
                onabort: function() { activeRelayRequest = null; reject(new Error('Execution stopped by user.')); }
            });
        });
    }

    function setRunnerDrawerVisible(visible) {
        const drawer = document.getElementById('vm-py-runner-drawer');
        const splitter = document.getElementById('vm-py-drawer-splitter');
        if (!drawer) return;
        drawer.style.display = visible ? 'flex' : 'none';
        if (splitter) splitter.style.display = visible ? 'flex' : 'none';
        if (visible && savedDrawerHeight >= 100) {
            drawer.style.height = savedDrawerHeight + 'px';
        }
    }

    function formatElapsed(ms) {
        const totalSec = Math.max(0, Math.floor(ms / 1000));
        const mins = Math.floor(totalSec / 60);
        const secs = totalSec % 60;
        return mins > 0 ? (mins + 'm ' + secs + 's') : (secs + 's');
    }

    function updateRunningStatusText() {
        const sEl = document.getElementById('vm-py-runner-status');
        if (!sEl || !activeRunBaseStatus) return;
        const elapsed = activeRunStartTime ? (' (' + formatElapsed(Date.now() - activeRunStartTime) + ')') : '';
        sEl.textContent = activeRunBaseStatus + elapsed;
    }

    function setRunningUIState(isRunning, baseStatus) {
        const stopBtn = document.getElementById('vm-py-runner-stop');
        if (stopBtn) stopBtn.style.display = isRunning ? 'inline-block' : 'none';
        if (activeRunElapsedTimer) {
            clearInterval(activeRunElapsedTimer);
            activeRunElapsedTimer = null;
        }
        if (isRunning) {
            activeRunStartTime = Date.now();
            activeRunBaseStatus = baseStatus || '▶️ Running...';
            updateRunningStatusText();
            activeRunElapsedTimer = setInterval(updateRunningStatusText, 1000);
        } else {
            activeRunStartTime = 0;
            activeRunBaseStatus = '';
        }
    }

    function stopActivePythonRun() {
        if (activeRelayRequest) {
            try { activeRelayRequest.abort(); } catch (e) {}
            activeRelayRequest = null;
        }
        if (pendingWorkerCalls.size > 0) {
            terminatePyWorker(new Error('Execution stopped by user.'));
        }
        setRunningUIState(false);
    }

    function renderRunOutput(statusEl, outEl, targetName, stdoutStr, stderrStr, plotsList, engineLabel, elapsedMs) {
        const dur = (typeof elapsedMs === 'number' && elapsedMs > 0) ? (' · ' + formatElapsed(elapsedMs)) : '';
        statusEl.textContent = '✅ Finished running ' + targetName + ' (' + engineLabel + dur + ')';
        let htmlOut = '';
        if (stdoutStr) htmlOut += '<div style="color:#e6edf3;">' + escapeHtml(stdoutStr) + '</div>';
        if (stderrStr) htmlOut += '<div style="color:#ff7b72;margin-top:6px;">' + escapeHtml(stderrStr) + '</div>';
        if (plotsList && plotsList.length) {
            htmlOut += '<div style="margin-top:10px;border-top:1px solid #30363d;padding-top:8px;color:#58a6ff;font-weight:bold;">📊 Live Matplotlib Output (' + plotsList.length + ' figure' + (plotsList.length > 1 ? 's' : '') + ' — click to zoom):</div>';
            for (const b64 of plotsList) {
                const src = String(b64).indexOf('data:image') === 0 ? b64 : ('data:image/png;base64,' + b64);
                htmlOut += '<div style="margin-top:8px;"><img class="vm-plot-img vm-zoomable-img" src="' + escapeHtml(src) + '" style="padding:4px;" /></div>';
            }
        }
        outEl.innerHTML = htmlOut || '<span style="color:#8b949e;font-style:italic;">(Finished with no console output or plots)</span>';
    }

    async function runActivePythonCode() {
        const allItems = Array.from(openTabs.values());
        const activeItem = openTabs.get(activeTabKey);
        const targetCodeItem = (activeItem && activeItem.type === 'code') ? activeItem : allItems.slice().reverse().find(function(i) { return i.type === 'code'; });

        if (!targetCodeItem) { alert('No .py code file is open!'); return; }

        // Stop any previous run before starting a new one
        if (activeRelayRequest || pendingWorkerCalls.size > 0) {
            stopActivePythonRun();
        }

        const statusEl = document.getElementById('vm-py-runner-status');
        const outEl = document.getElementById('vm-py-runner-output');
        setRunnerDrawerVisible(true);
        const runStartedAt = Date.now();
        setRunningUIState(true, '▶️ Running ' + targetCodeItem.name + '...');
        outEl.innerHTML = '<span style="color:#8b949e;">Starting execution (no time limit — click ⏹️ Stop to cancel)...</span>';

        const codeFiles = allItems.filter(function(i) { return i.type === 'code'; }).map(function(i) { return { name: i.name, content: i.content }; });

        try {
            const data = await runViaLocalRelay(targetCodeItem, codeFiles);
            setRunningUIState(false);
            const plots = data.plots || data.images || data.figures || [];
            renderRunOutput(statusEl, outEl, targetCodeItem.name, data.stdout || data.output || '', data.stderr || data.error || '', plots, 'Local Relay', Date.now() - runStartedAt);
        } catch (relayErr) {
            if (relayErr && relayErr.message === 'Execution stopped by user.') {
                setRunningUIState(false);
                statusEl.textContent = '⏹️ Stopped ' + targetCodeItem.name;
                outEl.innerHTML = '<div style="color:#d29922;">Execution stopped by user.</div>';
                return;
            }
            try {
                const worker = await getOrCreatePyWorker(statusEl);
                const reqId = ++workerReqId;
                const result = await new Promise(function(resolve, reject) {
                    pendingWorkerCalls.set(reqId, { resolve: resolve, reject: reject });
                    worker.postMessage({ type: 'run-python', reqId: reqId, filename: targetCodeItem.name, code: targetCodeItem.content, files: codeFiles });
                });
                setRunningUIState(false);
                renderRunOutput(statusEl, outEl, targetCodeItem.name, result.stdout, result.stderr, result.plots, 'Pyodide Worker', Date.now() - runStartedAt);
            } catch (workerErr) {
                setRunningUIState(false);
                const wasStopped = workerErr && workerErr.message === 'Execution stopped by user.';
                if (!wasStopped) terminatePyWorker();
                statusEl.textContent = wasStopped ? ('⏹️ Stopped ' + targetCodeItem.name) : '❌ Execution Error';
                outEl.innerHTML = '<div style="color:' + (wasStopped ? '#d29922' : '#ff7b72') + ';white-space:pre-wrap;">' + escapeHtml(workerErr.message || String(workerErr)) + '</div>';
            }
        }
    }

    // 5. Draggable Vertical Console Splitter
    function bindDrawerSplitter(overlay, splitter, drawer) {
        splitter.addEventListener('mousedown', function(e) {
            e.preventDefault();
            splitter.classList.add('dragging');
            document.body.style.cursor = 'ns-resize';
            document.body.style.userSelect = 'none';

            function onMouseMove(moveEvt) {
                const overlayRect = overlay.getBoundingClientRect();
                const minDrawerHeight = 100;
                const maxDrawerHeight = Math.max(minDrawerHeight, overlayRect.height - 180);
                const rawHeight = overlayRect.bottom - moveEvt.clientY;
                const clamped = Math.min(maxDrawerHeight, Math.max(minDrawerHeight, Math.round(rawHeight)));
                drawer.style.height = clamped + 'px';
                savedDrawerHeight = clamped;
            }

            function onMouseUp() {
                window.removeEventListener('mousemove', onMouseMove);
                window.removeEventListener('mouseup', onMouseUp);
                splitter.classList.remove('dragging');
                document.body.style.cursor = '';
                document.body.style.userSelect = '';
                if (savedDrawerHeight >= 100) gmSet(STORAGE_KEY_DRAWER_HEIGHT, savedDrawerHeight);
            }

            window.addEventListener('mousemove', onMouseMove);
            window.addEventListener('mouseup', onMouseUp);
        });
    }

    // 6. View & Tab Manager
    function setWorkspaceMessage(htmlString) {
        const workspace = document.getElementById('vm-py-workspace');
        if (workspace) workspace.innerHTML = '<div style="width:100%; display:flex; flex-direction:column; justify-content:center; align-items:center; text-align:center;">' + htmlString + '</div>';
    }

    function triggerSmoothTransition() {
        navGeneration++;
        openTabs.clear();
        activeTabKey = null;
        currentStudentName = '';
        updateStudentNameUI();
        const overlay = document.getElementById('vm-py-overlay');
        if (overlay) {
            const tabsBar = document.getElementById('vm-py-tabs'); if (tabsBar) tabsBar.innerHTML = '';
            const aiBanner = document.getElementById('vm-py-ai-banner'); if (aiBanner) aiBanner.style.display = 'none';
            setRunnerDrawerVisible(false);
            setWorkspaceMessage('<div style="color:#8b949e; font-size:15px; font-weight:bold;">⏳ Loading next student...</div><div style="font-size:12px; font-weight:normal; margin-top:8px; opacity:0.7; color:#8b949e;">Waiting for CourseLink to fetch files...</div>');
        }
    }

    function updateStarterButtonLabel() {
        const starterBtn = document.getElementById('vm-py-starter-btn');
        if (!starterBtn) return;
        const idx = buildStarterIndex(starterTemplateCode);
        if (idx.hasStarter) {
            const label = starterTemplateName ? (' (' + starterTemplateName + ')') : (' (' + idx.totalLines + 'L)');
            starterBtn.textContent = '📄 Starter' + label;
            starterBtn.classList.add('active');
            starterBtn.title = 'Instructor starter template active — click to edit or clear';
        } else {
            starterBtn.textContent = '📄 Starter';
            starterBtn.classList.remove('active');
            starterBtn.title = 'Load instructor starter_template.py to exclude starter lines from AI triage';
        }
    }

    function updateViewerUI() {
        let overlay = document.getElementById('vm-py-overlay');
        if (openTabs.size === 0 && !overlay) return;

        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'vm-py-overlay';
            overlay.innerHTML = [
                '<div id="vm-py-header">',
                '    <div id="vm-py-title-group">',
                '        <span id="vm-py-title">📦 CourseLink Submission Viewer</span>',
                '        <span id="vm-py-student-name" title="Detected student name"></span>',
                '    </div>',
                '    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">',
                '        <button id="vm-py-aicheck" class="vm-btn" title="Click to toggle detailed AI-generated code indicators & highlight flagged lines">🤖 AI Est: --</button>',
                '        <button id="vm-py-starter-btn" class="vm-btn" title="Load instructor starter_template.py to exclude starter lines from AI triage">📄 Starter</button>',
                '        <button id="vm-py-run" class="vm-btn vm-btn-run" title="Execute active script">▶️ Run .py</button>',
                '        <button id="vm-py-copy" class="vm-btn" title="Copy code">📋 Copy</button>',
                '        <button id="vm-py-loadall" class="vm-btn" title="Open all files">⚡ Load All</button>',
                '        <button id="vm-py-split" class="vm-btn" title="Split .py and .png">⚖️ Split</button>',
                '        <button id="vm-py-wrap" class="vm-btn">Wrap</button>',
                '        <button id="vm-py-clear" class="vm-btn" title="Clear">🗑️</button>',
                '        <button id="vm-py-close" style="background:#da3633;color:#fff;border:none;border-radius:4px;padding:4px 10px;cursor:pointer;font-weight:bold;">✕</button>',
                '    </div>',
                '</div>',
                '<div id="vm-py-tabs"></div>',
                '<div id="vm-py-starter-panel">',
                '    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">',
                '        <span style="color:#58a6ff;font-weight:bold;">📄 Instructor Starter Template (lines matching this template are excluded from AI triage)</span>',
                '        <div style="display:flex;gap:6px;align-items:center;">',
                '            <input id="vm-py-starter-file" type="file" accept=".py,.txt" style="display:none;" />',
                '            <button id="vm-py-starter-upload" class="vm-btn">📂 Load .py File</button>',
                '            <button id="vm-py-starter-save" class="vm-btn vm-btn-run">💾 Apply & Save</button>',
                '            <button id="vm-py-starter-clear" class="vm-btn">🗑️ Clear</button>',
                '            <button id="vm-py-starter-close" class="vm-btn">Close</button>',
                '        </div>',
                '    </div>',
                '    <textarea id="vm-py-starter-textarea" placeholder="Paste starter_template.py here or click Load .py File..."></textarea>',
                '</div>',
                '<div id="vm-py-ai-banner"></div>',
                '<div id="vm-py-workspace"></div>',
                '<div id="vm-py-drawer-splitter" title="Drag to resize console"></div>',
                '<div id="vm-py-runner-drawer">',
                '    <div id="vm-py-runner-header">',
                '        <span id="vm-py-runner-status">🐍 Python Output</span>',
                '        <div style="display:flex;gap:6px;align-items:center;">',
                '            <button id="vm-py-runner-stop" class="vm-btn vm-btn-stop" style="padding:1px 8px;" title="Stop running Python script">⏹️ Stop</button>',
                '            <button id="vm-py-runner-close" class="vm-btn" style="padding:1px 6px;">Hide Console ▾</button>',
                '        </div>',
                '    </div>',
                '    <div id="vm-py-runner-output"></div>',
                '</div>'
            ].join('\n');
            document.body.appendChild(overlay);

            // CSP-safe delegated zoom handler for both student images and Matplotlib output plots
            overlay.addEventListener('click', function(e) {
                if (e.target && e.target.classList && e.target.classList.contains('vm-zoomable-img')) {
                    e.target.classList.toggle('vm-zoomed');
                }
            });

            document.getElementById('vm-py-close').onclick = function() { overlay.remove(); };
            document.getElementById('vm-py-clear').onclick = function() { openTabs.clear(); activeTabKey = null; overlay.remove(); };
            document.getElementById('vm-py-wrap').onclick = function(e) { document.getElementById('vm-py-workspace').classList.toggle('vm-wrap'); e.target.classList.toggle('active'); };
            document.getElementById('vm-py-split').onclick = function(e) { splitMode = !splitMode; e.target.classList.toggle('active', splitMode); updateViewerUI(); };
            document.getElementById('vm-py-loadall').onclick = function() { loadAllStudentFiles(); };
            document.getElementById('vm-py-run').onclick = function() { runActivePythonCode(); };
            document.getElementById('vm-py-runner-stop').onclick = function() { stopActivePythonRun(); };
            document.getElementById('vm-py-runner-close').onclick = function() { setRunnerDrawerVisible(false); };
            document.getElementById('vm-py-aicheck').onclick = function() { showAiPanel = !showAiPanel; updateViewerUI(); };
            document.getElementById('vm-py-copy').onclick = function(e) {
                const item = openTabs.get(activeTabKey) || Array.from(openTabs.values()).find(function(i) { return i.type === 'code'; });
                if (item && item.type === 'code') { navigator.clipboard.writeText(item.content); e.target.textContent = '✅ Copied!'; setTimeout(function() { e.target.textContent = '📋 Copy'; }, 1200); }
            };

            // Starter template controls
            const starterPanel = document.getElementById('vm-py-starter-panel');
            const starterTextarea = document.getElementById('vm-py-starter-textarea');
            const starterFileInput = document.getElementById('vm-py-starter-file');
            starterTextarea.value = starterTemplateCode;

            document.getElementById('vm-py-starter-btn').onclick = function() {
                const isOpen = starterPanel.style.display === 'flex';
                starterPanel.style.display = isOpen ? 'none' : 'flex';
                if (!isOpen) starterTextarea.value = starterTemplateCode;
            };
            document.getElementById('vm-py-starter-close').onclick = function() {
                starterPanel.style.display = 'none';
            };
            document.getElementById('vm-py-starter-upload').onclick = function() {
                starterFileInput.value = '';
                starterFileInput.click();
            };
            starterFileInput.onchange = function(e) {
                const file = e.target.files && e.target.files[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = function() {
                    starterTemplateCode = String(reader.result || '');
                    starterTemplateName = file.name;
                    starterTextarea.value = starterTemplateCode;
                    gmSet(STORAGE_KEY_STARTER, starterTemplateCode);
                    gmSet(STORAGE_KEY_STARTER_NAME, starterTemplateName);
                    updateStarterButtonLabel();
                    reanalyzeAllOpenCodeTabs();
                };
                reader.readAsText(file, 'UTF-8');
            };
            document.getElementById('vm-py-starter-save').onclick = function() {
                starterTemplateCode = starterTextarea.value || '';
                if (!starterTemplateCode.trim()) starterTemplateName = '';
                gmSet(STORAGE_KEY_STARTER, starterTemplateCode);
                gmSet(STORAGE_KEY_STARTER_NAME, starterTemplateName);
                starterPanel.style.display = 'none';
                updateStarterButtonLabel();
                reanalyzeAllOpenCodeTabs();
            };
            document.getElementById('vm-py-starter-clear').onclick = function() {
                starterTemplateCode = '';
                starterTemplateName = '';
                starterTextarea.value = '';
                gmSet(STORAGE_KEY_STARTER, '');
                gmSet(STORAGE_KEY_STARTER_NAME, '');
                updateStarterButtonLabel();
                reanalyzeAllOpenCodeTabs();
            };

            bindDrawerSplitter(
                overlay,
                document.getElementById('vm-py-drawer-splitter'),
                document.getElementById('vm-py-runner-drawer')
            );

            updateStarterButtonLabel();
            updateStudentNameUI();
            trackDividerSlider();
        }

        updateStudentNameUI();
        if (openTabs.size === 0) return;

        const tabsBar = document.getElementById('vm-py-tabs');
        tabsBar.innerHTML = '';
        for (const [key, item] of openTabs.entries()) {
            const tab = document.createElement('div');
            tab.className = 'vm-tab' + (key === activeTabKey ? ' active' : '');
            const icon = item.type === 'image' ? '🖼️' : '🐍';
            const aiDot = (item.type === 'code' && item.aiReport) ? ' <span style="color:' + item.aiReport.color + ';font-size:10.5px;font-weight:bold;">(' + item.aiReport.score + '%)</span>' : '';
            tab.innerHTML = '<span>' + icon + ' ' + escapeHtml(item.name) + aiDot + '</span><span class="vm-tab-close" title="Close tab">✕</span>';
            tab.onclick = function(e) {
                if (e.target.classList.contains('vm-tab-close')) {
                    e.stopPropagation(); openTabs.delete(key);
                    if (activeTabKey === key) activeTabKey = Array.from(openTabs.keys()).pop() || null;
                    if (openTabs.size === 0) { const existing = document.getElementById('vm-py-overlay'); if (existing) existing.remove(); }
                    else updateViewerUI();
                } else {
                    activeTabKey = key; updateViewerUI();
                }
            };
            tabsBar.appendChild(tab);
        }

        const allItems = Array.from(openTabs.values());
        const activeItem = openTabs.get(activeTabKey) || allItems[0];
        const inspectedCodeItem = (activeItem && activeItem.type === 'code') ? activeItem : allItems.slice().reverse().find(function(i) { return i.type === 'code'; });

        const aiBtn = document.getElementById('vm-py-aicheck');
        const aiBanner = document.getElementById('vm-py-ai-banner');
        if (inspectedCodeItem && inspectedCodeItem.aiReport) {
            const rep = inspectedCodeItem.aiReport;
            aiBtn.style.display = 'inline-block';
            aiBtn.textContent = '🤖 AI Est: ' + rep.score + '% (' + rep.label + ')';
            aiBtn.style.borderColor = rep.color; aiBtn.style.color = rep.color;

            if (showAiPanel) {
                aiBanner.style.display = 'flex';
                const starterNote = rep.starterActive
                    ? ' · Starter diff ignored ' + rep.starterExcludedLines + ' line' + (rep.starterExcludedLines === 1 ? '' : 's')
                    : '';
                const reasonsList = rep.reasons.length > 0
                    ? '<ul class="vm-ai-signal-list">' + rep.reasons.map(function(r) { return '<li>' + r + '</li>'; }).join('') + '</ul>'
                    : '<div style="color:#8b949e;">No strong LLM stylistic fingerprints detected in <b>' + escapeHtml(inspectedCodeItem.name) + '</b>.</div>';
                aiBanner.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;"><span style="color:' + rep.color + ';font-weight:bold;">🤖 Heuristic AI Analysis for ' + escapeHtml(inspectedCodeItem.name) + ': ' + rep.score + '% (' + rep.label + ' Likelihood)</span><span style="color:#8b949e;font-size:11px;">Flagged lines highlighted in gold' + starterNote + ' · Triage only</span></div>' + reasonsList;
            } else { aiBanner.style.display = 'none'; }
        } else {
            aiBtn.style.display = 'none'; aiBanner.style.display = 'none';
        }

        const workspace = document.getElementById('vm-py-workspace');
        if (splitMode && openTabs.size >= 2) {
            let leftItem, rightItem;
            if (activeItem && activeItem.type === 'code') {
                leftItem = activeItem;
                rightItem = allItems.slice().reverse().find(function(i) { return i.type === 'image' && i !== leftItem; }) || allItems.find(function(i) { return i !== leftItem; });
            } else if (activeItem && activeItem.type === 'image') {
                rightItem = activeItem;
                leftItem = allItems.slice().reverse().find(function(i) { return i.type === 'code' && i !== rightItem; }) || allItems.find(function(i) { return i !== rightItem; });
            } else {
                leftItem = allItems.slice().reverse().find(function(i) { return i.type === 'code'; }) || allItems[0];
                rightItem = allItems.slice().reverse().find(function(i) { return i.type === 'image' && i !== leftItem; }) || allItems.find(function(i) { return i !== leftItem; });
            }
            workspace.innerHTML = '<div class="vm-pane">' + renderItemHtml(leftItem) + '</div><div class="vm-pane">' + renderItemHtml(rightItem) + '</div>';
        } else if (activeItem) {
            workspace.innerHTML = '<div class="vm-pane">' + renderItemHtml(activeItem) + '</div>';
        }
    }

    // 7. Data Fetching
    function fetchAndRenderDirect(fileId, rawHref, displayTitle, ext, expectedGen) {
        const gen = (typeof expectedGen === 'number') ? expectedGen : navGeneration;
        const fullUrl = new URL(rawHref, window.location.origin).href;
        const cleanExt = String(ext || '').toLowerCase().replace(/^\./, '');
        const tabTitle = displayTitle.toLowerCase().endsWith('.' + cleanExt) ? displayTitle : (displayTitle + '.' + cleanExt);

        if (openTabs.has(fileId)) {
            activeTabKey = fileId; updateViewerUI(); return Promise.resolve();
        }

        return new Promise(function(resolve, reject) {
            GM_xmlhttpRequest({
                method: 'GET', url: fullUrl, responseType: 'blob', anonymous: false,
                onload: function(response) {
                    if (gen !== navGeneration) return resolve();
                    if (response.status < 200 || response.status >= 400) return reject(new Error('HTTP ' + response.status));
                    const blob = response.response;
                    const isImage = String(blob.type || '').toLowerCase().indexOf('image/') === 0 || /^(png|jpe?g|gif|svg|webp|bmp)$/i.test(cleanExt);
                    const reader = new FileReader();
                    reader.onloadend = function() {
                        if (gen !== navGeneration) return resolve();
                        const contentStr = reader.result;
                        const aiReport = (!isImage && cleanExt === 'py') ? analyzePythonForAI(contentStr, starterTemplateCode) : null;
                        openTabs.set(fileId, { name: tabTitle, type: isImage ? 'image' : 'code', content: contentStr, url: fullUrl, aiReport: aiReport });
                        activeTabKey = fileId;
                        updateViewerUI();
                        if (!isImage && cleanExt === 'py') maybePrewarmPyWorker();
                        resolve();
                    };
                    if (isImage) reader.readAsDataURL(blob); else reader.readAsText(blob, 'UTF-8');
                },
                onerror: reject
            });
        });
    }

    async function loadAllStudentFiles(expectedGen) {
        const gen = (typeof expectedGen === 'number') ? expectedGen : navGeneration;
        const scanned = queryShadowMulti({
            menuItems: 'd2l-menu-item[data-href][data-key]',
            itemContents: 'd2l-list-item-content[file-id]'
        });

        const contentByFileId = new Map();
        for (const el of scanned.itemContents) {
            const fid = el.getAttribute('file-id');
            if (fid && !contentByFileId.has(fid)) contentByFileId.set(fid, el);
        }

        for (const menuEl of scanned.menuItems) {
            if (gen !== navGeneration) return;
            const fileId = menuEl.getAttribute('data-key');
            const href = menuEl.getAttribute('data-href');
            const ext = String(menuEl.getAttribute('data-extension') || '').toUpperCase();
            if (!fileId || !href) continue;
            const contentEl = contentByFileId.get(fileId);
            const linkNode = contentEl ? contentEl.querySelector('a.truncate, a') : null;
            const title = linkNode ? linkNode.textContent.trim() : ('file_' + fileId);
            if (/^(PY|PNG|JPE?G|GIF|SVG|TXT|CSV|MD)$/i.test(ext)) {
                try { await fetchAndRenderDirect(fileId, href, title, ext, gen); } catch (e) {}
            }
        }
    }

    // 8. Student Name Extraction & Single-Pass Navigation / Attachment Binding
    function cleanStudentName(raw) {
        let name = String(raw || '').replace(/\s+/g, ' ').trim();
        if (!name) return '';
        name = name.replace(/^(?:Evaluate\s+Submission\s*[-–—:]\s*|Submission\s+for\s+|User\s*:\s*|Student\s*:\s*|Learner\s*:\s*)/i, '').trim();
        // Reject obvious non-name UI labels
        if (name.length < 2 || name.length > 80) return '';
        if (/^(?:next|previous|back|close|evaluate|submissions?|assignments?|dropbox|courselink|loading)\b/i.test(name)) return '';
        return name;
    }

    function extractStudentNameFromScanned(nameNodes) {
        for (let i = 0; i < nameNodes.length; i++) {
            const el = nameNodes[i];
            if (!el) continue;
            // Check common Brightspace custom element attributes first
            const attrName = el.getAttribute && (el.getAttribute('user-name') || el.getAttribute('learner-name') || el.getAttribute('student-name') || el.getAttribute('display-name'));
            const cleanedAttr = cleanStudentName(attrName);
            if (cleanedAttr) return cleanedAttr;

            // Check direct textContent (preferring elements with concise text)
            const txt = cleanStudentName(el.textContent);
            if (txt) return txt;
        }
        return '';
    }

    function updateStudentNameUI() {
        const badge = document.getElementById('vm-py-student-name');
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

    function pollSubmissionPage() {
        const scanned = queryShadowMulti({
            menuItems: 'd2l-menu-item[data-key]',
            navButtons: 'button[aria-label*="Next Student"], button[aria-label*="Previous Student"], d2l-icon[icon="tier1:chevron-right"], d2l-icon[icon="tier1:chevron-left"]',
            itemContents: 'd2l-list-item-content[file-id]',
            studentNameNodes: [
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
            ].join(', ')
        });

        const detectedName = extractStudentNameFromScanned(scanned.studentNameNodes);
        if (detectedName && detectedName !== currentStudentName) {
            currentStudentName = detectedName;
            updateStudentNameUI();
        }

        const currentSignature = scanned.menuItems.map(function(el) { return el.getAttribute('data-key'); }).sort().join(',');

        // If the grader just clicked Next/Prev Student, wait until CourseLink actually swaps out the old file keys
        if (awaitingTransitionFromSignature !== null) {
            if (currentSignature !== awaitingTransitionFromSignature) {
                awaitingTransitionFromSignature = null;
                lastStudentSignature = currentSignature;
                const gen = navGeneration;
                setTimeout(function() {
                    if (gen !== navGeneration) return;
                    loadAllStudentFiles(gen).then(function() {
                        if (gen !== navGeneration) return;
                        const overlay = document.getElementById('vm-py-overlay');
                        if (overlay && openTabs.size === 0) setWorkspaceMessage('<div style="color:#6e7681; font-size:14px;">No .py or .png files found in this submission.</div>');
                    });
                }, 250);
            }
        } else if (lastStudentSignature !== null && currentSignature !== lastStudentSignature) {
            lastStudentSignature = currentSignature;
            if (openTabs.size > 0 && document.getElementById('vm-py-overlay')) triggerSmoothTransition();
            const gen = navGeneration;
            setTimeout(function() {
                if (gen !== navGeneration) return;
                loadAllStudentFiles(gen).then(function() {
                    if (gen !== navGeneration) return;
                    const overlay = document.getElementById('vm-py-overlay');
                    if (overlay && openTabs.size === 0) setWorkspaceMessage('<div style="color:#6e7681; font-size:14px;">No .py or .png files found in this submission.</div>');
                });
            }, 300);
        } else if (lastStudentSignature === null && currentSignature !== '') {
            lastStudentSignature = currentSignature;
            if (document.getElementById('vm-py-overlay')) {
                const gen = navGeneration;
                setTimeout(function() {
                    if (gen !== navGeneration) return;
                    loadAllStudentFiles(gen).then(function() {
                        if (gen !== navGeneration) return;
                        if (document.getElementById('vm-py-overlay') && openTabs.size === 0) setWorkspaceMessage('<div style="color:#6e7681; font-size:14px;">No .py or .png files found in this submission.</div>');
                    });
                }, 300);
            }
        }

        scanned.navButtons.forEach(function(btn) {
            const clickable = btn.closest('button, a, d2l-button-icon') || btn;
            if (!clickable.dataset.vmNavBound) {
                clickable.dataset.vmNavBound = 'true';
                clickable.addEventListener('click', function() {
                    awaitingTransitionFromSignature = lastStudentSignature;
                    triggerSmoothTransition();
                }, { passive: true });
            }
        });

        const menuByFileId = new Map();
        for (const m of scanned.menuItems) {
            const k = m.getAttribute('data-key');
            if (k && m.hasAttribute('data-href') && !menuByFileId.has(k)) menuByFileId.set(k, m);
        }

        scanned.itemContents.forEach(function(itemEl) {
            if (itemEl.dataset.vmBound) return;
            const fileId = itemEl.getAttribute('file-id');
            const downloadMenuEl = menuByFileId.get(fileId);
            if (!fileId || !downloadMenuEl) return;
            itemEl.dataset.vmBound = 'true';

            const dataHref = downloadMenuEl.getAttribute('data-href');
            const dataExt = String(downloadMenuEl.getAttribute('data-extension') || '').trim();
            const linkNode = itemEl.querySelector('a.truncate, a');
            const title = linkNode ? linkNode.textContent.trim() : ('file_' + fileId);

            const clickTarget = itemEl.closest('.d2l-submission-attachment-list-item-flexbox') || itemEl;
            clickTarget.addEventListener('click', function() { fetchAndRenderDirect(fileId, dataHref, title, dataExt); });

            const propList = itemEl.querySelector('d2l-object-property-list');
            if (propList && propList.parentElement && !propList.parentElement.querySelector('.vm-quick-view-btn')) {
                const badge = document.createElement('button');
                badge.className = 'vm-quick-view-btn';
                badge.textContent = (/^(png|jpe?g|gif|svg)$/i.test(dataExt) ? '🖼️' : '🐍') + ' View';
                badge.style.cssText = 'margin-left:8px; padding:1px 7px; background:#0f172a; color:#38bdf8; border:1px solid #38bdf8; border-radius:4px; cursor:pointer; font-size:11px; font-weight:bold;';
                badge.onclick = function(e) { e.preventDefault(); e.stopPropagation(); fetchAndRenderDirect(fileId, dataHref, title, dataExt); };
                propList.parentElement.appendChild(badge);
            }
        });
    }

    setInterval(pollSubmissionPage, 600);
})();
