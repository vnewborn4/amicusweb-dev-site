/**
 * Copyright (c) 2026 Amicus Web Assistant™ — a WebDaaS™ system. All Rights Reserved.
 *
 * WebDaaS™ Subnet-Gated UI Annotations & Notes Tracking Overlay (Q-Hub Style)
 *
 * Security Guarantee:
 * - First probes `GET /api/v1/annotations/status`.
 * - If HTTP 403, network failure, or `!allowed`, exits silently with ZERO DOM injection.
 * - Floating pill is anchored bottom-left (`left: 24px; bottom: 24px`) so it never
 *   collides with the bottom-right "✨ Ask AI" sidecar button.
 */
(function initWebDaaSAnnotations() {
  'use strict';

  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (document.getElementById('webdaas-annotations-root')) return;

  const API_BASE = '/api/v1/annotations';
  const HOST_ID = 'webdaas-annotations-root';
  const HIGHLIGHT_ID = 'webdaas-annotations-picker-highlight';

  async function bootstrap() {
    let statusRes;
    try {
      statusRes = await fetch(`${API_BASE}/status`, {
        method: 'GET',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
    } catch {
      return; // Silent exit, zero DOM injection
    }

    if (!statusRes || !statusRes.ok) {
      return; // HTTP 403 or unavailable -> zero DOM injection
    }

    let statusData;
    try {
      statusData = await statusRes.json();
    } catch {
      return;
    }

    if (!statusData || statusData.allowed !== true) {
      return; // Explicitly not allowed -> zero DOM injection
    }

    mountOverlay();
  }

  function currentPageUrl() {
    return `${window.location.pathname}${window.location.search || ''}` || '/';
  }

  function escapeCssIdent(value) {
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
      return CSS.escape(value);
    }
    return String(value).replace(/([^\w-])/g, '\\$1');
  }

  function buildCssSelector(el) {
    if (!el || el.nodeType !== 1) return 'body';
    if (el.id) {
      return `#${escapeCssIdent(el.id)}`;
    }
    const testId = el.getAttribute('data-testid');
    if (testId) {
      return `[data-testid="${testId.replace(/"/g, '\\"')}"]`;
    }

    const segments = [];
    let node = el;
    let depth = 0;

    while (node && node.nodeType === 1 && depth < 5) {
      const tag = node.tagName.toLowerCase();
      if (tag === 'html' || tag === 'body') {
        segments.unshift(tag);
        break;
      }

      if (node.id) {
        segments.unshift(`#${escapeCssIdent(node.id)}`);
        break;
      }

      let segment = tag;
      const classes = Array.from(node.classList || [])
        .filter((cls) => cls && !cls.startsWith('webdaas-') && cls.length <= 32)
        .slice(0, 2);
      if (classes.length > 0) {
        segment += `.${classes.map(escapeCssIdent).join('.')}`;
      }

      const parent = node.parentElement;
      if (parent) {
        const sameTagSiblings = Array.from(parent.children).filter(
          (child) => child.tagName === node.tagName
        );
        if (sameTagSiblings.length > 1) {
          const index = sameTagSiblings.indexOf(node) + 1;
          segment += `:nth-of-type(${index})`;
        }
      }

      segments.unshift(segment);
      node = parent;
      depth += 1;
    }

    return segments.join(' > ') || 'body';
  }

  function mountOverlay() {
    const state = {
      open: false,
      picking: false,
      filterCurrentPage: true,
      annotations: [],
      loading: false,
      draftSelector: '',
      showForm: false,
      error: '',
    };

    const host = document.createElement('div');
    host.id = HOST_ID;
    host.setAttribute('data-webdaas-overlay', 'true');
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial;
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        color: #1b1b1b;
      }
      * { box-sizing: border-box; }
      .pill {
        position: fixed;
        left: 24px;
        bottom: 24px;
        z-index: 2147483640;
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 10px 16px;
        border-radius: 999px;
        border: 1px solid #00644c;
        background: #00644c;
        color: #ffffff;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        box-shadow: 0 6px 20px rgba(0, 100, 76, 0.28);
        transition: background 0.15s ease, transform 0.15s ease;
      }
      .pill:hover {
        background: #003226;
        transform: translateY(-1px);
      }
      .panel {
        position: fixed;
        left: 24px;
        bottom: 76px;
        width: min(390px, calc(100vw - 48px));
        max-height: min(640px, calc(100vh - 110px));
        z-index: 2147483641;
        background: #ffffff;
        color: #1b1b1b;
        border: 1px solid #e1e3e7;
        border-radius: 16px;
        box-shadow: 0 12px 36px rgba(0, 0, 0, 0.18), 0 4px 20px #f2f7f6;
        display: none;
        flex-direction: column;
        overflow: hidden;
      }
      .panel.visible { display: flex; }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 16px;
        background: #f7f7f7;
        border-bottom: 1px solid #e1e3e7;
      }
      .title-group {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 14px;
        font-weight: 700;
        color: #1b1b1b;
      }
      .badge {
        background: #e6f6f1;
        color: #00644c;
        border: 1px solid #b5e4d6;
        border-radius: 999px;
        padding: 2px 8px;
        font-size: 11px;
        font-weight: 700;
      }
      .header-actions {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .btn {
        border-radius: 8px;
        padding: 6px 11px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        border: 1px solid #e1e3e7;
        background: #ffffff;
        color: #1b1b1b;
        transition: background 0.15s ease;
      }
      .btn:hover { background: #f3f4f6; }
      .btn-primary {
        background: #00644c;
        border-color: #00644c;
        color: #ffffff;
      }
      .btn-primary:hover { background: #003226; }
      .btn-soft {
        background: #f5fffc;
        border: 1px solid #00644c;
        color: #00644c;
      }
      .btn-soft:hover { background: #e6f6f1; }
      .btn-danger {
        background: #fff5f5;
        border: 1px solid #fca5a5;
        color: #b91c1c;
      }
      .btn-danger:hover { background: #fee2e2; }
      .btn-close {
        padding: 4px 8px;
        font-size: 15px;
        line-height: 1;
      }
      .toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 8px 16px;
        border-bottom: 1px solid #e1e3e7;
        background: #ffffff;
        font-size: 12px;
      }
      .tabs {
        display: inline-flex;
        background: #f3f4f6;
        border-radius: 8px;
        padding: 2px;
        gap: 2px;
      }
      .tab {
        border: none;
        background: transparent;
        padding: 4px 10px;
        border-radius: 6px;
        font-size: 11px;
        font-weight: 600;
        color: #4b5563;
        cursor: pointer;
      }
      .tab.active {
        background: #ffffff;
        color: #00644c;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
      }
      .body {
        padding: 12px 16px;
        overflow-y: auto;
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .picker-banner {
        display: none;
        padding: 10px 14px;
        background: #1b1b1b;
        color: #00c798;
        font-size: 12px;
        font-weight: 600;
        align-items: center;
        justify-content: space-between;
      }
      .picker-banner.visible { display: flex; }
      .form {
        display: none;
        flex-direction: column;
        gap: 8px;
        padding: 12px;
        border: 1px solid #b5e4d6;
        background: #f5fffc;
        border-radius: 12px;
      }
      .form.visible { display: flex; }
      .field-label {
        font-size: 11px;
        font-weight: 600;
        color: #374151;
        margin-bottom: 2px;
        display: block;
      }
      .input, .select, .textarea {
        width: 100%;
        padding: 7px 10px;
        border: 1px solid #d1d5db;
        border-radius: 8px;
        font-size: 12px;
        font-family: inherit;
        background: #ffffff;
        color: #1b1b1b;
      }
      .input.mono {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 11px;
      }
      .textarea {
        min-height: 70px;
        resize: vertical;
      }
      .form-footer {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        margin-top: 4px;
      }
      .card {
        border: 1px solid #e1e3e7;
        border-radius: 12px;
        padding: 12px;
        background: #ffffff;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .card-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .prio {
        font-size: 10px;
        font-weight: 700;
        text-transform: uppercase;
        padding: 2px 7px;
        border-radius: 999px;
      }
      .prio-low { background: #f3f4f6; color: #374151; }
      .prio-medium { background: #fef3c7; color: #92400e; }
      .prio-high { background: #ffedd5; color: #9a3412; }
      .prio-critical { background: #fee2e2; color: #991b1b; }
      .selector-chip {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 11px;
        background: #f3f4f6;
        color: #1f2937;
        padding: 3px 7px;
        border-radius: 6px;
        border: none;
        cursor: pointer;
        text-align: left;
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .selector-chip:hover { background: #e5e7eb; }
      .note-text {
        font-size: 13px;
        line-height: 1.45;
        color: #1b1b1b;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .meta {
        font-size: 11px;
        color: #6b7280;
        display: flex;
        justify-content: space-between;
        gap: 8px;
      }
      .card-actions {
        display: flex;
        gap: 8px;
        margin-top: 2px;
      }
      .empty {
        text-align: center;
        padding: 24px 12px;
        font-size: 12px;
        color: #6b7280;
      }
      .error {
        padding: 8px 10px;
        border-radius: 8px;
        background: #fee2e2;
        color: #991b1b;
        font-size: 12px;
        display: none;
      }
      .error.visible { display: block; }
    `;
    shadow.appendChild(style);

    // Floating bottom-left pill
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'pill';
    pill.textContent = '📌 Notes (0)';
    shadow.appendChild(pill);

    // Side panel
    const panel = document.createElement('section');
    panel.className = 'panel';
    panel.setAttribute('aria-label', 'WebDaaS UI Annotations Panel');

    // Header
    const header = document.createElement('div');
    header.className = 'header';
    const titleGroup = document.createElement('div');
    titleGroup.className = 'title-group';
    const titleText = document.createElement('span');
    titleText.textContent = '📌 UI Notes';
    const countBadge = document.createElement('span');
    countBadge.className = 'badge';
    countBadge.textContent = '0 open';
    titleGroup.appendChild(titleText);
    titleGroup.appendChild(countBadge);

    const headerActions = document.createElement('div');
    headerActions.className = 'header-actions';
    const pinBtn = document.createElement('button');
    pinBtn.type = 'button';
    pinBtn.className = 'btn btn-primary';
    pinBtn.textContent = 'Pin Element';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn btn-close';
    closeBtn.setAttribute('aria-label', 'Close panel');
    closeBtn.textContent = '×';
    headerActions.appendChild(pinBtn);
    headerActions.appendChild(closeBtn);

    header.appendChild(titleGroup);
    header.appendChild(headerActions);
    panel.appendChild(header);

    // Picker banner
    const pickerBanner = document.createElement('div');
    pickerBanner.className = 'picker-banner';
    const pickerMsg = document.createElement('span');
    pickerMsg.textContent = 'Click any element on the page to pin a note (Esc to cancel)';
    const cancelPickBtn = document.createElement('button');
    cancelPickBtn.type = 'button';
    cancelPickBtn.className = 'btn';
    cancelPickBtn.textContent = 'Cancel';
    pickerBanner.appendChild(pickerMsg);
    pickerBanner.appendChild(cancelPickBtn);
    panel.appendChild(pickerBanner);

    // Toolbar
    const toolbar = document.createElement('div');
    toolbar.className = 'toolbar';
    const tabs = document.createElement('div');
    tabs.className = 'tabs';
    const tabCurrent = document.createElement('button');
    tabCurrent.type = 'button';
    tabCurrent.className = 'tab active';
    tabCurrent.textContent = 'This Page';
    const tabAll = document.createElement('button');
    tabAll.type = 'button';
    tabAll.className = 'tab';
    tabAll.textContent = 'All Pages';
    tabs.appendChild(tabCurrent);
    tabs.appendChild(tabAll);

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'btn';
    refreshBtn.textContent = 'Refresh';
    toolbar.appendChild(tabs);
    toolbar.appendChild(refreshBtn);
    panel.appendChild(toolbar);

    // Body
    const body = document.createElement('div');
    body.className = 'body';

    const errorBox = document.createElement('div');
    errorBox.className = 'error';
    body.appendChild(errorBox);

    // Create annotation form
    const form = document.createElement('form');
    form.className = 'form';

    const selLabel = document.createElement('label');
    selLabel.className = 'field-label';
    selLabel.textContent = 'Target CSS Selector';
    const selInput = document.createElement('input');
    selInput.type = 'text';
    selInput.className = 'input mono';
    selInput.placeholder = 'e.g. #hero-cta or main > button';
    selInput.required = true;

    const prioLabel = document.createElement('label');
    prioLabel.className = 'field-label';
    prioLabel.textContent = 'Priority';
    const prioSelect = document.createElement('select');
    prioSelect.className = 'select';
    for (const p of ['low', 'medium', 'high', 'critical']) {
      const opt = document.createElement('option');
      opt.value = p;
      opt.textContent = p.charAt(0).toUpperCase() + p.slice(1);
      if (p === 'medium') opt.selected = true;
      prioSelect.appendChild(opt);
    }

    const noteLabel = document.createElement('label');
    noteLabel.className = 'field-label';
    noteLabel.textContent = 'Note / Requested Change';
    const noteInput = document.createElement('textarea');
    noteInput.className = 'textarea';
    noteInput.placeholder = 'Describe the fix or feedback...';
    noteInput.required = true;

    const formFooter = document.createElement('div');
    formFooter.className = 'form-footer';
    const cancelFormBtn = document.createElement('button');
    cancelFormBtn.type = 'button';
    cancelFormBtn.className = 'btn';
    cancelFormBtn.textContent = 'Cancel';
    const submitFormBtn = document.createElement('button');
    submitFormBtn.type = 'submit';
    submitFormBtn.className = 'btn btn-primary';
    submitFormBtn.textContent = 'Save Note';
    formFooter.appendChild(cancelFormBtn);
    formFooter.appendChild(submitFormBtn);

    form.appendChild(selLabel);
    form.appendChild(selInput);
    form.appendChild(prioLabel);
    form.appendChild(prioSelect);
    form.appendChild(noteLabel);
    form.appendChild(noteInput);
    form.appendChild(formFooter);
    body.appendChild(form);

    // List container
    const listEl = document.createElement('div');
    listEl.style.display = 'flex';
    listEl.style.flexDirection = 'column';
    listEl.style.gap = '10px';
    body.appendChild(listEl);

    panel.appendChild(body);
    shadow.appendChild(panel);
    document.body.appendChild(host);

    // Highlight box for element picker (added only while picking)
    let highlightBox = null;

    function showError(msg) {
      state.error = msg || '';
      errorBox.textContent = state.error;
      errorBox.classList.toggle('visible', Boolean(state.error));
    }

    function updateCounts() {
      const count = state.annotations.length;
      pill.textContent = `📌 Notes (${count})`;
      countBadge.textContent = `${count} open`;
    }

    function highlightTargetOnPage(selector) {
      try {
        const el = document.querySelector(selector);
        if (!el) return;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const prevOutline = el.style.outline;
        const prevOffset = el.style.outlineOffset;
        el.style.outline = '3px solid #00c798';
        el.style.outlineOffset = '2px';
        window.setTimeout(() => {
          el.style.outline = prevOutline;
          el.style.outlineOffset = prevOffset;
        }, 1800);
      } catch {
        // Ignore invalid selector
      }
    }

    function renderList() {
      updateCounts();
      listEl.replaceChildren();

      if (state.loading) {
        const loadingEl = document.createElement('div');
        loadingEl.className = 'empty';
        loadingEl.textContent = 'Loading annotations...';
        listEl.appendChild(loadingEl);
        return;
      }

      if (!state.annotations.length) {
        const emptyEl = document.createElement('div');
        emptyEl.className = 'empty';
        emptyEl.textContent = 'No open notes here. Click "Pin Element" to add one.';
        listEl.appendChild(emptyEl);
        return;
      }

      for (const item of state.annotations) {
        const card = document.createElement('article');
        card.className = 'card';

        const top = document.createElement('div');
        top.className = 'card-top';

        const prio = document.createElement('span');
        const pVal = ['low', 'medium', 'high', 'critical'].includes(item.priority)
          ? item.priority
          : 'medium';
        prio.className = `prio prio-${pVal}`;
        prio.textContent = pVal;

        const selectorChip = document.createElement('button');
        selectorChip.type = 'button';
        selectorChip.className = 'selector-chip';
        selectorChip.title = `Locate ${item.selector}`;
        selectorChip.textContent = item.selector || 'body';
        selectorChip.addEventListener('click', () => highlightTargetOnPage(item.selector));

        top.appendChild(selectorChip);
        top.appendChild(prio);

        const noteText = document.createElement('div');
        noteText.className = 'note-text';
        noteText.textContent = item.note || '';

        const meta = document.createElement('div');
        meta.className = 'meta';
        const pageSpan = document.createElement('span');
        pageSpan.textContent = item.pageUrl || '/';
        const timeSpan = document.createElement('span');
        timeSpan.textContent = item.createdAt
          ? new Date(item.createdAt).toLocaleString()
          : '';
        meta.appendChild(pageSpan);
        meta.appendChild(timeSpan);

        const actions = document.createElement('div');
        actions.className = 'card-actions';

        const resolveBtn = document.createElement('button');
        resolveBtn.type = 'button';
        resolveBtn.className = 'btn btn-soft';
        resolveBtn.textContent = 'Resolve';
        resolveBtn.addEventListener('click', () => handleResolve(item.id));

        const rejectBtn = document.createElement('button');
        rejectBtn.type = 'button';
        rejectBtn.className = 'btn btn-danger';
        rejectBtn.textContent = 'Reject';
        rejectBtn.addEventListener('click', () => handleReject(item.id));

        actions.appendChild(resolveBtn);
        actions.appendChild(rejectBtn);

        card.appendChild(top);
        card.appendChild(noteText);
        card.appendChild(meta);
        card.appendChild(actions);
        listEl.appendChild(card);
      }
    }

    async function loadAnnotations() {
      state.loading = true;
      showError('');
      renderList();
      try {
        const params = new URLSearchParams({ status: 'open' });
        if (state.filterCurrentPage) {
          params.set('pageUrl', currentPageUrl());
        }
        const res = await fetch(`${API_BASE}?${params.toString()}`, {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = await res.json();
        state.annotations = Array.isArray(data)
          ? data
          : Array.isArray(data?.annotations)
            ? data.annotations
            : [];
      } catch (err) {
        showError(`Could not load annotations (${err.message}).`);
      } finally {
        state.loading = false;
        renderList();
      }
    }

    async function handleResolve(id) {
      showError('');
      try {
        const res = await fetch(`${API_BASE}/${encodeURIComponent(id)}/resolve`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ resolutionNote: 'Resolved from UI overlay', resolvedBy: 'owner' }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await loadAnnotations();
      } catch (err) {
        showError(`Resolve failed (${err.message}).`);
      }
    }

    async function handleReject(id) {
      showError('');
      try {
        const res = await fetch(`${API_BASE}/${encodeURIComponent(id)}/reject`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: 'Rejected from UI overlay', rejectedBy: 'owner' }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await loadAnnotations();
      } catch (err) {
        showError(`Reject failed (${err.message}).`);
      }
    }

    function ensureHighlightBox() {
      if (highlightBox) return highlightBox;
      highlightBox = document.createElement('div');
      highlightBox.id = HIGHLIGHT_ID;
      Object.assign(highlightBox.style, {
        position: 'fixed',
        pointerEvents: 'none',
        zIndex: '2147483639',
        border: '2px solid #00644c',
        background: 'rgba(0, 199, 152, 0.14)',
        borderRadius: '4px',
        transition: 'all 0.05s ease',
        display: 'none',
      });
      document.body.appendChild(highlightBox);
      return highlightBox;
    }

    function stopPicking() {
      if (!state.picking) return;
      state.picking = false;
      pickerBanner.classList.remove('visible');
      document.body.style.cursor = '';
      document.removeEventListener('mousemove', onPickerMove, true);
      document.removeEventListener('click', onPickerClick, true);
      document.removeEventListener('keydown', onPickerKeydown, true);
      if (highlightBox) {
        highlightBox.style.display = 'none';
      }
    }

    function onPickerMove(event) {
      const target = event.target;
      if (!target || target === host || host.contains(target)) {
        if (highlightBox) highlightBox.style.display = 'none';
        return;
      }
      const rect = target.getBoundingClientRect();
      const box = ensureHighlightBox();
      box.style.display = 'block';
      box.style.left = `${rect.left}px`;
      box.style.top = `${rect.top}px`;
      box.style.width = `${rect.width}px`;
      box.style.height = `${rect.height}px`;
    }

    function onPickerClick(event) {
      const target = event.target;
      if (!target || target === host || host.contains(target)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();

      const selector = buildCssSelector(target);
      stopPicking();

      state.open = true;
      panel.classList.add('visible');
      state.showForm = true;
      selInput.value = selector;
      noteInput.value = '';
      prioSelect.value = 'medium';
      form.classList.add('visible');
      noteInput.focus();
    }

    function onPickerKeydown(event) {
      if (event.key === 'Escape') {
        stopPicking();
      }
    }

    function startPicking() {
      if (state.picking) {
        stopPicking();
        return;
      }
      state.picking = true;
      pickerBanner.classList.add('visible');
      document.body.style.cursor = 'crosshair';
      document.addEventListener('mousemove', onPickerMove, true);
      document.addEventListener('click', onPickerClick, true);
      document.addEventListener('keydown', onPickerKeydown, true);
    }

    // Event wiring
    pill.addEventListener('click', () => {
      state.open = !state.open;
      panel.classList.toggle('visible', state.open);
      if (state.open) {
        loadAnnotations();
      }
    });

    closeBtn.addEventListener('click', () => {
      stopPicking();
      state.open = false;
      panel.classList.remove('visible');
    });

    pinBtn.addEventListener('click', () => {
      startPicking();
    });

    cancelPickBtn.addEventListener('click', () => {
      stopPicking();
    });

    cancelFormBtn.addEventListener('click', () => {
      state.showForm = false;
      form.classList.remove('visible');
    });

    tabCurrent.addEventListener('click', () => {
      state.filterCurrentPage = true;
      tabCurrent.classList.add('active');
      tabAll.classList.remove('active');
      loadAnnotations();
    });

    tabAll.addEventListener('click', () => {
      state.filterCurrentPage = false;
      tabAll.classList.add('active');
      tabCurrent.classList.remove('active');
      loadAnnotations();
    });

    refreshBtn.addEventListener('click', () => {
      loadAnnotations();
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      showError('');
      const selector = selInput.value.trim();
      const note = noteInput.value.trim();
      const priority = prioSelect.value;
      if (!note) return;

      submitFormBtn.disabled = true;
      try {
        const res = await fetch(API_BASE, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pageUrl: currentPageUrl(),
            selector: selector || 'body',
            note,
            priority,
            author: 'owner',
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        state.showForm = false;
        form.classList.remove('visible');
        noteInput.value = '';
        await loadAnnotations();
      } catch (err) {
        showError(`Could not save note (${err.message}).`);
      } finally {
        submitFormBtn.disabled = false;
      }
    });

    // Initial background count fetch
    loadAnnotations();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
  } else {
    bootstrap();
  }
})();
