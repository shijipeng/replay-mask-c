(async () => {
  const HOST_ID = 'replay-mask-extension-host';
  if (document.getElementById(HOST_ID)) return;

  const DEFAULT_MASK_COUNT = 12;
  const MIN_MASK_WH = 8;
  const SETTINGS_VERSION = 1;

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText =
    'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;margin:0;padding:0;border:none;';
  const shadow = host.attachShadow({ mode: 'closed' });

  const cssUrl = chrome.runtime.getURL('content/overlay.css');
  const cssText = await (await fetch(cssUrl)).text();
  const styleEl = document.createElement('style');
  styleEl.textContent = cssText;
  shadow.appendChild(styleEl);

  const root = document.createElement('div');
  root.className = 'replay-mask-root';
  root.innerHTML = `
    <header id="toolbar" class="toolbar">
      <div class="toolbar-strip">
        <div class="toolbar-strip-side toolbar-strip-side--left" aria-hidden="true"></div>
        <button type="button" class="btn btn--toolbar-icon" id="toggleSettingsPanel" title="收起设置" aria-label="收起设置">
          <span class="toolbar-icon" id="toggleSettingsIcon">▲</span>
        </button>
        <div class="toolbar-strip-side toolbar-strip-side--right">
          <button type="button" class="btn btn--small" id="toggleMaskVisibility" title="暂时隐藏所有遮罩">隐藏遮罩</button>
          <button type="button" class="btn btn--small btn--close" id="closeOverlay" title="关闭挡身份">关闭</button>
        </div>
      </div>
      <div id="toolbarBody" class="toolbar-body">
        <div class="toolbar-row">
          <span class="title">挡身份</span>
          <span class="hint hint--inline">仅顶栏与遮罩挡视线 · 透明区可点下层 · 关闭请点「关闭」或扩展图标</span>
        </div>
        <div class="toolbar-row">
          <label class="ctl">不透明度 <input id="opacity" type="range" min="0.2" max="1" step="0.05" value="0.92" /></label>
          <label class="ctl">新建默认宽 <input id="mw" type="number" min="8" max="4000" step="1" value="28" /></label>
          <label class="ctl">新建默认高 <input id="mh" type="number" min="8" max="4000" step="1" value="64" /></label>
        </div>
        <div class="toolbar-row">
          <label class="ctl">选中 <select id="maskPicker"></select></label>
          <label class="ctl">颜色 <input id="maskColor" type="color" value="#000000" title="当前选中遮罩颜色" /></label>
          <label class="ctl">X <input id="px" type="number" step="1" /></label>
          <label class="ctl">Y <input id="py" type="number" step="1" /></label>
          <label class="ctl">宽 <input id="pw" type="number" min="8" step="1" /></label>
          <label class="ctl">高 <input id="ph" type="number" min="8" step="1" /></label>
          <button type="button" class="btn" id="addMask">添加遮罩</button>
          <button type="button" class="btn" id="delMask">删除选中</button>
        </div>
      </div>
    </header>
    <div id="mask-layer" class="mask-layer"></div>
  `;
  shadow.appendChild(root);
  document.documentElement.appendChild(host);

  const $ = (id) => shadow.getElementById(id);

  const toolbar = $('toolbar');
  const toggleSettingsPanel = $('toggleSettingsPanel');
  const toggleSettingsIcon = $('toggleSettingsIcon');
  const toggleMaskVisibilityBtn = $('toggleMaskVisibility');
  const maskLayer = $('mask-layer');
  const opacityEl = $('opacity');
  const mwEl = $('mw');
  const mhEl = $('mh');
  const maskPicker = $('maskPicker');
  const maskColorEl = $('maskColor');
  const pxEl = $('px');
  const pyEl = $('py');
  const pwEl = $('pw');
  const phEl = $('ph');
  const addBtn = $('addMask');
  const delBtn = $('delMask');
  const closeOverlayBtn = $('closeOverlay');

  /** @type {HTMLElement | null} */
  let selectedEl = null;
  let toolbarExpanded = true;
  let masksHidden = false;
  let saveDebounceTimer = null;
  let closed = false;

  const drag = {
    active: false,
    /** @type {HTMLElement | null} */
    el: null,
    /** @type {'move'|'n'|'s'|'e'|'w'|'nw'|'ne'|'sw'|'se'} */
    mode: 'move',
    startX: 0,
    startY: 0,
    /** @type {{ x: number; y: number; w: number; h: number }} */
    startRect: { x: 0, y: 0, w: 0, h: 0 },
  };

  function storageKey() {
    return `replay-mask:settings:${location.hostname}`;
  }

  async function loadSettings() {
    const key = storageKey();
    const data = await chrome.storage.local.get(key);
    return data[key] || null;
  }

  async function saveSettings(payload) {
    const key = storageKey();
    await chrome.storage.local.set({ [key]: payload });
  }

  function edgeBandPx(r) {
    const s = Math.min(r.width, r.height);
    return Math.max(3, Math.min(6, Math.round(s * 0.15)));
  }

  function pointInMaskRect(clientX, clientY, r) {
    const tol = 0.5;
    return (
      clientX >= r.left - tol &&
      clientX <= r.right + tol &&
      clientY >= r.top - tol &&
      clientY <= r.bottom + tol
    );
  }

  /** @param {HTMLElement} el */
  function getMaskInteractMode(el, clientX, clientY) {
    const r = el.getBoundingClientRect();
    if (!pointInMaskRect(clientX, clientY, r)) return 'move';

    const m = edgeBandPx(r);
    const left = clientX - r.left;
    const right = r.right - clientX;
    const top = clientY - r.top;
    const bottom = r.bottom - clientY;

    const onN = top <= m;
    const onS = bottom <= m;
    const onW = left <= m;
    const onE = right <= m;

    if (onN && onW) return 'nw';
    if (onN && onE) return 'ne';
    if (onS && onW) return 'sw';
    if (onS && onE) return 'se';
    if (onN) return 'n';
    if (onS) return 's';
    if (onW) return 'w';
    if (onE) return 'e';
    return 'move';
  }

  /** @param {typeof drag.mode} mode */
  function cursorForMode(mode) {
    switch (mode) {
      case 'move':
        return 'grab';
      case 'n':
      case 's':
        return 'ns-resize';
      case 'e':
      case 'w':
        return 'ew-resize';
      case 'nw':
      case 'se':
        return 'nwse-resize';
      case 'ne':
      case 'sw':
        return 'nesw-resize';
      default:
        return 'default';
    }
  }

  function updateMaskHoverCursors(clientX, clientY) {
    if (drag.active || masksHidden) return;
    getMaskEls().forEach((m) => {
      m.style.cursor = '';
    });
    root.style.cursor = '';
    const els = getMaskEls();
    let hit = null;
    for (const m of els) {
      const r = m.getBoundingClientRect();
      if (pointInMaskRect(clientX, clientY, r)) {
        hit = m;
        break;
      }
    }
    if (!hit) return;
    hit.style.cursor = cursorForMode(getMaskInteractMode(hit, clientX, clientY));
  }

  function clampRectToWindow(x, y, w, h) {
    let ww = Math.max(MIN_MASK_WH, Math.min(w, window.innerWidth));
    let hh = Math.max(MIN_MASK_WH, Math.min(h, window.innerHeight));
    let xx = Math.max(0, Math.min(x, window.innerWidth - ww));
    let yy = Math.max(0, Math.min(y, window.innerHeight - hh));
    ww = Math.min(ww, window.innerWidth - xx);
    hh = Math.min(hh, window.innerHeight - yy);
    return { x: xx, y: yy, w: ww, h: hh };
  }

  function computeResize(sr, mode, dx, dy) {
    if (mode === 'move') {
      return clampRectToWindow(sr.x + dx, sr.y + dy, sr.w, sr.h);
    }
    let x = sr.x;
    let y = sr.y;
    let w = sr.w;
    let h = sr.h;
    switch (mode) {
      case 'e':
        w = Math.max(MIN_MASK_WH, sr.w + dx);
        break;
      case 'w': {
        const nw = Math.max(MIN_MASK_WH, sr.w - dx);
        x = sr.x + sr.w - nw;
        w = nw;
        break;
      }
      case 's':
        h = Math.max(MIN_MASK_WH, sr.h + dy);
        break;
      case 'n': {
        const nh = Math.max(MIN_MASK_WH, sr.h - dy);
        y = sr.y + sr.h - nh;
        h = nh;
        break;
      }
      case 'se':
        w = Math.max(MIN_MASK_WH, sr.w + dx);
        h = Math.max(MIN_MASK_WH, sr.h + dy);
        break;
      case 'sw': {
        const nw = Math.max(MIN_MASK_WH, sr.w - dx);
        x = sr.x + sr.w - nw;
        w = nw;
        h = Math.max(MIN_MASK_WH, sr.h + dy);
        break;
      }
      case 'ne': {
        w = Math.max(MIN_MASK_WH, sr.w + dx);
        const nh = Math.max(MIN_MASK_WH, sr.h - dy);
        y = sr.y + sr.h - nh;
        h = nh;
        break;
      }
      case 'nw': {
        const nw = Math.max(MIN_MASK_WH, sr.w - dx);
        const nh = Math.max(MIN_MASK_WH, sr.h - dy);
        x = sr.x + sr.w - nw;
        y = sr.y + sr.h - nh;
        w = nw;
        h = nh;
        break;
      }
      default:
        break;
    }
    return clampRectToWindow(x, y, w, h);
  }

  function applyRectToEl(el, x, y, w, h) {
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
  }

  function normalizeHex(s) {
    if (!s || typeof s !== 'string') return '#000000';
    let h = s.trim();
    if (!h.startsWith('#')) h = `#${h}`;
    if (h.length === 4) {
      return `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}`;
    }
    return h.length === 7 ? h.toLowerCase() : '#000000';
  }

  function hexToRgb(hex) {
    const h = normalizeHex(hex).slice(1);
    const n = parseInt(h, 16);
    if (!Number.isFinite(n)) return { r: 0, g: 0, b: 0 };
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function applyMaskVisual(el) {
    const hex = normalizeHex(el.dataset.color || '#000000');
    el.dataset.color = hex;
    const { r, g, b } = hexToRgb(hex);
    const a = Number(opacityEl.value);
    const alpha = Number.isFinite(a) ? Math.min(1, Math.max(0, a)) : 0.92;
    el.style.background = `rgba(${r},${g},${b},${alpha})`;
  }

  function refreshAllMasks() {
    maskLayer.querySelectorAll('.mask').forEach(applyMaskVisual);
  }

  function getMaskEls() {
    return [...maskLayer.querySelectorAll('.mask')];
  }

  function syncSettingsToggleUi() {
    toolbar.classList.toggle('toolbar--collapsed', !toolbarExpanded);
    if (toggleSettingsIcon) {
      toggleSettingsIcon.textContent = toolbarExpanded ? '▲' : '▼';
    }
    if (toggleSettingsPanel) {
      toggleSettingsPanel.title = toolbarExpanded ? '收起设置' : '展开设置';
      toggleSettingsPanel.setAttribute('aria-label', toolbarExpanded ? '收起设置' : '展开设置');
    }
  }

  function syncMaskVisibilityUi() {
    maskLayer.classList.toggle('mask-layer--hidden', masksHidden);
    if (toggleMaskVisibilityBtn) {
      toggleMaskVisibilityBtn.textContent = masksHidden ? '显示遮罩' : '隐藏遮罩';
      toggleMaskVisibilityBtn.title = masksHidden ? '恢复显示所有遮罩' : '暂时隐藏所有遮罩';
    }
  }

  function clearDimInputs() {
    pxEl.value = '';
    pyEl.value = '';
    pwEl.value = '';
    phEl.value = '';
  }

  function syncColorControl() {
    if (!selectedEl) {
      maskColorEl.disabled = true;
      return;
    }
    maskColorEl.disabled = false;
    maskColorEl.value = normalizeHex(selectedEl.dataset.color || '#000000');
  }

  function loadDimInputs() {
    if (!selectedEl) {
      clearDimInputs();
      syncColorControl();
      return;
    }
    const r = selectedEl.getBoundingClientRect();
    pxEl.value = String(Math.round(r.left));
    pyEl.value = String(Math.round(r.top));
    pwEl.value = String(Math.round(r.width));
    phEl.value = String(Math.round(r.height));
    syncColorControl();
  }

  function selectMask(el) {
    if (selectedEl) selectedEl.classList.remove('selected');
    selectedEl = el;
    if (!selectedEl) {
      clearDimInputs();
      syncColorControl();
      return;
    }
    selectedEl.classList.add('selected');
    const idx = getMaskEls().indexOf(selectedEl);
    if (idx >= 0) maskPicker.value = String(idx);
    loadDimInputs();
  }

  function selectMaskByIndex(i) {
    const els = getMaskEls();
    const el = els[i];
    if (el) selectMask(el);
  }

  function rebuildPicker() {
    const els = getMaskEls();
    maskPicker.innerHTML = '';
    els.forEach((_, i) => {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = `遮罩 ${i + 1}`;
      maskPicker.appendChild(opt);
    });
  }

  function syncPicker() {
    rebuildPicker();
    const els = getMaskEls();
    if (els.length === 0) {
      if (selectedEl) selectedEl.classList.remove('selected');
      selectedEl = null;
      clearDimInputs();
      syncColorControl();
      return;
    }
    if (!selectedEl || !els.includes(selectedEl)) {
      selectMask(els[0]);
      return;
    }
    maskPicker.value = String(els.indexOf(selectedEl));
  }

  function applyDimInputs() {
    if (!selectedEl) return;
    let x = Number(pxEl.value);
    let y = Number(pyEl.value);
    let w = Number(pwEl.value);
    let h = Number(phEl.value);
    if (!Number.isFinite(w) || w < MIN_MASK_WH) w = MIN_MASK_WH;
    if (!Number.isFinite(h) || h < MIN_MASK_WH) h = MIN_MASK_WH;
    if (!Number.isFinite(x)) x = 0;
    if (!Number.isFinite(y)) y = 0;
    w = Math.min(w, window.innerWidth);
    h = Math.min(h, window.innerHeight);
    x = Math.max(0, Math.min(x, window.innerWidth - w));
    y = Math.max(0, Math.min(y, window.innerHeight - h));
    selectedEl.style.left = `${x}px`;
    selectedEl.style.top = `${y}px`;
    selectedEl.style.width = `${w}px`;
    selectedEl.style.height = `${h}px`;
    scheduleSave();
  }

  function layoutNewMask(el) {
    const rawW = Math.min(Number(mwEl.value) || 28, window.innerWidth - 8);
    const rawH = Math.min(Number(mhEl.value) || 64, window.innerHeight - 8);
    const effW = Math.max(MIN_MASK_WH, rawW);
    const effH = Math.max(MIN_MASK_WH, rawH);
    const n = Math.max(0, getMaskEls().indexOf(el));
    const topBar = toolbar.getBoundingClientRect().height;
    const off = Math.min(n * 12, 220);
    el.style.width = `${effW}px`;
    el.style.height = `${effH}px`;
    el.style.left = `${Math.round((window.innerWidth - effW) / 2) + off}px`;
    el.style.top = `${Math.round(topBar + 12 + (window.innerHeight - topBar - effH) / 3) + off}px`;
  }

  function createMask() {
    const el = document.createElement('div');
    el.className = 'mask';
    el.setAttribute('aria-label', '身份遮罩');
    el.dataset.color = normalizeHex(maskColorEl.value || '#000000');
    maskLayer.appendChild(el);
    layoutNewMask(el);
    applyMaskVisual(el);
    rebuildPicker();
    selectMask(el);
    scheduleSave();
  }

  function deleteSelected() {
    if (!selectedEl) return;
    selectedEl.remove();
    selectedEl = null;
    syncPicker();
    scheduleSave();
  }

  function clampAllMasks() {
    getMaskEls().forEach((el) => {
      const r = el.getBoundingClientRect();
      let w = r.width;
      let h = r.height;
      let x = r.left;
      let y = r.top;
      w = Math.min(Math.max(w, MIN_MASK_WH), window.innerWidth);
      h = Math.min(Math.max(h, MIN_MASK_WH), window.innerHeight);
      x = Math.max(0, Math.min(x, window.innerWidth - w));
      y = Math.max(0, Math.min(y, window.innerHeight - h));
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
    });
    if (selectedEl) loadDimInputs();
  }

  function initDefaultMasks() {
    maskLayer.innerHTML = '';
    selectedEl = null;
    const w = Math.min(Math.max(MIN_MASK_WH, Number(mwEl.value) || 28), window.innerWidth - 8);
    const h = Math.min(Math.max(MIN_MASK_WH, Number(mhEl.value) || 64), window.innerHeight - 8);
    const topBar = toolbar.getBoundingClientRect().height;
    for (let i = 0; i < DEFAULT_MASK_COUNT; i += 1) {
      const el = document.createElement('div');
      el.className = 'mask';
      el.setAttribute('aria-label', '身份遮罩');
      el.dataset.color = '#000000';
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      const off = Math.min(i * 12, 220);
      el.style.left = `${Math.round((window.innerWidth - w) / 2) + off}px`;
      el.style.top = `${Math.round(topBar + 12 + (window.innerHeight - topBar - h) / 3) + off}px`;
      maskLayer.appendChild(el);
      applyMaskVisual(el);
    }
    rebuildPicker();
    const first = getMaskEls()[0];
    if (first) selectMask(first);
    scheduleSave();
  }

  function collectState() {
    return {
      version: SETTINGS_VERSION,
      toolbarExpanded,
      masksHidden,
      opacity: Number(opacityEl.value),
      defaultMw: Number(mwEl.value) || 28,
      defaultMh: Number(mhEl.value) || 64,
      selectedIndex: selectedEl ? getMaskEls().indexOf(selectedEl) : 0,
      masks: getMaskEls().map((el) => {
        const r = el.getBoundingClientRect();
        return {
          x: Math.round(r.left),
          y: Math.round(r.top),
          w: Math.round(r.width),
          h: Math.round(r.height),
          color: normalizeHex(el.dataset.color || '#000000'),
        };
      }),
    };
  }

  async function flushSaveAsync() {
    if (saveDebounceTimer) {
      clearTimeout(saveDebounceTimer);
      saveDebounceTimer = null;
    }
    if (closed) return;
    await saveSettings(collectState());
  }

  function scheduleSave() {
    if (closed) return;
    if (saveDebounceTimer) clearTimeout(saveDebounceTimer);
    saveDebounceTimer = setTimeout(() => {
      saveDebounceTimer = null;
      flushSaveAsync().catch(() => {});
    }, 450);
  }

  function applyPersistedState(state) {
    toolbarExpanded = state.toolbarExpanded !== false;
    masksHidden = Boolean(state.masksHidden);
    syncSettingsToggleUi();
    syncMaskVisibilityUi();

    const op = Number(state.opacity);
    opacityEl.value = String(Number.isFinite(op) ? Math.min(1, Math.max(0.2, op)) : 0.92);
    mwEl.value = String(Math.max(MIN_MASK_WH, Math.round(Number(state.defaultMw)) || 28));
    mhEl.value = String(Math.max(MIN_MASK_WH, Math.round(Number(state.defaultMh)) || 64));

    maskLayer.innerHTML = '';
    selectedEl = null;
    const raw = Array.isArray(state.masks) ? state.masks : [];
    const masks = raw.filter(
      (m) =>
        m &&
        Number.isFinite(Number(m.x)) &&
        Number.isFinite(Number(m.y)) &&
        Number.isFinite(Number(m.w)) &&
        Number.isFinite(Number(m.h)) &&
        Number(m.w) >= MIN_MASK_WH &&
        Number(m.h) >= MIN_MASK_WH,
    );
    if (masks.length === 0) {
      initDefaultMasks();
      return;
    }
    masks.forEach((m) => {
      const el = document.createElement('div');
      el.className = 'mask';
      el.setAttribute('aria-label', '身份遮罩');
      el.dataset.color = normalizeHex(m.color || '#000000');
      el.style.left = `${Math.round(Number(m.x))}px`;
      el.style.top = `${Math.round(Number(m.y))}px`;
      el.style.width = `${Math.round(Number(m.w))}px`;
      el.style.height = `${Math.round(Number(m.h))}px`;
      maskLayer.appendChild(el);
      applyMaskVisual(el);
    });
    rebuildPicker();
    const els = getMaskEls();
    let idx = Math.round(Number(state.selectedIndex));
    if (!Number.isFinite(idx) || idx < 0 || idx >= els.length) idx = 0;
    selectMask(els[idx]);
    clampAllMasks();
    refreshAllMasks();
  }

  async function closeOverlay() {
    if (closed) return;
    closed = true;
    await flushSaveAsync().catch(() => {});
    host.remove();
    chrome.runtime.sendMessage({ type: 'REPLAY_MASK_DISABLED' });
  }

  opacityEl.addEventListener('input', () => {
    refreshAllMasks();
    scheduleSave();
  });

  [mwEl, mhEl].forEach((el) => {
    el.addEventListener('change', () => scheduleSave());
  });

  maskColorEl.addEventListener('input', () => {
    if (!selectedEl) return;
    selectedEl.dataset.color = normalizeHex(maskColorEl.value);
    applyMaskVisual(selectedEl);
    scheduleSave();
  });

  toggleSettingsPanel.addEventListener('click', () => {
    toolbarExpanded = !toolbarExpanded;
    syncSettingsToggleUi();
    scheduleSave();
  });

  toggleMaskVisibilityBtn.addEventListener('click', () => {
    masksHidden = !masksHidden;
    syncMaskVisibilityUi();
    scheduleSave();
  });

  maskPicker.addEventListener('change', () => {
    const i = parseInt(maskPicker.value, 10);
    if (Number.isFinite(i)) selectMaskByIndex(i);
    scheduleSave();
  });

  [pxEl, pyEl, pwEl, phEl].forEach((el) => {
    el.addEventListener('input', applyDimInputs);
  });

  addBtn.addEventListener('click', () => createMask());
  delBtn.addEventListener('click', () => deleteSelected());
  closeOverlayBtn.addEventListener('click', () => closeOverlay());

  maskLayer.addEventListener('mousedown', (e) => {
    const el = e.target.closest('.mask');
    if (!el) return;
    e.preventDefault();
    selectMask(el);
    const r = el.getBoundingClientRect();
    drag.active = true;
    drag.el = el;
    drag.mode = getMaskInteractMode(el, e.clientX, e.clientY);
    drag.startX = e.clientX;
    drag.startY = e.clientY;
    drag.startRect = { x: r.left, y: r.top, w: r.width, h: r.height };
    root.style.cursor = drag.mode === 'move' ? 'grabbing' : cursorForMode(drag.mode);
  });

  window.addEventListener('mouseup', () => {
    drag.active = false;
    drag.el = null;
    drag.mode = 'move';
    root.style.cursor = '';
    getMaskEls().forEach((m) => {
      m.style.cursor = '';
    });
    loadDimInputs();
    scheduleSave();
  });

  window.addEventListener('mousemove', (e) => {
    if (drag.active && drag.el) {
      root.style.cursor = drag.mode === 'move' ? 'grabbing' : cursorForMode(drag.mode);
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      const nr = computeResize(drag.startRect, drag.mode, dx, dy);
      applyRectToEl(drag.el, nr.x, nr.y, nr.w, nr.h);
    } else {
      updateMaskHoverCursors(e.clientX, e.clientY);
    }
  });

  window.addEventListener('resize', () => {
    clampAllMasks();
    scheduleSave();
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'REPLAY_MASK_CLOSE') {
      closeOverlay();
    }
  });

  syncColorControl();
  let saved = null;
  try {
    saved = await loadSettings();
  } catch (_) {}
  if (saved && saved.version === SETTINGS_VERSION) {
    applyPersistedState(saved);
  } else {
    masksHidden = false;
    syncMaskVisibilityUi();
    initDefaultMasks();
  }
})();
