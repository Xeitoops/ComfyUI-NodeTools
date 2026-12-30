import { app } from "../../scripts/app.js";

const EXT_NAME = "NodeTools.FloatNode";
const LOG = "NodeTools-float";
const BTN_NAME = "nodetools_float_toggle";
const MOVE_BTN_NAME = "nodetools_move_toggle";
const REFRESH_MS = 160;
const DOM_STYLE_ID = "nt-float-dom-style";
const DOM_HIDE_CLASS = "nt-float-under-dom";
const TOOLBAR_STYLE_ID = "nt-float-toolbar-style";
const TOOLBAR_HOST_ID = "nt-float-toolbar-host";
const MIN_SCALE = 0.5;
const MAX_SCALE = 3;
const SCALE_STEP = 0.1;
const DEFAULT_SCREEN_PERCENT = 1.2;

const pins = new Map();
const moves = new Map();
const hiddenDomWrappers = new Set();
let rafId = 0;
let refreshTimer = 0;
let newMenuApiUsed = false;
let lastDomSync = 0;
let serializeGuardInstalled = false;

const TEXT = {
    zh: {
        button: "悬浮",
        buttonOff: "取消悬浮",
        menu: "悬浮节点",
        menuOff: "取消悬浮",
        pinStatus: "悬浮中",
        moveStatus: "悬浮中",
        modePin: "固定屏幕",
        modeMove: "临时移动",
        zoomInputTip: "固定屏幕缩放：进入时的显示大小为 100%，可输入 50–300；滚轮不改大小",
        zoomOut: "固定屏幕缩小 10%",
        zoomIn: "固定屏幕放大 10%",
        closeTip: "取消悬浮，回到原位",
        toastOn: "节点已悬浮",
        toastOnDetail: (name) => `${name} · 默认 120% 大小，滚轮只缩放画布；工具条可切换固定屏幕/临时移动`,
        toastOff: "已取消悬浮，节点回到原位",
        failed: "悬浮节点失败",
        toastMoveOn: "节点已进入临时移动",
        toastMoveOnDetail: (name) => `${name} · 保持画布正常缩放，可临时拖动；点“取消悬浮”回原位`,
        toastMoveOff: "已取消临时移动，节点回到原位",
        failedMove: "临时移动节点失败",
        nodePinned: "这个节点已被原生 Pin 固定，请先取消 Pin 再临时移动",
        nodeMoving: "节点正在临时移动，请先取消临时移动",
        nodeFixed: "节点处于固定屏幕模式，请先取消固定屏幕悬浮",
    },
    en: {
        button: "Float",
        buttonOff: "Unfloat",
        menu: "Float node",
        menuOff: "Unfloat",
        pinStatus: "Floating",
        moveStatus: "Floating",
        modePin: "Fixed screen",
        modeMove: "Temp move",
        zoomInputTip: "Screen zoom: 100% is the size when floated; enter 50–300; wheel does not resize",
        zoomOut: "Shrink pinned node 10%",
        zoomIn: "Enlarge pinned node 10%",
        closeTip: "Unfloat and return to original position",
        toastOn: "Node floated",
        toastOnDetail: (name) => `${name} · 120% by default; wheel zoom changes the canvas only; use the toolbar to switch modes`,
        toastOff: "Node unfloated and returned to its original position",
        failed: "Failed to float node",
        toastMoveOn: "Temporary move started",
        toastMoveOnDetail: (name) => `${name} · Normal canvas zoom; drag it temporarily; click Unfloat to restore`,
        toastMoveOff: "Temporary move cancelled; node returned to its original position",
        failedMove: "Failed to temporarily move node",
        nodePinned: "This node is natively pinned. Unpin it before temporary move.",
        nodeMoving: "This node is temporarily moved. Cancel that mode first.",
        nodeFixed: "This node is pinned to the screen. Unfloat it first.",
    },
};

function lang() {
    let v = "";
    try {
        v = app?.ui?.settings?.getSettingValue?.("Comfy.Locale") || "";
    } catch (err) {
        v = "";
    }
    if (!v) {
        try {
            v = document?.documentElement?.lang || "";
        } catch (err) {
            v = "";
        }
    }
    return /^zh/i.test(String(v)) ? "zh" : "en";
}

function L(key, ...args) {
    const table = TEXT[lang()] || TEXT.en;
    const value = table[key];
    return typeof value === "function" ? value(...args) : value;
}

function toast(severity, summary, detail) {
    try {
        const t = app.extensionManager?.toast;
        if (t?.add) {
            t.add({ severity, summary, detail, life: 3600 });
            return;
        }
    } catch (err) {
        void 0;
    }
    if (severity === "error") console.warn(LOG, summary, detail || "");
}

function nodeName(node) {
    try {
        return String(node?.title || node?.type || node?.id || "");
    } catch (err) {
        return "";
    }
}

function currentCanvas() {
    try {
        return app?.canvas || null;
    } catch (err) {
        return null;
    }
}

function nodeInCanvas(node, cv = currentCanvas()) {
    return !!(node && cv && cv.graph && node.graph === cv.graph);
}

function isSelected(node, selected) {
    if (!node) return false;
    if (selected) return selected.has(node);
    try {
        return !!node.selected;
    } catch (err) {
        return false;
    }
}

function selectionSet(cv = currentCanvas()) {
    const out = new Set();
    if (!cv) return out;
    try {
        const map = cv.selected_nodes;
        if (map) {
            for (const n of Object.values(map)) {
                if (n) out.add(n);
            }
        }
    } catch (err) {
        void 0;
    }
    try {
        for (const n of cv.graph?._nodes || []) {
            if (n?.selected) out.add(n);
        }
    } catch (err) {
        void 0;
    }
    return out;
}

function titleHeightOf(node) {
    try {
        const lite = window.LiteGraph;
        const mode = node?.title_mode;
        if (lite && (mode === lite.NO_TITLE || mode === lite.TRANSPARENT_TITLE)) return 0;
        return Number(lite?.NODE_TITLE_HEIGHT) || 30;
    } catch (err) {
        return 30;
    }
}

function clampScale(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 1;
    return Math.round(Math.min(MAX_SCALE, Math.max(MIN_SCALE, n)) * 100) / 100;
}

function styleFloatButton(btn) {
    if (!btn || btn.__ntFloatStyled) return;
    btn.__ntFloatStyled = true;
    btn.fontSize = 12;
    btn.height = 22;
    btn.padding = 8;
    btn.getWidth = function (ctx) {
        if (!this.visible) return 0;
        const text = String(this.text || "");
        if (!text) return 0;
        ctx.save();
        ctx.font = `600 ${this.fontSize}px sans-serif`;
        const width = Math.ceil(ctx.measureText(text).width) + this.padding * 2;
        ctx.restore();
        return width;
    };
    btn.draw = function (ctx, x, y) {
        if (!this.visible) return;
        const width = this.getWidth(ctx);
        const height = this.height;
        this._last_area[0] = x;
        this._last_area[1] = y;
        this._last_area[2] = width;
        this._last_area[3] = height;
        if (!(width > 0)) return;
        const mode = this.__ntFloatMode;
        const active = mode === "active";
        const background = active ? "#f59e0b" : "#2563eb";
        const foreground = active ? "#082f49" : "#ffffff";
        const border = active ? "#fde68a" : "#bfdbfe";
        ctx.save();
        ctx.font = `600 ${this.fontSize}px sans-serif`;
        ctx.beginPath();
        ctx.roundRect(x + 0.5, y + 0.5, Math.max(1, width - 1), Math.max(1, height - 1), (height - 1) / 2);
        ctx.fillStyle = background;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = border;
        ctx.stroke();
        ctx.fillStyle = foreground;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(this.text || ""), x + width / 2, y + height / 2 + 0.5);
        ctx.restore();
    };
}

function ensureButton(node) {
    if (!node) return null;
    let btn = null;
    try {
        if (typeof node.addTitleButton !== "function") return null;
        if (!Array.isArray(node.title_buttons)) node.title_buttons = [];
        const stale = node.title_buttons.findIndex((b) => b && b.name === MOVE_BTN_NAME);
        if (stale >= 0) node.title_buttons.splice(stale, 1);
        btn = node.title_buttons.find((b) => b && b.name === BTN_NAME) || null;
        if (!btn) btn = node.addTitleButton({ name: BTN_NAME, text: "", fontSize: 12, height: 22 });
        styleFloatButton(btn);
    } catch (err) {
        return null;
    }
    if (!node.__ntFloatClickHookedV2) {
        node.__ntFloatClickHookedV2 = true;
        const previous = node.onTitleButtonClick;
        node.onTitleButtonClick = function (button, canvas) {
            if (button && button.name === BTN_NAME) {
                toggleFloatMode(this);
                return;
            }
            return typeof previous === "function" ? previous.apply(this, arguments) : undefined;
        };
    }
    return btn;
}

function setTitleButtonState(btn, text, mode) {
    if (!btn) return false;
    let changed = false;
    if (btn.text !== text) {
        btn.text = text;
        changed = true;
    }
    if (btn.__ntFloatMode !== mode) {
        btn.__ntFloatMode = mode;
        changed = true;
    }
    return changed;
}

function refreshButton(node, selected) {
    const btn = ensureButton(node);
    if (!btn) return false;
    const active = pins.has(node) || moves.has(node);
    const selectedNow = isSelected(node, selected);
    const text = active ? L("buttonOff") : selectedNow ? L("button") : "";
    const mode = active ? "active" : selectedNow ? "float" : "hidden";
    return setTitleButtonState(btn, text, mode);
}

function drawWithFullDetail(cv, render) {
    let low = false;
    try {
        low = !!cv.low_quality;
    } catch (err) {
        low = false;
    }
    if (!low) return render();
    let previousFlag;
    let changedFlag = false;
    let shadowed = false;
    let hadOwn = false;
    let ownDesc = null;
    try {
        const descriptor = Object.getOwnPropertyDescriptor(cv, "_isLowQuality");
        if (descriptor && "value" in descriptor) {
            previousFlag = cv._isLowQuality;
            try {
                cv._isLowQuality = false;
                changedFlag = true;
            } catch (err) {
                void 0;
            }
        }
    } catch (err) {
        void 0;
    }
    try {
        if (cv.low_quality) {
            hadOwn = Object.prototype.hasOwnProperty.call(cv, "low_quality");
            ownDesc = hadOwn ? Object.getOwnPropertyDescriptor(cv, "low_quality") : null;
            try {
                Object.defineProperty(cv, "low_quality", { configurable: true, value: false, writable: true });
                shadowed = true;
            } catch (err) {
                void 0;
            }
        }
    } catch (err) {
        void 0;
    }
    try {
        return render();
    } finally {
        if (shadowed) {
            try {
                if (hadOwn && ownDesc) Object.defineProperty(cv, "low_quality", ownDesc);
                else delete cv.low_quality;
            } catch (err) {
                void 0;
            }
        }
        if (changedFlag) {
            try {
                cv._isLowQuality = previousFlag;
            } catch (err) {
                void 0;
            }
        }
    }
}

function ensureCanvasHooks(cv) {
    if (!cv) return;
    if (!cv.__ntFloatCanvasHooked) {
        if (typeof cv.draw === "function") {
            const originalCanvasDraw = cv.draw;
            cv.draw = function () {
                if (this === currentCanvas()) {
                    try {
                        syncPins(true);
                    } catch (err) {
                        void 0;
                    }
                }
                return originalCanvasDraw.apply(this, arguments);
            };
        }
        if (typeof cv.computeVisibleNodes === "function") {
            const original = cv.computeVisibleNodes;
            cv.computeVisibleNodes = function (nodes, out) {
                const arr = original.call(this, nodes, out);
                if (!Array.isArray(arr)) return arr;
                if (this !== currentCanvas()) return arr;
                for (const node of pins.keys()) {
                    if (!node || node.graph !== this.graph) continue;
                    const at = arr.indexOf(node);
                    if (at >= 0) {
                        if (at < arr.length - 1) {
                            arr.splice(at, 1);
                            arr.push(node);
                        }
                    } else {
                        arr.push(node);
                    }
                }
                return arr;
            };
        }
        if (typeof cv.drawNode === "function") {
            const originalDraw = cv.drawNode;
            cv.drawNode = function (node, ctx) {
                const state = pins.get(node);
                if (!state) return originalDraw.call(this, node, ctx);
                const k = state.scale;
                const result = drawWithFullDetail(this, () => {
                    ctx.save();
                    try {
                        ctx.scale(k, k);
                        return originalDraw.call(this, node, ctx);
                    } finally {
                        ctx.restore();
                    }
                });
                drawPinnedOutline(this, ctx, node, state);
                return result;
            };
        }
        cv.__ntFloatCanvasHooked = true;
    }
}

function drawPinnedOutline(cv, ctx, node, state) {
    const dsScale = Math.max(0.001, Number(cv.ds?.scale) || 1);
    const size = node.renderingSize || node.size;
    const k = state.scale;
    const top = -state.titleH * k;
    const width = Math.max(1, size[0]) * k;
    const height = (state.titleH + Math.max(0, size[1])) * k;
    const pad = 2 / dsScale;
    ctx.save();
    ctx.lineJoin = "round";
    ctx.lineWidth = 2.5 / dsScale;
    ctx.strokeStyle = "rgba(245,158,11,0.95)";
    ctx.shadowColor = "rgba(245,158,11,0.7)";
    ctx.shadowBlur = 10 / dsScale;
    ctx.beginPath();
    ctx.roundRect(-pad, top - pad, width + pad * 2, height + pad * 2, 8 / dsScale);
    ctx.stroke();
    ctx.restore();
}

function ensureDomStyle() {
    if (document.getElementById(DOM_STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = DOM_STYLE_ID;
    style.textContent = `.${DOM_HIDE_CLASS}{visibility:hidden !important;}`;
    document.head.appendChild(style);
}

function ensureToolbarStyle() {
    if (document.getElementById(TOOLBAR_STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = TOOLBAR_STYLE_ID;
    style.textContent = [
        `#${TOOLBAR_HOST_ID}{position:fixed;inset:0;z-index:1600;pointer-events:none;}`,
        ".nt-float-toolbar{position:fixed;display:flex;align-items:center;gap:3px;height:30px;padding:0 6px;border-radius:999px;background:#111827;border:1px solid #f59e0b;box-shadow:0 5px 18px rgba(0,0,0,.5),0 0 0 1px rgba(245,158,11,.16);color:#fbbf24;font:600 12px/1 sans-serif;pointer-events:auto;user-select:none;white-space:nowrap;box-sizing:border-box;}",
        ".nt-float-toolbar .nt-float-label{display:inline-flex;align-items:center;padding:0 4px;color:#fbbf24;letter-spacing:.02em;}",
        ".nt-float-toolbar button{appearance:none;border:0;margin:0;padding:0;background:rgba(255,255,255,.1);color:#fde68a;width:22px;height:22px;min-width:22px;border-radius:50%;font:700 14px/22px sans-serif;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;}",
        ".nt-float-toolbar .nt-float-modes{display:inline-flex;align-items:center;gap:3px;}",
        ".nt-float-toolbar button.nt-float-mode{width:auto;min-width:0;padding:0 8px;border-radius:11px;font:600 11px/22px sans-serif;color:#cbd5e1;background:rgba(255,255,255,.08);}",
        ".nt-float-toolbar button.nt-float-mode.nt-mode-pin.active{background:#f59e0b;color:#111827;}",
        ".nt-float-toolbar button.nt-float-mode.nt-mode-temp.active{background:#0ea5e9;color:#082f49;}",
        ".nt-float-toolbar input.nt-float-pct{appearance:none;box-sizing:border-box;width:48px;height:22px;margin:0;padding:0 4px;border-radius:11px;font:700 11px/22px sans-serif;color:#fff;background:rgba(255,255,255,.14);border:1px solid transparent;text-align:center;outline:none;}",
        ".nt-float-toolbar input.nt-float-pct:focus{border-color:#fde68a;background:rgba(255,255,255,.22);}",
        ".nt-float-toolbar button:hover{background:rgba(255,255,255,.22);color:#fff;}",
        ".nt-float-toolbar button:active{background:rgba(255,255,255,.3);}",
        ".nt-float-toolbar button:disabled{opacity:.35;cursor:default;}",
        ".nt-float-toolbar .nt-float-close{color:#fecaca;background:rgba(239,68,68,.22);}",
        ".nt-float-toolbar .nt-float-close:hover{background:rgba(239,68,68,.45);color:#fff;}",
        ".nt-float-toolbar.nt-temp-toolbar{border-color:#38bdf8;color:#7dd3fc;box-shadow:0 5px 18px rgba(0,0,0,.5),0 0 0 1px rgba(56,189,248,.16);}",
        ".nt-float-toolbar.nt-temp-toolbar .nt-float-label{color:#7dd3fc;}",
    ].join("");
    document.head.appendChild(style);
}

function ensureToolbarHost() {
    let host = document.getElementById(TOOLBAR_HOST_ID);
    if (host) return host;
    host = document.createElement("div");
    host.id = TOOLBAR_HOST_ID;
    document.body.appendChild(host);
    return host;
}

function createModeSwitch(currentMode, onSelect) {
    const wrap = document.createElement("span");
    wrap.className = "nt-float-modes";
    const make = (mode, text) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.mode = mode;
        button.textContent = text;
        button.className = `nt-float-mode nt-mode-${mode}${mode === currentMode ? " active" : ""}`;
        button.setAttribute("aria-pressed", mode === currentMode ? "true" : "false");
        button.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (mode !== currentMode) onSelect(mode);
        });
        return button;
    };
    wrap.append(make("pin", L("modePin")), make("temp", L("modeMove")));
    return wrap;
}

function createToolbar(node, state) {
    ensureToolbarStyle();
    const host = ensureToolbarHost();
    const bar = document.createElement("div");
    bar.className = "nt-float-toolbar";
    bar.dataset.nodeId = String(node.id);
    const stop = (event) => event.stopPropagation();
    for (const name of ["pointerdown", "mousedown", "click", "dblclick", "wheel", "contextmenu", "keydown", "keyup", "keypress"]) {
        bar.addEventListener(name, stop, name === "wheel" ? { passive: true } : undefined);
    }
    const label = document.createElement("span");
    label.className = "nt-float-label";
    const makeButton = (action, text, title, extraClass) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.act = action;
        button.textContent = text;
        button.title = title;
        if (extraClass) button.className = extraClass;
        button.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (action === "out") setPinScale(state.node, state.zoomPercent - SCALE_STEP);
            else if (action === "in") setPinScale(state.node, state.zoomPercent + SCALE_STEP);
            else if (action === "close") unpinNode(state.node);
        });
        return button;
    };
    const out = makeButton("out", "−", "", "");
    const plus = makeButton("in", "+", "", "");
    const close = makeButton("close", "✕", "", "nt-float-close");
    const pct = document.createElement("input");
    pct.type = "text";
    pct.className = "nt-float-pct";
    pct.inputMode = "decimal";
    pct.spellcheck = false;
    pct.autocomplete = "off";
    pct.title = L("zoomInputTip");
    pct.setAttribute("aria-label", L("zoomInputTip"));
    const currentPercent = () => `${Math.round(state.zoomPercent * 100)}%`;
    const commit = () => {
        const raw = String(pct.value || "").replace(/%/g, "").trim();
        const value = Number(raw);
        if (
            !Number.isFinite(value) ||
            value < MIN_SCALE * 100 - 1e-6 ||
            value > MAX_SCALE * 100 + 1e-6
        ) {
            pct.value = currentPercent();
            return;
        }
        setPinScale(state.node, value / 100);
        pct.value = currentPercent();
    };
    pct.addEventListener("focus", () => {
        try {
            pct.select();
        } catch (err) {
            void 0;
        }
    });
    pct.addEventListener("change", commit);
    pct.addEventListener("blur", commit);
    pct.addEventListener("keydown", (event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
            event.preventDefault();
            pct.blur();
        } else if (event.key === "Escape") {
            event.preventDefault();
            pct.value = currentPercent();
            pct.blur();
        }
    });
    pct.addEventListener("keyup", (event) => event.stopPropagation());
    bar.append(label, createModeSwitch("pin", (mode) => switchNodeMode(node, mode)), out, pct, plus, close);
    host.appendChild(bar);
    state.toolbar = bar;
    state.toolbarEls = { label, out, pct, plus, close };
    updateToolbar(node, state, true);
}

function updateToolbar(node, state, remeasure = false) {
    const bar = state.toolbar;
    if (!bar || !bar.isConnected) return;
    const els = state.toolbarEls || {};
    const labelText = L("pinStatus");
    if (els.label && els.label.textContent !== labelText) {
        els.label.textContent = labelText;
        remeasure = true;
    }
    if (els.out) els.out.title = L("zoomOut");
    if (els.plus) els.plus.title = L("zoomIn");
    if (els.pct) {
        const text = `${Math.round(state.zoomPercent * 100)}%`;
        if (document.activeElement !== els.pct && els.pct.value !== text) {
            els.pct.value = text;
            remeasure = true;
        }
        els.pct.title = L("zoomInputTip");
    }
    if (els.close) els.close.title = L("closeTip");
    if (els.out) els.out.disabled = state.zoomPercent <= MIN_SCALE + 1e-6;
    if (els.plus) els.plus.disabled = state.zoomPercent >= MAX_SCALE - 1e-6;
    if (remeasure || !state.toolbarWidth || !state.toolbarHeight) {
        const rect = bar.getBoundingClientRect();
        state.toolbarWidth = rect.width;
        state.toolbarHeight = rect.height;
    }
    updateToolbarPosition(state);
}

function updateToolbarPosition(state) {
    const bar = state.toolbar;
    if (!bar || !bar.isConnected) return;
    const cv = currentCanvas();
    if (!cv?.canvas) return;
    const node = state.node;
    if (!node) return;
    const canvasRect = cv.canvas.getBoundingClientRect();
    const width = state.toolbarWidth || 0;
    const height = state.toolbarHeight || 0;
    if (!width || !height) return;
    const size = node.renderingSize || node.size;
    const bodyHeight = node.flags?.collapsed ? 0 : Math.max(0, size[1]);
    const dsScale = Number(cv.ds?.scale) || 1;
    let x = canvasRect.left + state.anchorX;
    let y = canvasRect.top + state.anchorY + (state.titleH + bodyHeight) * state.scale * dsScale + 8;
    const maxX = Math.max(8, window.innerWidth - width - 8);
    const maxY = Math.max(8, window.innerHeight - height - 8);
    if (y > maxY) {
        y = canvasRect.top + state.anchorY - height - 8;
    }
    x = Math.round(Math.min(Math.max(8, x), maxX));
    y = Math.round(Math.min(Math.max(8, y), maxY));
    const left = `${x}px`;
    const top = `${y}px`;
    if (bar.style.left !== left) bar.style.left = left;
    if (bar.style.top !== top) bar.style.top = top;
}

function removeToolbar(state) {
    try {
        state.toolbar?.remove();
    } catch (err) {
        void 0;
    }
    state.toolbar = null;
    state.toolbarEls = null;
    state.toolbarWidth = 0;
    state.toolbarHeight = 0;
}

function createMoveToolbar(node, state) {
    ensureToolbarStyle();
    const host = ensureToolbarHost();
    const bar = document.createElement("div");
    bar.className = "nt-float-toolbar nt-temp-toolbar";
    bar.dataset.nodeId = String(node.id);
    const stop = (event) => event.stopPropagation();
    for (const name of ["pointerdown", "mousedown", "click", "dblclick", "wheel", "contextmenu"]) {
        bar.addEventListener(name, stop, name === "wheel" ? { passive: true } : undefined);
    }
    const label = document.createElement("span");
    label.className = "nt-float-label";
    const close = document.createElement("button");
    close.type = "button";
    close.dataset.act = "close";
    close.className = "nt-float-close";
    close.textContent = "✕";
    close.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        endMoveNode(state.node);
    });
    bar.append(label, createModeSwitch("temp", (mode) => switchNodeMode(node, mode)), close);
    host.appendChild(bar);
    state.toolbar = bar;
    state.toolbarEls = { label, close };
    state.toolbarWidth = 0;
    state.toolbarHeight = 0;
    updateMoveToolbar(state, true);
}

function updateMoveToolbar(state, remeasure = false) {
    const bar = state.toolbar;
    if (!bar || !bar.isConnected) return;
    const els = state.toolbarEls || {};
    const labelText = L("moveStatus");
    if (els.label && els.label.textContent !== labelText) {
        els.label.textContent = labelText;
        remeasure = true;
    }
    if (els.close) els.close.title = L("closeTip");
    if (remeasure || !state.toolbarWidth || !state.toolbarHeight) {
        const rect = bar.getBoundingClientRect();
        state.toolbarWidth = rect.width;
        state.toolbarHeight = rect.height;
    }
    updateMoveToolbarPosition(state);
}

function updateMoveToolbarPosition(state) {
    const bar = state.toolbar;
    if (!bar || !bar.isConnected) return;
    const cv = currentCanvas();
    const node = state.node;
    if (!cv?.canvas || !node?.pos) return;
    const canvasRect = cv.canvas.getBoundingClientRect();
    const width = state.toolbarWidth || 0;
    const height = state.toolbarHeight || 0;
    if (!width || !height) return;
    const ds = cv.ds;
    const dsScale = Number(ds?.scale) || 1;
    const size = node.renderingSize || node.size || [0, 0];
    const bodyHeight = node.flags?.collapsed ? 0 : Math.max(0, Number(size[1]) || 0);
    const titleH = Number(state.titleH) || 0;
    const left = canvasRect.left + (node.pos[0] + (ds?.offset?.[0] || 0)) * dsScale;
    const below = canvasRect.top + (node.pos[1] + bodyHeight + (ds?.offset?.[1] || 0)) * dsScale + 8;
    const above = canvasRect.top + (node.pos[1] - titleH + (ds?.offset?.[1] || 0)) * dsScale - height - 8;
    const maxX = Math.max(8, window.innerWidth - width - 8);
    const maxY = Math.max(8, window.innerHeight - height - 8);
    let x = left;
    let y = below > maxY ? above : below;
    x = Math.round(Math.min(Math.max(8, x), maxX));
    y = Math.round(Math.min(Math.max(8, y), maxY));
    const leftStyle = `${x}px`;
    const topStyle = `${y}px`;
    if (bar.style.left !== leftStyle) bar.style.left = leftStyle;
    if (bar.style.top !== topStyle) bar.style.top = topStyle;
}

function restoreDomLayers() {
    for (const wrap of hiddenDomWrappers) {
        try {
            wrap.classList.remove(DOM_HIDE_CLASS);
        } catch (err) {
            void 0;
        }
    }
    hiddenDomWrappers.clear();
}

function syncDomLayers() {
    const cv = currentCanvas();
    if (!cv || !cv.canvas || !cv.graph || !pins.size) {
        restoreDomLayers();
        return;
    }
    const canvasRect = cv.canvas.getBoundingClientRect();
    const scale = cv.ds.scale;
    if (!Number.isFinite(scale) || scale <= 0) return;
    ensureDomStyle();
    const keep = new Set();
    const rects = [];
    for (const [node, state] of pins) {
        if (!node || node.graph !== cv.graph) continue;
        const size = node.renderingSize || node.size;
        const bodyHeight = node.flags?.collapsed ? 0 : size[1];
        const left = canvasRect.left + state.anchorX;
        const top = canvasRect.top + state.anchorY;
        const width = size[0] * state.scale * scale;
        const height = (state.titleH + bodyHeight) * state.scale * scale;
        rects.push([left, top, left + width, top + height]);
        for (const widget of node.widgets || []) {
            const el = widget?.element;
            if (!el) continue;
            let wrap = null;
            try {
                wrap = el.closest?.(".dom-widget") || el.parentElement;
            } catch (err) {
                wrap = null;
            }
            if (wrap) keep.add(wrap);
        }
    }
    if (!rects.length) {
        restoreDomLayers();
        return;
    }
    const desired = new Set();
    for (const wrap of document.querySelectorAll(".dom-widget")) {
        let ownedByPinned = false;
        for (const own of keep) {
            if (own === wrap || own.contains(wrap)) {
                ownedByPinned = true;
                break;
            }
        }
        if (ownedByPinned) continue;
        const r = wrap.getBoundingClientRect();
        if (!(r.width > 0 && r.height > 0)) continue;
        for (const [x1, y1, x2, y2] of rects) {
            if (r.left < x2 - 1 && r.right > x1 + 1 && r.top < y2 - 1 && r.bottom > y1 + 1) {
                desired.add(wrap);
                break;
            }
        }
    }
    for (const wrap of [...hiddenDomWrappers]) {
        if (!desired.has(wrap) || !wrap.isConnected) {
            try {
                wrap.classList.remove(DOM_HIDE_CLASS);
            } catch (err) {
                void 0;
            }
            hiddenDomWrappers.delete(wrap);
        }
    }
    for (const wrap of desired) {
        if (hiddenDomWrappers.has(wrap)) continue;
        try {
            wrap.classList.add(DOM_HIDE_CLASS);
            hiddenDomWrappers.add(wrap);
        } catch (err) {
            void 0;
        }
    }
}

function restoreDomElement(el, state) {
    const record = state.domOriginals.get(el);
    if (!record) return;
    try {
        el.style.transformOrigin = record.transformOrigin ?? "";
        el.style.scale = record.scale ?? "";
        el.style.translate = record.translate ?? "";
    } catch (err) {
        void 0;
    }
    state.domOriginals.delete(el);
}

function restoreDomWidgetScales(state) {
    for (const el of [...state.domOriginals.keys()]) restoreDomElement(el, state);
}

function syncDomWidgetScale(node, state) {
    const cv = currentCanvas();
    const ds = cv?.ds;
    if (!cv?.canvas || !ds || node.graph !== cv.graph) return;
    const canvasRect = cv.canvas.getBoundingClientRect();
    const bodyLeft = canvasRect.left + (node.pos[0] + ds.offset[0]) * ds.scale;
    const bodyTop = canvasRect.top + (node.pos[1] + ds.offset[1]) * ds.scale;
    for (const widget of node.widgets || []) {
        const el = widget?.element;
        if (!el) continue;
        let wrap = null;
        try {
            wrap = el.closest?.(".dom-widget") || el.parentElement;
        } catch (err) {
            wrap = null;
        }
        if (!wrap || wrap === el || !el.isConnected) continue;
        const rect = wrap.getBoundingClientRect();
        if (!(rect.width > 0 && rect.height > 0)) continue;
        if (state.scale === 1) {
            restoreDomElement(el, state);
            continue;
        }
        if (!state.domOriginals.has(el)) {
            state.domOriginals.set(el, {
                transformOrigin: el.style.transformOrigin || "",
                scale: el.style.scale || "",
                translate: el.style.translate || "",
            });
        }
        const localX = (rect.left - bodyLeft) / ds.scale;
        const localY = (rect.top - bodyTop) / ds.scale;
        try {
            if (el.style.transformOrigin !== "0 0") el.style.transformOrigin = "0 0";
            const nextScale = String(state.scale);
            if (el.style.scale !== nextScale) el.style.scale = nextScale;
            const nextTranslate = `${(state.scale - 1) * localX}px ${(state.scale - 1) * localY}px`;
            if (el.style.translate !== nextTranslate) el.style.translate = nextTranslate;
        } catch (err) {
            void 0;
        }
    }
}

function makeEventProxy(event, state) {
    if (!event || Math.abs(state.scale - 1) < 1e-6) return event;
    if (!Number.isFinite(event.canvasX) || !Number.isFinite(event.canvasY)) return event;
    const node = state.node;
    if (!node?.pos) return event;
    const bound = new Map();
    return new Proxy(event, {
        get(target, prop) {
            if (prop === "canvasX") {
                return node.pos[0] + (target.canvasX - node.pos[0]) / state.scale;
            }
            if (prop === "canvasY") {
                return node.pos[1] + (target.canvasY - node.pos[1]) / state.scale;
            }
            const value = Reflect.get(target, prop, target);
            if (typeof value === "function") {
                let fn = bound.get(prop);
                if (!fn) {
                    fn = value.bind(target);
                    bound.set(prop, fn);
                }
                return fn;
            }
            return value;
        },
        set(target, prop, value) {
            target[prop] = value;
            return true;
        },
    });
}

function mapLocal(local, state) {
    if (!Array.isArray(local) || Math.abs(state.scale - 1) < 1e-6) return local;
    return [local[0] / state.scale, local[1] / state.scale];
}

function wrapLocalHook(original, state) {
    return function (event, local, canvas) {
        if (Math.abs(state.scale - 1) < 1e-6) return original.apply(this, arguments);
        const args = Array.from(arguments);
        args[0] = makeEventProxy(event, state);
        if (Array.isArray(local)) args[1] = mapLocal(local, state);
        return original.apply(this, args);
    };
}

function wrapPositionMethod(original, state) {
    return function () {
        const result = original.apply(this, arguments);
        if (state.layoutDepth > 0 || Math.abs(state.scale - 1) < 1e-6 || !Array.isArray(result)) return result;
        const pos = this.pos;
        return [pos[0] + (result[0] - pos[0]) * state.scale, pos[1] + (result[1] - pos[1]) * state.scale];
    };
}

function wrapWidget(original, state) {
    return function (arg) {
        if (!arg || Math.abs(state.scale - 1) < 1e-6) return original.apply(this, arguments);
        const args = Array.from(arguments);
        args[0] = Object.assign({}, arg, { e: makeEventProxy(arg.e, state) });
        return original.apply(this, args);
    };
}

function wrapWidgetMouse(original, state) {
    return function (event, local, node) {
        if (Math.abs(state.scale - 1) < 1e-6) return original.apply(this, arguments);
        const args = Array.from(arguments);
        args[0] = makeEventProxy(event, state);
        if (Array.isArray(local)) args[1] = mapLocal(local, state);
        return original.apply(this, args);
    };
}

function installNodeHooks(node, state) {
    const methodFactories = {
        isPointInside(original) {
            return function (x, y) {
                if (Math.abs(state.scale - 1) < 1e-6) return original.call(this, x, y);
                const p = this.pos;
                return original.call(this, p[0] + (x - p[0]) / state.scale, p[1] + (y - p[1]) / state.scale);
            };
        },
        getWidgetOnPos(original) {
            return function (x, y, includeDisabled) {
                if (Math.abs(state.scale - 1) < 1e-6) return original.call(this, x, y, includeDisabled);
                const p = this.pos;
                return original.call(
                    this,
                    p[0] + (x - p[0]) / state.scale,
                    p[1] + (y - p[1]) / state.scale,
                    includeDisabled
                );
            };
        },
        findResizeDirection(original) {
            return function (x, y) {
                let direction;
                if (Math.abs(state.scale - 1) < 1e-6) direction = original.call(this, x, y);
                else {
                    const p = this.pos;
                    direction = original.call(this, p[0] + (x - p[0]) / state.scale, p[1] + (y - p[1]) / state.scale);
                }
                const cv = currentCanvas();
                const down = cv?.pointer?.eDown;
                if (direction && down && down !== state.resizeDown) {
                    state.resizeDown = down;
                    state.resizeSession = {
                        x: this.pos[0],
                        y: this.pos[1],
                        width: this.size[0],
                        height: this.size[1],
                    };
                }
                return direction;
            };
        },
        getInputPos: (original) => wrapPositionMethod(original, state),
        getOutputPos: (original) => wrapPositionMethod(original, state),
        getInputSlotPos: (original) => wrapPositionMethod(original, state),
        getOutputSlotPos: (original) => wrapPositionMethod(original, state),
        onMouseDown: (original) => wrapLocalHook(original, state),
        onMouseMove: (original) => wrapLocalHook(original, state),
        onMouseUp: (original) => wrapLocalHook(original, state),
        onDblClick: (original) => wrapLocalHook(original, state),
        onNodeTitleDblClick: (original) => wrapLocalHook(original, state),
        setSize(original) {
            return function (size) {
                const cv = currentCanvas();
                const session = state.resizeSession;
                const k = state.scale;
                if (
                    k &&
                    Math.abs(k - 1) > 1e-6 &&
                    state.layoutDepth === 0 &&
                    session &&
                    cv?.resizing_node === this &&
                    Array.isArray(size) &&
                    size.length >= 2
                ) {
                    const rawW = Number(size[0]);
                    const rawH = Number(size[1]);
                    if (Number.isFinite(rawW) && Number.isFinite(rawH)) {
                        const rawX = this.pos[0];
                        const rawY = this.pos[1];
                        let nextW = session.width + (rawW - session.width) / k;
                        let nextH = session.height + (rawH - session.height) / k;
                        try {
                            const minimum = this.computeSize?.();
                            if (Array.isArray(minimum)) {
                                if (Number.isFinite(minimum[0])) nextW = Math.max(nextW, minimum[0]);
                                if (Number.isFinite(minimum[1])) nextH = Math.max(nextH, minimum[1]);
                            }
                        } catch (err) {
                            void 0;
                        }
                        const nextX = rawX;
                        const nextY = rawY;
                        if (Math.abs(nextX - rawX) > 1e-6 || Math.abs(nextY - rawY) > 1e-6) {
                            this.pos = [nextX, nextY];
                        }
                        return original.call(this, [nextW, nextH]);
                    }
                }
                return original.apply(this, arguments);
            };
        },
        arrange(original) {
            return function () {
                state.layoutDepth++;
                try {
                    return original.apply(this, arguments);
                } finally {
                    state.layoutDepth--;
                }
            };
        },
    };
    for (const [name, factory] of Object.entries(methodFactories)) {
        const original = node[name];
        if (typeof original !== "function") continue;
        const hadOwn = Object.prototype.hasOwnProperty.call(node, name);
        try {
            node[name] = factory(original);
            state.methodRestores.push({ node, name, original, hadOwn });
        } catch (err) {
            void 0;
        }
    }
    state.wrappedWidgets = new WeakSet();
    state.wrappedButtons = new WeakSet();
    syncWidgetWraps(node, state);
    syncTitleButtonWraps(node, state);
}

function syncWidgetWraps(node, state) {
    for (const widget of node.widgets || []) {
        if (!widget || state.wrappedWidgets.has(widget)) continue;
        state.wrappedWidgets.add(widget);
        const wrapMethod = (name, factory) => {
            const original = widget[name];
            if (typeof original !== "function") return;
            const hadOwn = Object.prototype.hasOwnProperty.call(widget, name);
            try {
                widget[name] = factory(original, state);
                state.widgetRestores.push({ widget, name, original, hadOwn });
            } catch (err) {
                void 0;
            }
        };
        wrapMethod("onClick", wrapWidget);
        wrapMethod("onDrag", wrapWidget);
        wrapMethod("mouse", wrapWidgetMouse);
    }
}

function syncTitleButtonWraps(node, state) {
    for (const btn of node.title_buttons || []) {
        if (!btn || state.wrappedButtons.has(btn) || typeof btn.isPointInside !== "function") continue;
        state.wrappedButtons.add(btn);
        const original = btn.isPointInside;
        const hadOwn = Object.prototype.hasOwnProperty.call(btn, "isPointInside");
        try {
            btn.isPointInside = function (x, y) {
                if (Math.abs(state.scale - 1) < 1e-6) return original.call(this, x, y);
                return original.call(this, x / state.scale, y / state.scale);
            };
            state.buttonRestores.push({ btn, original, hadOwn });
        } catch (err) {
            void 0;
        }
    }
}

function restoreNodeHooks(state) {
    for (const entry of [...state.widgetRestores].reverse()) {
        try {
            if (entry.hadOwn) entry.widget[entry.name] = entry.original;
            else delete entry.widget[entry.name];
        } catch (err) {
            void 0;
        }
    }
    state.widgetRestores.length = 0;
    for (const entry of [...state.buttonRestores].reverse()) {
        try {
            if (entry.hadOwn) entry.btn.isPointInside = entry.original;
            else delete entry.btn.isPointInside;
        } catch (err) {
            void 0;
        }
    }
    state.buttonRestores.length = 0;
    for (const entry of [...state.methodRestores].reverse()) {
        try {
            if (entry.hadOwn) entry.node[entry.name] = entry.original;
            else delete entry.node[entry.name];
        } catch (err) {
            void 0;
        }
    }
    state.methodRestores.length = 0;
}

function refreshButtons() {
    const cv = currentCanvas();
    const graph = cv?.graph;
    if (!cv || !graph) return;
    ensureCanvasHooks(cv);
    if (!serializeGuardInstalled) installSerializeGuard();

    let changed = false;
    for (const [node, state] of [...pins]) {
        if (nodePresentInGraph(node, cv)) continue;
        const replacement = findReplacementPinNode(node, state, graph);
        if (replacement) {
            transferPin(node, state, replacement, cv);
            changed = true;
            continue;
        }
        cleanupPin(node, state, true);
        changed = true;
    }
    for (const [node, state] of [...moves]) {
        if (nodePresentInGraph(node, cv)) continue;
        const replacement = findReplacementPinNode(node, state, graph);
        if (replacement) {
            transferMove(node, state, replacement, cv);
            changed = true;
            continue;
        }
        cleanupMove(node, state, true);
        changed = true;
    }

    const selected = selectionSet(cv);
    for (const node of graph._nodes || []) {
        if (refreshButton(node, selected)) changed = true;
    }
    for (const [node, state] of pins) {
        if (!node || node.graph !== graph) continue;
        syncWidgetWraps(node, state);
        syncTitleButtonWraps(node, state);
        updateToolbar(node, state);
    }
    for (const state of moves.values()) {
        if (state.node?.pos) {
            state.currentX = state.node.pos[0];
            state.currentY = state.node.pos[1];
        }
        updateMoveToolbar(state);
    }
    if (changed) cv.setDirty?.(true, true);
    if (pins.size || moves.size) ensureRaf();
    else stopRaf();
    syncDomLayers();
    syncAllDomWidgetScales();
}

function tick() {
    rafId = 0;
    let changed = false;
    try {
        changed = syncPins();
    } catch (err) {
        console.warn(LOG, err);
    }
    if (changed) {
        for (const state of pins.values()) updateToolbarPosition(state);
    }
    const cv = currentCanvas();
    for (const state of moves.values()) {
        updateMoveToolbarPosition(state);
        if (nodePresentInGraph(state.node, cv) && state.node?.pos) {
            state.currentX = state.node.pos[0];
            state.currentY = state.node.pos[1];
        }
    }
    const now = Date.now();
    if (changed || now - lastDomSync > 100) {
        lastDomSync = now;
        syncDomLayers();
        syncAllDomWidgetScales();
    }
    if (pins.size || moves.size) rafId = requestAnimationFrame(tick);
}

function ensureRaf() {
    if (!rafId) rafId = requestAnimationFrame(tick);
}

function stopRaf() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
}

function syncAllDomWidgetScales() {
    for (const [node, state] of pins) syncDomWidgetScale(node, state);
}

function syncPins(renderOnly = false) {
    const cv = currentCanvas();
    const graph = cv?.graph;
    const ds = cv?.ds;
    let changed = false;
    if (!cv || !graph || !ds || !Number.isFinite(ds.scale) || ds.scale <= 0) return changed;
    for (const [node, state] of [...pins]) {
        if (!nodePresentInGraph(node, cv)) {
            const replacement = findReplacementPinNode(node, state, graph);
            if (replacement) {
                transferPin(node, state, replacement, cv);
                changed = true;
            } else {
                cleanupPin(node, state, true);
                changed = true;
            }
            continue;
        }
        const targetScale = state.screenScale / ds.scale;
        if (Number.isFinite(targetScale) && Math.abs(state.scale - targetScale) > 1e-9) {
            state.scale = targetScale;
            changed = true;
        }
        const px = node.pos[0];
        const py = node.pos[1];
        if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
        if (!cv.pointer?.eDown) {
            state.resizeDown = null;
            state.resizeSession = null;
        }
        const userMoving = isUserPositioning(cv, node);
        if (renderOnly && (userMoving || state.wasUserMoving)) continue;
        if (Math.abs(px - state.lastX) > 1e-6 || Math.abs(py - state.lastY) > 1e-6) {
            if (userMoving || state.wasUserMoving) {
                state.titleH = titleHeightOf(node);
                state.anchorX = (px + ds.offset[0]) * ds.scale;
                state.anchorY = (py - state.titleH * state.scale + ds.offset[1]) * ds.scale;
                state.lastX = px;
                state.lastY = py;
                changed = true;
                state.wasUserMoving = userMoving;
                continue;
            }
            state.lastX = px;
            state.lastY = py;
        } else if (userMoving) {
            state.wasUserMoving = true;
        } else {
            state.wasUserMoving = false;
        }
        const nx = state.anchorX / ds.scale - ds.offset[0];
        const ny = state.anchorY / ds.scale - ds.offset[1] + state.titleH * state.scale;
        if (Math.abs(nx - px) <= 1e-4 && Math.abs(ny - py) <= 1e-4) continue;
        node.pos = [nx, ny];
        state.lastX = nx;
        state.lastY = ny;
        if (!renderOnly) cv.setDirty?.(true, true);
        changed = true;
    }
    return changed;
}

function installSerializeGuard() {
    if (serializeGuardInstalled) return;
    let proto = null;
    try {
        proto = Object.getPrototypeOf(app.graph);
    } catch (err) {
        proto = null;
    }
    if (!proto || typeof proto.serialize !== "function") return;
    const original = proto.serialize;
    if (original.__ntFloatSerializeGuard) {
        serializeGuardInstalled = true;
        return;
    }
    const wrapped = function () {
        const restore = [];
        for (const [node, state] of pins) {
            try {
                if (!node?.pos) continue;
                const liveX = node.pos[0];
                const liveY = node.pos[1];
                if (liveX === state.origX && liveY === state.origY) continue;
                restore.push({ node, state, liveX, liveY });
                node.pos = [state.origX, state.origY];
            } catch (err) {
                void 0;
            }
        }
        const moveRestore = [];
        for (const [node, state] of moves) {
            try {
                if (!node?.pos) continue;
                const liveX = node.pos[0];
                const liveY = node.pos[1];
                if (liveX === state.origX && liveY === state.origY) continue;
                moveRestore.push({ node, liveX, liveY });
                node.pos = [state.origX, state.origY];
            } catch (err) {
                void 0;
            }
        }
        try {
            return original.apply(this, arguments);
        } finally {
            for (const entry of restore.reverse()) {
                try {
                    entry.node.pos = [entry.liveX, entry.liveY];
                    entry.state.lastX = entry.liveX;
                    entry.state.lastY = entry.liveY;
                } catch (err) {
                    void 0;
                }
            }
            for (const entry of moveRestore.reverse()) {
                try {
                    entry.node.pos = [entry.liveX, entry.liveY];
                } catch (err) {
                    void 0;
                }
            }
        }
    };
    wrapped.__ntFloatSerializeGuard = true;
    proto.serialize = wrapped;
    serializeGuardInstalled = true;
}

function cleanupPin(node, state, restorePosition) {
    if (!state) return;
    if (pins.get(node) === state) pins.delete(node);
    removeToolbar(state);
    restoreDomWidgetScales(state);
    restoreNodeHooks(state);
    if (restorePosition && node) {
        try {
            if (node.pos && (Math.abs(node.pos[0] - state.origX) > 1e-6 || Math.abs(node.pos[1] - state.origY) > 1e-6)) {
                node.pos = [state.origX, state.origY];
            }
        } catch (err) {
            void 0;
        }
    }
    state.domOriginals.clear();
}

function cleanupMove(node, state, restorePosition) {
    if (!state) return;
    if (moves.get(node) === state) moves.delete(node);
    removeToolbar(state);
    if (restorePosition && node?.pos && Number.isFinite(state.origX) && Number.isFinite(state.origY)) {
        try {
            if (Math.abs(node.pos[0] - state.origX) > 1e-6 || Math.abs(node.pos[1] - state.origY) > 1e-6) {
                node.pos = [state.origX, state.origY];
            }
        } catch (err) {
            void 0;
        }
    }
}

function startMoveNode(node) {
    try {
        const cv = currentCanvas();
        if (!nodeInCanvas(node, cv)) {
            toast("warn", L("failedMove"), "");
            return false;
        }
        if (moves.has(node)) return true;
        if (pins.has(node)) {
            toast("warn", L("nodeFixed"), "");
            return false;
        }
        if (node.pinned) {
            toast("warn", L("nodePinned"), "");
            return false;
        }
        const px = Number(node.pos?.[0]);
        const py = Number(node.pos?.[1]);
        if (!Number.isFinite(px) || !Number.isFinite(py)) return false;
        const state = {
            node,
            origX: px,
            origY: py,
            currentX: px,
            currentY: py,
            lastZoomPercent: DEFAULT_SCREEN_PERCENT,
            titleH: titleHeightOf(node),
            toolbar: null,
            toolbarEls: null,
            toolbarWidth: 0,
            toolbarHeight: 0,
            graphId: String(cv.graph.id ?? cv.graph.rootGraph?.id ?? ""),
        };
        moves.set(node, state);
        ensureButton(node);
        createMoveToolbar(node, state);
        refreshButton(node, selectionSet(cv));
        ensureRaf();
        cv.setDirty?.(true, true);
        toast("success", L("toastMoveOn"), L("toastMoveOnDetail", nodeName(node)));
        return true;
    } catch (err) {
        console.warn(LOG, err);
        toast("error", L("failedMove"), String(err));
        return false;
    }
}

function endMoveNode(node) {
    const state = moves.get(node);
    if (!state) return false;
    cleanupMove(node, state, true);
    refreshButton(node, selectionSet());
    const cv = currentCanvas();
    cv?.setDirty?.(true, true);
    if (pins.size || moves.size) ensureRaf();
    else stopRaf();
    toast("success", L("toastMoveOff"), nodeName(node));
    return true;
}

function pinNode(node) {
    try {
        const cv = currentCanvas();
        if (!nodeInCanvas(node, cv)) {
            toast("warn", L("failed"), "");
            return false;
        }
        if (pins.has(node)) return true;
        if (moves.has(node)) {
            toast("warn", L("nodeMoving"), "");
            return false;
        }
        const ds = cv.ds;
        if (!ds || !Number.isFinite(ds.scale) || ds.scale <= 0) return false;
        const px = node.pos[0];
        const py = node.pos[1];
        const titleH = titleHeightOf(node);
        const baseDSScale = ds.scale;
        const zoomPercent = DEFAULT_SCREEN_PERCENT;
        const screenScale = baseDSScale * zoomPercent;
        const scale = screenScale / baseDSScale;
        const state = {
            node,
            zoomPercent,
            baseDSScale,
            screenScale,
            scale,
            titleH,
            origX: px,
            origY: py,
            anchorX: (px + ds.offset[0]) * baseDSScale,
            anchorY: (py - titleH + ds.offset[1]) * baseDSScale,
            lastX: px,
            lastY: py + titleH * (scale - 1),
            toolbar: null,
            toolbarEls: null,
            toolbarWidth: 0,
            toolbarHeight: 0,
            methodRestores: [],
            buttonRestores: [],
            widgetRestores: [],
            wrappedWidgets: new WeakSet(),
            wrappedButtons: new WeakSet(),
            domOriginals: new Map(),
            layoutDepth: 0,
            wasUserMoving: false,
            resizeDown: null,
            resizeSession: null,
            graphId: String(cv.graph.id ?? cv.graph.rootGraph?.id ?? ""),
        };
        pins.set(node, state);
        node.pos = [px, py + titleH * (scale - 1)];
        ensureButton(node);
        ensureCanvasHooks(cv);
        installNodeHooks(node, state);
        createToolbar(node, state);
        refreshButton(node, selectionSet(cv));
        syncDomLayers();
        syncDomWidgetScale(node, state);
        ensureRaf();
        cv.setDirty?.(true, true);
        toast("success", L("toastOn"), L("toastOnDetail", nodeName(node)));
        return true;
    } catch (err) {
        console.warn(LOG, err);
        toast("error", L("failed"), String(err));
        return false;
    }
}

function nodePresentInGraph(node, cv) {
    const graph = cv?.graph;
    return !!(node && graph && node.graph === graph && graph._nodes?.includes(node));
}

function findReplacementPinNode(node, state, graph) {
    if (!node || !graph) return null;
    if (String(graph.id ?? graph.rootGraph?.id ?? "") !== String(state.graphId)) return null;
    const id = String(node.id);
    const type = node.type;
    for (const candidate of graph._nodes || []) {
        if (!candidate || candidate === node) continue;
        if (String(candidate.id) !== id) continue;
        if (type && candidate.type !== type) continue;
        return candidate;
    }
    return null;
}

function isUserPositioning(cv, node) {
    if (!cv) return false;
    if (cv.resizing_node === node) return true;
    if (cv.isDragging) return true;
    return false;
}

function transferPin(oldNode, state, newNode, cv) {
    if (!newNode || pins.has(newNode)) {
        cleanupPin(oldNode, state, true);
        return false;
    }
    restoreNodeHooks(state);
    restoreDomWidgetScales(state);
    state.domOriginals.clear();
    pins.delete(oldNode);
    state.node = newNode;
    state.titleH = titleHeightOf(newNode);
    state.wasUserMoving = false;
    pins.set(newNode, state);
    ensureButton(newNode);
    ensureCanvasHooks(cv);
    installNodeHooks(newNode, state);
    if (state.toolbar) state.toolbar.dataset.nodeId = String(newNode.id);
    const ds = cv?.ds;
    if (ds && Number.isFinite(ds.scale) && ds.scale > 0) {
        state.scale = state.screenScale / ds.scale;
        const nx = state.anchorX / ds.scale - ds.offset[0];
        const ny = state.anchorY / ds.scale - ds.offset[1] + state.titleH * state.scale;
        newNode.pos = [nx, ny];
        state.lastX = nx;
        state.lastY = ny;
    }
    refreshButton(newNode, selectionSet(cv));
    updateToolbar(newNode, state, true);
    syncDomWidgetScale(newNode, state);
    cv?.setDirty?.(true, true);
    ensureRaf();
    return true;
}

function transferMove(oldNode, state, newNode, cv) {
    if (
        !newNode ||
        (moves.has(newNode) && moves.get(newNode) !== state)
    ) {
        cleanupMove(oldNode, state, true);
        return false;
    }
    const targetX = Number.isFinite(state.currentX) ? state.currentX : Number(oldNode?.pos?.[0]);
    const targetY = Number.isFinite(state.currentY) ? state.currentY : Number(oldNode?.pos?.[1]);
    moves.delete(oldNode);
    state.node = newNode;
    state.titleH = titleHeightOf(newNode);
    moves.set(newNode, state);
    ensureButton(newNode);
    if (Number.isFinite(targetX) && Number.isFinite(targetY)) {
        try {
            newNode.pos = [targetX, targetY];
            state.currentX = targetX;
            state.currentY = targetY;
        } catch (err) {
            void 0;
        }
    }
    if (state.toolbar) state.toolbar.dataset.nodeId = String(newNode.id);
    refreshButton(newNode, selectionSet(cv));
    updateMoveToolbar(state, true);
    cv?.setDirty?.(true, true);
    ensureRaf();
    return true;
}

function unpinNode(node) {
    const state = pins.get(node);
    if (!state) return false;
    cleanupPin(node, state, true);
    refreshButton(node, selectionSet());
    const cv = currentCanvas();
    cv?.setDirty?.(true, true);
    syncDomLayers();
    if (pins.size || moves.size) ensureRaf();
    else stopRaf();
    toast("success", L("toastOff"), nodeName(node));
    return true;
}

function convertPinToMove(node) {
    const state = pins.get(node);
    if (!state) return false;
    const cv = currentCanvas();
    const ds = cv?.ds;
    if (!cv || !nodeInCanvas(node, cv) || !ds || !Number.isFinite(ds.scale) || ds.scale <= 0) return false;
    const titleH = titleHeightOf(node);
    const k = state.screenScale / ds.scale;
    const titleScreenX = (node.pos[0] + ds.offset[0]) * ds.scale;
    const titleScreenY = (node.pos[1] - titleH * k + ds.offset[1]) * ds.scale;
    const nx = titleScreenX / ds.scale - ds.offset[0];
    const ny = titleScreenY / ds.scale - ds.offset[1] + titleH;
    cleanupPin(node, state, false);
    node.pos = [nx, ny];
    const moveState = {
        node,
        origX: state.origX,
        origY: state.origY,
        currentX: nx,
        currentY: ny,
        lastZoomPercent: state.zoomPercent,
        titleH,
        toolbar: null,
        toolbarEls: null,
        toolbarWidth: 0,
        toolbarHeight: 0,
        graphId: String(cv.graph.id ?? cv.graph.rootGraph?.id ?? ""),
    };
    moves.set(node, moveState);
    ensureButton(node);
    createMoveToolbar(node, moveState);
    refreshButton(node, selectionSet(cv));
    syncDomLayers();
    cv.setDirty?.(true, true);
    ensureRaf();
    return true;
}

function convertMoveToPin(node) {
    const temp = moves.get(node);
    if (!temp) return false;
    const cv = currentCanvas();
    const ds = cv?.ds;
    if (!cv || !nodeInCanvas(node, cv) || !ds || !Number.isFinite(ds.scale) || ds.scale <= 0) return false;
    const titleH = titleHeightOf(node);
    const anchorX = (node.pos[0] + ds.offset[0]) * ds.scale;
    const anchorY = (node.pos[1] - titleH + ds.offset[1]) * ds.scale;
    const zoomPercent = Number.isFinite(temp.lastZoomPercent)
        ? clampScale(temp.lastZoomPercent)
        : DEFAULT_SCREEN_PERCENT;
    const baseDSScale = ds.scale;
    const screenScale = baseDSScale * zoomPercent;
    const scale = screenScale / ds.scale;
    cleanupMove(node, temp, false);
    const state = {
        node,
        zoomPercent,
        baseDSScale,
        screenScale,
        scale,
        titleH,
        origX: temp.origX,
        origY: temp.origY,
        anchorX,
        anchorY,
        lastX: node.pos[0],
        lastY: node.pos[1],
        toolbar: null,
        toolbarEls: null,
        toolbarWidth: 0,
        toolbarHeight: 0,
        methodRestores: [],
        buttonRestores: [],
        widgetRestores: [],
        wrappedWidgets: new WeakSet(),
        wrappedButtons: new WeakSet(),
        domOriginals: new Map(),
        layoutDepth: 0,
        wasUserMoving: false,
        resizeDown: null,
        resizeSession: null,
        graphId: String(cv.graph.id ?? cv.graph.rootGraph?.id ?? ""),
    };
    pins.set(node, state);
    node.pos = [
        anchorX / ds.scale - ds.offset[0],
        anchorY / ds.scale - ds.offset[1] + titleH * scale,
    ];
    state.lastX = node.pos[0];
    state.lastY = node.pos[1];
    ensureButton(node);
    ensureCanvasHooks(cv);
    installNodeHooks(node, state);
    createToolbar(node, state);
    refreshButton(node, selectionSet(cv));
    syncDomWidgetScale(node, state);
    syncDomLayers();
    cv.setDirty?.(true, true);
    ensureRaf();
    return true;
}

function switchNodeMode(node, mode) {
    if (!node) return false;
    if (mode === "temp") {
        if (moves.has(node)) return true;
        if (pins.has(node)) return convertPinToMove(node);
        return startMoveNode(node);
    }
    if (mode === "pin") {
        if (pins.has(node)) return true;
        if (moves.has(node)) return convertMoveToPin(node);
        return pinNode(node);
    }
    return false;
}

function toggleFloatMode(node) {
    if (pins.has(node)) return unpinNode(node);
    if (moves.has(node)) return endMoveNode(node);
    return pinNode(node);
}

function setPinScale(node, value) {
    const state = pins.get(node);
    if (!state) return false;
    const next = clampScale(value);
    if (Math.abs(next - state.zoomPercent) < 1e-6) return false;
    const cv = currentCanvas();
    const ds = cv?.ds;
    if (!ds || !Number.isFinite(ds.scale) || ds.scale <= 0) return false;
    state.zoomPercent = next;
    state.screenScale = state.baseDSScale * next;
    state.scale = state.screenScale / ds.scale;
    if (node?.pos && ds && Number.isFinite(ds.scale) && ds.scale > 0) {
        const nx = state.anchorX / ds.scale - ds.offset[0];
        const ny = state.anchorY / ds.scale - ds.offset[1] + state.titleH * state.scale;
        node.pos = [nx, ny];
        state.lastX = nx;
        state.lastY = ny;
    }
    updateToolbar(node, state);
    syncDomWidgetScale(node, state);
    syncDomLayers();
    cv?.setDirty?.(true, true);
    ensureRaf();
    return true;
}

function itemText(item) {
    try {
        const raw = String(item?.content ?? item?.title ?? item?.label ?? "");
        return raw.replace(/<[^>]*>/g, "").trim();
    } catch (err) {
        return "";
    }
}

function isFloatItem(item) {
    return /^(悬浮节点|取消悬浮|临时移动节点|Float node|Unfloat|Temp move node)/i.test(
        itemText(item).replace(/^[^\p{L}\p{N}]+/u, "")
    );
}

function buildMenuItems(node) {
    if (!node) return [];
    const active = pins.has(node) || moves.has(node);
    return [
        {
            content: `📌 ${active ? L("menuOff") : L("menu")}`,
            callback: () => {
                toggleFloatMode(node);
            },
        },
    ];
}

function patchLegacyMenu() {
    let proto = null;
    try {
        proto = app.canvas?.constructor?.prototype ?? window.LGraphCanvas?.prototype ?? null;
    } catch (err) {
        proto = null;
    }
    if (!proto || typeof proto.getNodeMenuOptions !== "function") return;
    if (proto.getNodeMenuOptions.__ntFloatPatched) return;
    const original = proto.getNodeMenuOptions;
    const wrapped = function (node) {
        const isOuter = !!(
            this &&
            this.constructor &&
            this.constructor.prototype &&
            this.constructor.prototype.getNodeMenuOptions === wrapped
        );
        const options = original.apply(this, arguments) || [];
        if (!isOuter || newMenuApiUsed || !node) return options;
        const out = options.filter((it) => !isFloatItem(it));
        out.push(null, ...buildMenuItems(node));
        return out;
    };
    wrapped.__ntFloatPatched = true;
    proto.getNodeMenuOptions = wrapped;
}

app.registerExtension({
    name: EXT_NAME,

    async setup() {
        installSerializeGuard();
        patchLegacyMenu();
        refreshButtons();
        if (!refreshTimer) refreshTimer = setInterval(refreshButtons, REFRESH_MS);
    },

    nodeCreated(node) {
        ensureButton(node);
    },

    loadedGraphNode(node) {
        ensureButton(node);
    },

    getNodeMenuItems(node) {
        newMenuApiUsed = true;
        return buildMenuItems(node);
    },
});
