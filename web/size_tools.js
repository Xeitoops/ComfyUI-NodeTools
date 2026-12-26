import { app } from "../../scripts/app.js";

const EXT_NAME = "NodeTools.SizeTools";
const LOG = "NodeTools-size";
const STORE_KEY = "NodeTools.SizeTools.clipboard";
const MARK_COLOR = "#ff7a45";
const MARK_STATE = Symbol("nt-size-mark");

let armed = null;
let newMenuApiUsed = false;

const TEXT = {
  zh: {
    copy: "复制节点宽高（右键）",
    paste: "粘贴节点宽高",
    pastePick: "复制节点宽高（点击）",
    noneCopied: "还没有复制过宽高",
    noSelection: "没有选中节点",
    copied: "已复制宽高",
    pasted: "已粘贴宽高",
    copiedDetail: (w, h, n) => (n > 1 ? `${w} × ${h}（${n} 个节点）` : `${w} × ${h}`),
    pastedDetail: (w, h, ok, all) => (all ? `${ok} 个节点 → ${w} × ${h}` : `${ok}/${all} 个节点 → ${w} × ${h}`),
    pickTitle: "左键点一个节点，立即粘贴节点宽高",
    pickSub: (w, h) => `宽高 ${w} × ${h} · 取消：Esc / 右键 / 点空白`,
    pickTargets: (n) => `（已选 ${n} 个，一起粘贴）`,
    doneCount: (n) => `已粘贴 ${n} 个`,
    alreadyDone: "这个节点已经贴过了",
  },
  en: {
    copy: "Copy node size (right-click)",
    paste: "Paste node size",
    pastePick: "Copy node size (click)",
    noneCopied: "No size copied yet",
    noSelection: "No node selected",
    copied: "Size copied",
    pasted: "Size pasted",
    copiedDetail: (w, h, n) => (n > 1 ? `${w} × ${h} (${n} nodes)` : `${w} × ${h}`),
    pastedDetail: (w, h, ok, all) => (all ? `${ok} nodes → ${w} × ${h}` : `${ok}/${all} nodes → ${w} × ${h}`),
    pickTitle: "Left-click a node to paste the size",
    pickSub: (w, h) => `Size ${w} × ${h} · Cancel: Esc / right-click / click empty canvas`,
    pickTargets: (n) => ` (${n} selected, pasted too)`,
    doneCount: (n) => `Pasted ${n}`,
    alreadyDone: "This node was already done",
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
  if (!v) {
    try {
      v = navigator?.language || "";
    } catch (err) {
      v = "";
    }
  }
  return String(v).toLowerCase().startsWith("zh") ? "zh" : "en";
}

function L(key, ...args) {
  const s = TEXT[lang()][key];
  if (typeof s === "function") return s(...args);
  return s;
}

function toast(severity, summary, detail, life = 4500) {
  try {
    const t = app.extensionManager?.toast;
    if (t?.add) {
      t.add({ severity, summary, detail, life });
      return;
    }
  } catch (err) {
  }
  const fn = severity === "error" ? console.error : console.log;
  fn(`[${LOG}]`, summary, detail ?? "");
}

function selectedNodes() {
  const out = [];
  const seen = new Set();
  const add = (n) => {
    if (n && n.id !== undefined && !seen.has(n.id)) {
      seen.add(n.id);
      out.push(n);
    }
  };
  const sel = app.canvas?.selected_nodes;
  if (sel) {
    for (const n of Object.values(sel)) add(n);
  }
  if (!out.length && Array.isArray(app.graph?._nodes)) {
    for (const n of app.graph._nodes) {
      if (n?.selected) add(n);
    }
  }
  return out;
}

function readSize(node) {
  const s = node?.size;
  if (s === null || s === undefined || typeof s === "string") return null;
  if (!(typeof s.length === "number" || Array.isArray(s))) return null;
  const w = Number(s[0]);
  const h = Number(s[1]);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  return { w: Math.round(w), h: Math.round(h) };
}

let memoryClipboard = null;

function loadClipboard() {
  try {
    const raw = globalThis.localStorage?.getItem(STORE_KEY);
    if (raw) {
      const v = JSON.parse(raw);
      if (v && Number.isFinite(Number(v.w)) && Number.isFinite(Number(v.h)) && v.w > 0 && v.h > 0) {
        const size = { w: Math.round(v.w), h: Math.round(v.h) };
        memoryClipboard = size;
        return size;
      }
    }
  } catch (err) {
  }
  return memoryClipboard;
}

function saveClipboard(size) {
  memoryClipboard = { w: Math.round(size.w), h: Math.round(size.h) };
  try {
    globalThis.localStorage?.setItem(STORE_KEY, JSON.stringify(memoryClipboard));
  } catch (err) {
  }
}

function copySize(contextNode) {
  const sel = selectedNodes();
  const selIds = new Set(sel.map((n) => n.id));
  let targets;
  if (contextNode && selIds.has(contextNode.id)) targets = sel;
  else if (contextNode) targets = [contextNode];
  else targets = sel;
  targets = targets.filter(Boolean);
  if (!targets.length) {
    toast("info", L("noSelection"));
    return null;
  }
  const size = readSize(targets[0]);
  if (!size) {
    toast("warn", L("noSelection"));
    return null;
  }
  saveClipboard(size);
  toast("success", L("copied"), L("copiedDetail", size.w, size.h, targets.length));
  return size;
}

function pasteToNodes(nodes, size) {
  if (!size) return { ok: 0, all: 0 };
  const list = nodes.filter(Boolean);
  let ok = 0;
  try {
    app.canvas?.emitBeforeChange?.();
  } catch (err) {
  }
  try {
    for (const n of list) {
      if (typeof n.setSize === "function") {
        try {
          n.setSize([size.w, size.h]);
          ok++;
        } catch (err) {
        }
      } else if (Array.isArray(n.size)) {
        n.size[0] = size.w;
        n.size[1] = size.h;
        try {
          n.onResize?.(n.size);
        } catch (err) {
        }
        ok++;
      }
      try {
        n.setDirtyCanvas?.(true, true);
      } catch (err) {
      }
    }
  } finally {
    try {
      app.canvas?.emitAfterChange?.();
    } catch (err) {
    }
  }
  try {
    (app.canvas?.graph ?? app.graph)?.setDirtyCanvas?.(true, true);
    app.canvas?.setDirty?.(true, true);
  } catch (err) {
  }
  return { ok, all: list.length };
}

function pasteSize(contextNode) {
  const size = loadClipboard();
  if (!size) {
    toast("info", L("noneCopied"));
    return;
  }
  const sel = selectedNodes();
  const selIds = new Set(sel.map((n) => n.id));
  let targets;
  if (contextNode && selIds.has(contextNode.id)) targets = sel;
  else if (contextNode) targets = [contextNode];
  else targets = sel;
  targets = targets.filter(Boolean);
  if (!targets.length) {
    toast("info", L("noSelection"));
    return;
  }
  const r = pasteToNodes(targets, size);
  toast("success", L("pasted"), L("pastedDetail", size.w, size.h, r.ok, r.all));
}

function canvasElement() {
  try {
    return app.canvasEl ?? app.canvas?.canvas ?? null;
  } catch (err) {
    return null;
  }
}

function pickNodeAt(e, el) {
  const cnv = app.canvas;
  const graph = app.graph;
  if (!cnv || !graph) return null;
  try {
    const rect = el.getBoundingClientRect();
    const ds = cnv.ds ?? { scale: 1, offset: [0, 0] };
    const scale = ds.scale || 1;
    const ox = ds.offset?.[0] ?? 0;
    const oy = ds.offset?.[1] ?? 0;
    const gx = (e.clientX - rect.left) / scale - ox;
    const gy = (e.clientY - rect.top) / scale - oy;
    const nodes = graph._nodes ?? cnv.visible_nodes;
    return graph.getNodeOnPos?.(gx, gy, nodes, 0) ?? null;
  } catch (err) {
    return null;
  }
}

function ensureStyle() {
  if (document.getElementById("nt-size-style")) return;
  const s = document.createElement("style");
  s.id = "nt-size-style";
  s.textContent = `
#nt-size-bar {
  position: fixed; top: 64px; left: 50%; transform: translateX(-50%);
  z-index: 99999; display: flex; align-items: center; gap: 10px;
  padding: 9px 14px; border-radius: 9px; border: 1px solid #ff7a45;
  background: var(--comfy-menu-bg, #1f1f23); color: var(--input-text, #eaeaea);
  font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  font-size: 12.5px; box-shadow: 0 8px 26px rgba(0,0,0,0.45), 0 0 0 3px rgba(255,122,69,0.14);
  pointer-events: none; user-select: none;
}
#nt-size-bar .nt-size-dot { width: 8px; height: 8px; border-radius: 50%; background: #ff7a45; flex: none; }
#nt-size-bar .nt-size-body { display: flex; flex-direction: column; gap: 3px; }
#nt-size-bar .nt-size-msg { font-size: 13px; font-weight: 600; }
#nt-size-bar .nt-size-sub { font-size: 11px; opacity: 0.62; white-space: nowrap; }
#nt-size-bar .nt-size-key {
  display: inline-block; padding: 0 4px; margin: 0 1px;
  border: 1px solid rgba(140,140,140,0.45); border-radius: 3px;
  font-size: 10px; line-height: 14px;
}
`;
  document.head.appendChild(s);
}

function markNode(n) {
  if (!n || n[MARK_STATE]) return;
  const had = Object.prototype.hasOwnProperty.call(n, "onDrawTitleBox");
  const prev = n.onDrawTitleBox;
  n[MARK_STATE] = { had, prev };
  n.onDrawTitleBox = function (ctx, opts) {
    if (typeof prev === "function") {
      try {
        prev.call(this, ctx, opts);
      } catch (err) {
      }
    }
    const o = opts || {};
    const h = typeof o.title_height === "number" ? o.title_height : 30;
    const size = typeof o.box_size === "number" ? o.box_size : 10;
    try {
      ctx.beginPath();
      ctx.fillStyle = MARK_COLOR;
      ctx.arc(h * 0.5, h * -0.5, size * 0.5, 0, Math.PI * 2);
      ctx.fill();
    } catch (err) {
    }
  };
  n.setDirtyCanvas?.(true, true);
}

function unmarkNode(n) {
  const st = n?.[MARK_STATE];
  if (!st) return;
  try {
    if (st.had) n.onDrawTitleBox = st.prev;
    else delete n.onDrawTitleBox;
  } catch (err) {
  }
  delete n[MARK_STATE];
  n.setDirtyCanvas?.(true, true);
}

function showBar(size, oldNodes) {
  document.getElementById("nt-size-bar")?.remove();
  ensureStyle();
  const bar = document.createElement("div");
  bar.id = "nt-size-bar";
  bar.innerHTML = `
    <span class="nt-size-dot"></span>
    <div class="nt-size-body">
      <div class="nt-size-msg">${escapeHtml(L("pickTitle"))}</div>
      <div class="nt-size-sub">${escapeHtml(L("pickSub", size.w, size.h))}</div>
    </div>
  `;
  document.body.appendChild(bar);
}

function updateBar(size, done) {
  const bar = document.getElementById("nt-size-bar");
  if (!bar) return;
  const msg = bar.querySelector(".nt-size-msg");
  if (msg) msg.textContent = `${L("pickTitle")} ${L("doneCount", done)}`;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function disarmPick() {
  if (!armed) return;
  const cur = armed;
  armed = null;
  try {
    cur.el?.removeEventListener("pointerdown", cur.handler, true);
    try { cur.el.style.cursor = cur.cursor; } catch (err) {}
  } catch (err) {
  }
  try {
    window.removeEventListener("keydown", cur.keyHandler, true);
  } catch (err) {
  }
  document.getElementById("nt-size-bar")?.remove();
  try {
    app.canvas?.setDirty?.(true, true);
  } catch (err) {
  }
}

function armPick(size, oldNodes) {
  disarmPick();
  const el = canvasElement();
  if (!el) return;
  const already = new Set((oldNodes || []).map((n) => n.id));
  let done = already.size;
  const handler = (e) => {
    if (e.button !== 0) {
      disarmPick();
      return;
    }
    const node = pickNodeAt(e, el);
    if (!node) {
      disarmPick();
      return;
    }
    if (already.has(node.id)) {
      toast("info", L("alreadyDone"));
      return;
    }
    already.add(node.id);
    const r = pasteToNodes([node], size);
    done++;
    updateBar(size, done);
    toast("success", L("pasted"), L("pastedDetail", size.w, size.h, r.ok, r.all));
  };
  const keyHandler = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      disarmPick();
    }
  };
  el.addEventListener("pointerdown", handler, true);
  window.addEventListener("keydown", keyHandler, true);
  let prevCursor = "";
  try {
    prevCursor = el.style.cursor || "";
    el.style.cursor = "crosshair";
  } catch (err) {
  }
  armed = { el, handler, keyHandler, cursor: prevCursor };
  showBar(size, oldNodes);
}

function contextSizeOf(contextNode) {
  try {
    if (contextNode) return readSize(contextNode);
  } catch (err) {
  }
  return null;
}

function buildItems(contextNode) {
  const clipSize = loadClipboard();
  const ctxSize = contextNode ? contextSizeOf(contextNode) : null;
  const size = clipSize;
  const sel = selectedNodes();
  const selIds = new Set(sel.map((n) => n.id));
  const count = contextNode && !selIds.has(contextNode.id) ? 1 : sel.length;

  const copyItem = {
    content: `📏 ${L("copy")}${count > 1 ? `（${count}）` : ""}`,
    callback: () => copySize(contextNode),
  };
  const pasteItem = {
    content: `📐 ${L("paste")}${count > 1 ? `（${count}）` : ""}`,
    disabled: !size,
    callback: () => pasteSize(contextNode),
  };
  const pickItem = {
    content: `📏 ${L("pastePick")}`,
    disabled: !(ctxSize || clipSize),
    callback: () => {
      let s = contextSizeOf(contextNode);
      if (s) {
        saveClipboard(s);
      } else {
        s = loadClipboard();
      }
      if (!s) {
        toast("info", L("noneCopied"));
        return;
      }
      armPick(s, []);
    },
  };
  return [copyItem, pasteItem, pickItem];
}

function patchLegacyMenu() {
  let proto = null;
  try {
    proto = app.canvas?.constructor?.prototype ?? window.LGraphCanvas?.prototype ?? null;
  } catch (err) {
    proto = null;
  }
  if (!proto || typeof proto.getNodeMenuOptions !== "function") return false;
  if (proto.getNodeMenuOptions.__ntSizeReorder) return true;
  const original = proto.getNodeMenuOptions;
  const wrapped = function (node) {
    const isOuter = !!(this && this.constructor && this.constructor.prototype && this.constructor.prototype.getNodeMenuOptions === wrapped);
    const options = original.apply(this, arguments) || [];
    if (isOuter && !newMenuApiUsed && node) {
      options.push(null);
      options.push(...buildItems(node));
    }
    if (isOuter && node) {
      try {
        return reorderSizeMenuItems(options);
      } catch (err) {
      }
    }
    return options;
  };
  wrapped.__ntSizeReorder = true;
  proto.getNodeMenuOptions = wrapped;
  return true;
}

function guardLegacyMenu() {
  try {
    setInterval(() => {
      try {
        patchLegacyMenu();
      } catch (err) {
      }
    }, 800);
  } catch (err) {
  }
}

const NODE_TOOLS_MENU_TEXT = [
  "替换节点",
  "插入到连线",
  "从连线中分离",
  "高亮所有输入端连线",
  "高亮所有输出端连线",
  "高亮这个端口的所有连线",
];

function isNodeToolsMenuItem(item) {
  if (!item || typeof item !== "object") return false;
  const text = String(item.content ?? item.title ?? item.label ?? "");
  if (!text) return false;
  if (/复制节点宽高|粘贴节点宽高|粘贴宽高/.test(text)) return true;
  return NODE_TOOLS_MENU_TEXT.some((s) => text.includes(s));
}

function isOurSizeItem(item) {
  if (!item || typeof item !== "object") return false;
  const text = String(item.content ?? item.title ?? item.label ?? "");
  return /复制节点宽高|粘贴节点宽高|粘贴宽高/.test(text);
}

function reorderSizeMenuItems(items) {
  try {
    const ours = items.filter(isOurSizeItem);
    if (!ours.length) return items;
    const rest = items.filter((it) => !isOurSizeItem(it));
    let insertAfter = -1;
    for (let i = 0; i < rest.length; i++) {
      const it = rest[i];
      if (it && typeof it === "object" && isNodeToolsMenuItem(it)) insertAfter = i;
    }
    if (insertAfter < 0) return items;
    return rest.slice(0, insertAfter + 1).concat(ours, rest.slice(insertAfter + 1));
  } catch (err) {
    return items;
  }
}

function patchCollectMenu() {
  if (typeof app.collectNodeMenuItems !== "function") return false;
  if (app.__ntSizeCollectPatched) return true;
  const original = app.collectNodeMenuItems.bind(app);
  app.collectNodeMenuItems = function (node) {
    const items = original(node) || [];
    try {
      if (!node || !items.length) return items;
      return reorderSizeMenuItems(items);
    } catch (err) {
      return items;
    }
  };
  app.__ntSizeCollectPatched = true;
  return true;
}

app.registerExtension({
  name: EXT_NAME,

  async setup() {
    patchLegacyMenu();
    guardLegacyMenu();
    patchCollectMenu();
    globalThis.ntSizeTools = {
      loadClipboard,
      saveClipboard,
      copySize,
      pasteToNodes,
      pasteSize,
      armPick,
      buildItems,
      __resetMemory: () => { memoryClipboard = null; },
      __reorder: reorderSizeMenuItems,
    };
  },

  getNodeMenuItems(node) {
    newMenuApiUsed = true;
    if (!node) return [];
    return buildItems(node);
  },

  getCanvasMenuItems() {
    const sel = selectedNodes();
    if (!sel.length) return [];
    return buildItems(null);
  },
});
