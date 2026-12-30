import { app } from "../../scripts/app.js";

const EXT_NAME = "NodeTools.PositionTools";
const LOG = "NodeTools-position";
const BAR_ID = "nt-pos-bar";
const GROUP_PANEL_ID = "nt-swap-panel";
const STYLE_ID = "nt-pos-style";

let armed = null;
let newMenuApiUsed = false;

const TEXT = {
  zh: {
    menu: "交换节点位置",
    multiMenu: "交换节点位置（多选）",
    pickTitle: "左键点另一个节点，交换位置",
    pickSub: (name) => `源节点：${name} · 只改位置，不动连线与尺寸 · 取消：Esc / 右键 / 点空白`,
    swapped: "已交换节点位置",
    swappedDetail: (a, b) => `${a} ⇄ ${b}（只改位置）`,
    same: "请选另一个节点",
    samePos: "两个节点位置相同",
    noNode: "没有找到节点",
    failed: "交换位置失败",
    groupTitle: "交换节点位置（多选）",
    groupA: (n, names) => `A 组（已锁定 ${n} 个）：${names}`,
    groupB: (n, names) => (n > 0 ? `B 组（当前选中 ${n} 个）：${names}` : "B 组：尚未选择"),
    groupHint: "在画布上选中另一组节点（单选、多选、框选均可；B 组自动排除 A 组），再点「确定交换」。两组各自保持内部相对位置，左上角互换，数量不必相同，只改位置。",
    confirm: "确定交换",
    cancel: "取消",
    needB: "请先选中另一组节点",
    swappedGroups: "已交换两组节点位置",
    swappedGroupsDetail: (an, bn) => `A 组 ${an} 个 ⇄ B 组 ${bn} 个（整体平移）`,
    sameAnchor: "两组的左上角位置相同，无需交换",
  },
  en: {
    menu: "Swap node positions",
    multiMenu: "Swap node positions (multiple)",
    pickTitle: "Left-click another node to swap positions",
    pickSub: (name) => `Source: ${name} · Positions only — links and sizes stay untouched · Cancel: Esc / right-click / click empty canvas`,
    swapped: "Node positions swapped",
    swappedDetail: (a, b) => `${a} ⇄ ${b} (positions only)`,
    same: "Pick a different node",
    samePos: "Both nodes are at the same position",
    noNode: "No node found",
    failed: "Swap failed",
    groupTitle: "Swap node positions (multiple)",
    groupA: (n, names) => `Group A (locked, ${n} nodes): ${names}`,
    groupB: (n, names) => (n > 0 ? `Group B (${n} currently selected): ${names}` : "Group B: nothing selected yet"),
    groupHint: "Select the other group on the canvas (single, multi-select or box-select; A nodes are excluded from B), then click Confirm swap. Each group keeps its internal layout; top-left corners swap; counts may differ; positions only.",
    confirm: "Confirm swap",
    cancel: "Cancel",
    needB: "Select the other group first",
    swappedGroups: "Group positions swapped",
    swappedGroupsDetail: (an, bn) => `Group A (${an}) ⇄ Group B (${bn}) · rigid block move`,
    sameAnchor: "Both groups share the same top-left position; nothing to swap",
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
  if (severity === "error") console.error(`[${LOG}]`, summary, detail ?? "");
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

function uniqueNodes(nodes) {
  const out = [];
  const seen = new Set();
  for (const n of nodes || []) {
    if (!n || n.id === undefined) continue;
    const k = String(n.id);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(n);
  }
  return out;
}

function displayName(node) {
  const t = String(node?.title ?? "").trim();
  if (t) return t;
  const ty = String(node?.type ?? "").trim();
  return ty || `#${node?.id ?? "?"}`;
}

function panelName(node) {
  return `${displayName(node)}#${node?.id ?? "?"}`;
}

function namesSummary(nodes) {
  const names = (nodes || []).map(panelName);
  const sep = lang() === "zh" ? "、" : ", ";
  const head = names.slice(0, 4).join(sep);
  return names.length > 4 ? `${head} … +${names.length - 4}` : head;
}

function canvasElement() {
  try {
    return app.canvasEl ?? app.canvas?.canvas ?? null;
  } catch (err) {
    return null;
  }
}

function pickNodeAt(event, el) {
  const cnv = app.canvas;
  const graph = app.graph;
  if (!cnv || !graph) return null;
  try {
    const rect = el.getBoundingClientRect();
    const ds = cnv.ds ?? { scale: 1, offset: [0, 0] };
    const scale = ds.scale || 1;
    const ox = ds.offset?.[0] ?? 0;
    const oy = ds.offset?.[1] ?? 0;
    const gx = (event.clientX - rect.left) / scale - ox;
    const gy = (event.clientY - rect.top) / scale - oy;
    const nodes = graph._nodes ?? cnv.visible_nodes;
    return graph.getNodeOnPos?.(gx, gy, nodes, 0) ?? null;
  } catch (err) {
    return null;
  }
}

function readPos(node) {
  const p = node?.pos;
  if (!p) return null;
  const x = Number(p[0]);
  const y = Number(p[1]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return [x, y];
}

function moveNode(node, x, y) {
  if (!node) throw new Error("missing node");
  if (typeof node.setPos === "function") node.setPos(x, y);
  else node.pos = [x, y];
}

function applyMoves(entries) {
  const list = (entries || []).filter((e) => e && e.node && Number.isFinite(e.x) && Number.isFinite(e.y));
  if (!list.length) return false;
  const before = list.map((e) => ({ node: e.node, pos: readPos(e.node) }));
  const graph = app.graph;
  const canvas = app.canvas;
  let ok = false;
  try {
    graph?.beforeChange?.();
  } catch (err) {
  }
  try {
    canvas?.emitBeforeChange?.();
  } catch (err) {
  }
  try {
    for (const e of list) moveNode(e.node, e.x, e.y);
    ok = true;
  } catch (err) {
    for (const b of before) {
      if (!b.pos) continue;
      try {
        moveNode(b.node, b.pos[0], b.pos[1]);
      } catch (err) {
      }
    }
  } finally {
    try {
      graph?.afterChange?.();
    } catch (err) {
    }
    try {
      canvas?.emitAfterChange?.();
    } catch (err) {
    }
  }
  if (!ok) return false;
  for (const e of list) {
    try {
      e.node.setDirtyCanvas?.(true, true);
    } catch (err) {
    }
  }
  try {
    graph?.setDirtyCanvas?.(true, true);
    canvas?.setDirty?.(true, true);
  } catch (err) {
  }
  return true;
}

function swapPositions(a, b) {
  if (!a || !b || a === b || String(a.id) === String(b.id)) {
    toast("info", L("same"));
    return false;
  }
  const pa = readPos(a);
  const pb = readPos(b);
  if (!pa || !pb) {
    toast("error", L("failed"));
    return false;
  }
  if (Math.abs(pa[0] - pb[0]) < 0.0001 && Math.abs(pa[1] - pb[1]) < 0.0001) {
    toast("info", L("samePos"));
    return false;
  }
  const ok = applyMoves([
    { node: a, x: pb[0], y: pb[1] },
    { node: b, x: pa[0], y: pa[1] },
  ]);
  if (!ok) {
    toast("error", L("failed"));
    return false;
  }
  toast("success", L("swapped"), L("swappedDetail", displayName(a), displayName(b)));
  return true;
}

function groupB(aNodes) {
  const ids = new Set((aNodes || []).map((n) => String(n.id)));
  return selectedNodes().filter((n) => !ids.has(String(n.id)));
}

function swapGroups(aNodes, bNodes) {
  const a = uniqueNodes(aNodes);
  const aIds = new Set(a.map((n) => String(n.id)));
  const b = uniqueNodes(bNodes).filter((n) => !aIds.has(String(n.id)));
  if (!a.length || !b.length) {
    toast("info", L("needB"));
    return false;
  }
  const ap = a.map((n) => ({ node: n, pos: readPos(n) })).filter((x) => x.pos);
  const bp = b.map((n) => ({ node: n, pos: readPos(n) })).filter((x) => x.pos);
  if (ap.length !== a.length || bp.length !== b.length) {
    toast("error", L("failed"));
    return false;
  }
  const ax = Math.min(...ap.map((x) => x.pos[0]));
  const ay = Math.min(...ap.map((x) => x.pos[1]));
  const bx = Math.min(...bp.map((x) => x.pos[0]));
  const by = Math.min(...bp.map((x) => x.pos[1]));
  const dx = bx - ax;
  const dy = by - ay;
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (Math.abs(dx) < 0.0001 && Math.abs(dy) < 0.0001)) {
    toast("info", L("sameAnchor"));
    return false;
  }
  const entries = [];
  for (const x of ap) entries.push({ node: x.node, x: x.pos[0] + dx, y: x.pos[1] + dy });
  for (const x of bp) entries.push({ node: x.node, x: x.pos[0] - dx, y: x.pos[1] - dy });
  if (!applyMoves(entries)) {
    toast("error", L("failed"));
    return false;
  }
  toast("success", L("swappedGroups"), L("swappedGroupsDetail", ap.length, bp.length));
  return true;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
#nt-pos-bar {
  position: fixed; top: 64px; left: 50%; transform: translateX(-50%);
  z-index: 99999; display: flex; align-items: center; gap: 10px;
  padding: 9px 14px; border-radius: 9px; border: 1px solid #60a5fa;
  background: var(--comfy-menu-bg, #1f1f23); color: var(--input-text, #eaeaea);
  font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  font-size: 12.5px; box-shadow: 0 8px 26px rgba(0,0,0,0.45), 0 0 0 3px rgba(96,165,250,0.14);
  pointer-events: none; user-select: none;
}
#nt-pos-bar .nt-pos-dot { width: 8px; height: 8px; border-radius: 50%; background: #60a5fa; flex: none; }
#nt-pos-bar .nt-pos-body { display: flex; flex-direction: column; gap: 3px; }
#nt-pos-bar .nt-pos-msg { font-size: 13px; font-weight: 600; }
#nt-pos-bar .nt-pos-sub { font-size: 11px; opacity: 0.62; white-space: nowrap; }
#nt-swap-panel {
  position: fixed; top: 64px; left: 50%; transform: translateX(-50%);
  z-index: 100000; width: min(820px, calc(100vw - 40px)); box-sizing: border-box;
  padding: 11px 14px; border-radius: 10px; border: 1px solid #60a5fa;
  background: var(--comfy-menu-bg, #1f1f23); color: var(--input-text, #eaeaea);
  font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  font-size: 12.5px; line-height: 1.45;
  box-shadow: 0 8px 26px rgba(0,0,0,0.45), 0 0 0 3px rgba(96,165,250,0.14);
  pointer-events: auto; user-select: none;
}
#nt-swap-panel .nt-sp-title { display: flex; align-items: center; gap: 7px; font-size: 13px; font-weight: 700; margin-bottom: 5px; }
#nt-swap-panel .nt-sp-dot { width: 8px; height: 8px; border-radius: 50%; background: #60a5fa; flex: none; }
#nt-swap-panel .nt-sp-row { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#nt-swap-panel .nt-sp-a { color: #93c5fd; }
#nt-swap-panel .nt-sp-b { color: #fbbf24; }
#nt-swap-panel .nt-sp-hint { opacity: 0.72; font-size: 11.5px; margin-top: 5px; white-space: normal; }
#nt-swap-panel .nt-sp-actions { display: flex; gap: 8px; margin-top: 9px; }
#nt-swap-panel .nt-sp-btn {
  font: inherit; padding: 4px 14px; border-radius: 6px;
  border: 1px solid var(--border-color, #555); background: var(--comfy-input-bg, #2a2a2a);
  color: inherit; cursor: pointer;
}
#nt-swap-panel .nt-sp-btn:disabled { opacity: 0.4; cursor: default; }
#nt-swap-panel .nt-sp-primary { background: #2563eb; border-color: #3b82f6; color: #fff; }
`;
  document.head.appendChild(style);
}

function showBar(name) {
  document.getElementById(BAR_ID)?.remove();
  ensureStyle();
  const bar = document.createElement("div");
  bar.id = BAR_ID;
  bar.innerHTML = `
    <span class="nt-pos-dot"></span>
    <div class="nt-pos-body">
      <div class="nt-pos-msg">${escapeHtml(L("pickTitle"))}</div>
      <div class="nt-pos-sub">${escapeHtml(L("pickSub", name))}</div>
    </div>
  `;
  document.body.appendChild(bar);
}

function showGroupPanel(state) {
  document.getElementById(GROUP_PANEL_ID)?.remove();
  ensureStyle();
  const panel = document.createElement("div");
  panel.id = GROUP_PANEL_ID;
  panel.innerHTML = `
    <div class="nt-sp-title"><span class="nt-sp-dot"></span><span class="nt-sp-title-text"></span></div>
    <div class="nt-sp-row nt-sp-a"></div>
    <div class="nt-sp-row nt-sp-b"></div>
    <div class="nt-sp-hint"></div>
    <div class="nt-sp-actions">
      <button type="button" class="nt-sp-btn nt-sp-primary" id="nt-swap-panel-confirm"></button>
      <button type="button" class="nt-sp-btn" id="nt-swap-panel-cancel"></button>
    </div>
  `;
  panel.addEventListener("pointerdown", (event) => {
    try {
      event.stopPropagation();
    } catch (err) {
    }
  });
  const confirmBtn = panel.querySelector("#nt-swap-panel-confirm");
  const runConfirm = (event) => {
    if (!confirmBtn || confirmBtn.disabled) return;
    if (event.type === "pointerdown") {
      if (event.button !== 0) return;
      consume(event);
      state.confirmByDown = true;
      confirmGroupSwap();
      return;
    }
    if (state.confirmByDown) {
      state.confirmByDown = false;
      consume(event);
      return;
    }
    consume(event);
    confirmGroupSwap();
  };
  confirmBtn?.addEventListener("pointerdown", runConfirm);
  confirmBtn?.addEventListener("click", runConfirm);
  panel.querySelector("#nt-swap-panel-cancel")?.addEventListener("click", (event) => {
    consume(event);
    disarmPick();
  });
  document.body.appendChild(panel);
  state.panel = panel;
}

function updateGroupPanel(state) {
  if (!armed || armed !== state || state.kind !== "group") return;
  const panel = state.panel;
  if (!panel) return;
  const a = state.a || [];
  const b = groupB(a);
  const title = panel.querySelector(".nt-sp-title-text");
  const aRow = panel.querySelector(".nt-sp-a");
  const bRow = panel.querySelector(".nt-sp-b");
  const hint = panel.querySelector(".nt-sp-hint");
  const confirm = panel.querySelector("#nt-swap-panel-confirm");
  const cancel = panel.querySelector("#nt-swap-panel-cancel");
  if (title) title.textContent = L("groupTitle");
  if (aRow) aRow.textContent = L("groupA", a.length, namesSummary(a));
  if (bRow) bRow.textContent = L("groupB", b.length, namesSummary(b));
  if (hint) hint.textContent = L("groupHint");
  if (confirm) {
    confirm.textContent = L("confirm");
    confirm.disabled = !b.length;
  }
  if (cancel) cancel.textContent = L("cancel");
}

function consume(event) {
  try {
    event.preventDefault?.();
  } catch (err) {
  }
  try {
    event.stopPropagation?.();
  } catch (err) {
  }
  try {
    event.stopImmediatePropagation?.();
  } catch (err) {
  }
}

function disarmPick() {
  if (!armed) return;
  const cur = armed;
  armed = null;
  if (cur.kind === "group") {
    try {
      clearInterval(cur.timer);
    } catch (err) {
    }
    try {
      window.removeEventListener("keydown", cur.keyHandler, true);
    } catch (err) {
    }
    try {
      cur.panel?.remove();
    } catch (err) {
    }
  } else {
    try {
      cur.el?.removeEventListener("pointerdown", cur.handler, true);
      cur.el.style.cursor = cur.cursor;
    } catch (err) {
    }
    try {
      window.removeEventListener("keydown", cur.keyHandler, true);
    } catch (err) {
    }
  }
  document.getElementById(BAR_ID)?.remove();
  document.getElementById(GROUP_PANEL_ID)?.remove();
  try {
    app.canvas?.setDirty?.(true, true);
  } catch (err) {
  }
}

function armPick(source) {
  disarmPick();
  if (!source) {
    toast("info", L("noNode"));
    return;
  }
  const el = canvasElement();
  if (!el) {
    toast("error", L("failed"));
    return;
  }
  const name = displayName(source);
  const handler = (event) => {
    if (event.button !== 0) {
      disarmPick();
      return;
    }
    const node = pickNodeAt(event, el);
    if (!node) {
      disarmPick();
      return;
    }
    if (node === source || String(node.id) === String(source.id)) {
      consume(event);
      toast("info", L("same"));
      return;
    }
    consume(event);
    disarmPick();
    swapPositions(source, node);
  };
  const keyHandler = (event) => {
    if (event.key === "Escape") {
      consume(event);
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
  armed = { kind: "pick", el, handler, keyHandler, cursor: prevCursor };
  showBar(name);
}

function armGroupSwap(aNodes) {
  disarmPick();
  const a = uniqueNodes(aNodes);
  if (!a.length) {
    toast("info", L("noNode"));
    return;
  }
  const state = { kind: "group", a, panel: null, timer: null, keyHandler: null, confirmByDown: false };
  const keyHandler = (event) => {
    if (event.key === "Escape") {
      consume(event);
      disarmPick();
    }
  };
  state.keyHandler = keyHandler;
  window.addEventListener("keydown", keyHandler, true);
  armed = state;
  showGroupPanel(state);
  updateGroupPanel(state);
  state.timer = setInterval(() => updateGroupPanel(state), 150);
}

function confirmGroupSwap() {
  const cur = armed;
  if (!cur || cur.kind !== "group") return;
  const b = groupB(cur.a);
  if (!b.length) {
    toast("info", L("needB"));
    return;
  }
  if (swapGroups(cur.a, b)) disarmPick();
}

function activate(contextNode) {
  const sel = selectedNodes();
  const source = contextNode || (sel.length ? sel[0] : null);
  if (!source) {
    toast("info", L("noNode"));
    return;
  }
  const contextSelected = sel.some((n) => n === contextNode || String(n?.id) === String(contextNode?.id));
  if (contextNode && contextSelected && sel.length === 2) {
    const other = sel.find((n) => n !== contextNode && String(n?.id) !== String(contextNode.id));
    if (other) {
      disarmPick();
      swapPositions(contextNode, other);
      return;
    }
  }
  armPick(source);
}

function activateGroup(contextNode) {
  const sel = selectedNodes();
  const contextSelected = contextNode && sel.some((n) => n === contextNode || String(n?.id) === String(contextNode.id));
  let a;
  if (contextSelected) a = sel;
  else if (contextNode) a = [contextNode];
  else a = sel;
  a = uniqueNodes(a);
  if (!a.length) {
    toast("info", L("noNode"));
    return;
  }
  armGroupSwap(a);
}

function buildMenuItems(contextNode) {
  return [
    {
      content: `🔀 ${L("menu")}`,
      callback: () => activate(contextNode),
    },
    {
      content: `🔀 ${L("multiMenu")}`,
      callback: () => activateGroup(contextNode),
    },
  ];
}

function itemText(item) {
  try {
    const raw = String(item?.content ?? item?.title ?? item?.label ?? "");
    return raw.replace(/<[^>]*>/g, "").replace(/^[^\p{L}\p{N}]+/u, "");
  } catch (err) {
    return "";
  }
}

function isInsertItem(item) {
  return /^(插入到连线|Insert into link)/i.test(itemText(item));
}

function isPositionItem(item) {
  return /^(交换节点位置|Swap node positions)/i.test(itemText(item));
}

function patchLegacyMenu() {
  let proto = null;
  try {
    proto = app.canvas?.constructor?.prototype ?? window.LGraphCanvas?.prototype ?? null;
  } catch (err) {
    proto = null;
  }
  if (!proto || typeof proto.getNodeMenuOptions !== "function") return false;
  if (proto.getNodeMenuOptions.__ntPosPatched) return true;
  const original = proto.getNodeMenuOptions;
  const wrapped = function (node) {
    const isOuter = !!(this && this.constructor && this.constructor.prototype && this.constructor.prototype.getNodeMenuOptions === wrapped);
    const options = original.apply(this, arguments) || [];
    if (!isOuter || newMenuApiUsed || !node) return options;
    const rest = options.filter((it) => !isPositionItem(it));
    const out = rest.slice();
    const idx = out.findIndex(isInsertItem);
    const items = buildMenuItems(node);
    if (idx >= 0) out.splice(idx, 0, ...items);
    else {
      out.push(null);
      out.push(...items);
    }
    return out;
  };
  wrapped.__ntPosPatched = true;
  proto.getNodeMenuOptions = wrapped;
  return true;
}

app.registerExtension({
  name: EXT_NAME,

  async setup() {
    patchLegacyMenu();
  },

  getNodeMenuItems(node) {
    newMenuApiUsed = true;
    if (!node) return [];
    return buildMenuItems(node);
  },
});
