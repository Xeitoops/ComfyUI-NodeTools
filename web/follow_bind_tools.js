import { app } from "../../scripts/app.js";

const EXT_NAME = "NodeTools.FollowBindTools";
const STORE_KEY = "NodeToolsFollowBindings";
const STORE_VERSION = 1;
const STYLE_ID = "nt-follow-style";
const BAR_ID = "nt-follow-bar";
const MODAL_ID = "nt-follow-modal";

let newMenuApiUsed = false;
let followPick = null;
let followViewer = null;

const TEXT = {
  zh: {
    bindThis: "🔗 此项跟随…",
    bindOthers: "🔗 让其他项跟随此项…",
    view: "🔗 查看跟随关系…",
    pickParentMsg: (n) => `跟随绑定：已选 ${n} 个跟随者`,
    pickParentSub: "点击要跟随的父级（节点/分组框）· 取消：Esc / 右键 / 点空白",
    pickChildrenMsg: (name, n) => `跟随绑定：父级「${name}」· 已选 ${n} 个跟随者`,
    pickChildrenSub: "点击节点/分组框加入或取消 · 按「确定」绑定 · 取消：Esc / 右键 / 点空白",
    confirm: "确定",
    cancel: "取消",
    noFollowers: "至少需要选择一个跟随者",
    selfFollow: "不能跟随自己",
    cycle: "会形成循环跟随，无法绑定",
    cycleSkipped: (n) => `已跳过 ${n} 个会形成循环跟随的项`,
    bindDone: "已设置跟随关系",
    bindDoneDetail: (name, n) => `父级「${name}」· ${n} 个跟随者`,
    bindFailed: "跟随绑定失败",
    detachDone: "已解除跟随",
    viewTitle: "跟随关系",
    viewParent: "父级（它跟随谁）",
    viewChildren: "子级（谁跟随它）",
    noParent: "未跟随其他项",
    noChildren: "还没有项跟随它",
    detach: "解除",
    detachParent: "解除跟随",
    close: "关闭",
    nodeLabel: "节点",
    groupLabel: "分组框",
    viewHint: "移动父级会带动子级；移动子级不会带动父级。",
    unknown: "目标已不存在",
    clearAll: "清除所有跟随",
    clearAllDone: "已清除所有跟随",
    clearAllDetail: (n) => `${n} 个跟随`,
    viewAll: "查看所有跟随",
    allTitle: "所有跟随",
    allSub: (parents, children) => `当前图 · ${parents} 个父级 · ${children} 个子级`,
    allDirection: "父级 → 子级",
    allEmpty: "当前图没有跟随",
    parentTag: "父级",
    childCount: (n) => `${n} 个子级`,
    dragWindow: "拖动移动窗口",
  },
  en: {
    bindThis: "🔗 Follow parent…",
    bindOthers: "🔗 Make others follow this…",
    view: "🔗 View follow links…",
    pickParentMsg: (n) => `Follow binding: ${n} follower${n === 1 ? "" : "s"} selected`,
    pickParentSub: "Click the parent node or group · Cancel: Esc / right-click / click empty canvas",
    pickChildrenMsg: (name, n) => `Follow binding: parent "${name}" · ${n} follower${n === 1 ? "" : "s"} selected`,
    pickChildrenSub: "Click nodes/groups to add or remove · press OK to bind · Cancel: Esc / right-click / click empty canvas",
    confirm: "OK",
    cancel: "Cancel",
    noFollowers: "Select at least one follower",
    selfFollow: "An item cannot follow itself",
    cycle: "This would create a follow cycle and cannot be bound",
    cycleSkipped: (n) => `Skipped ${n} item${n === 1 ? "" : "s"} that would create a follow cycle`,
    bindDone: "Follow binding saved",
    bindDoneDetail: (name, n) => `Parent "${name}" · ${n} follower${n === 1 ? "" : "s"}`,
    bindFailed: "Follow binding failed",
    detachDone: "Follow link removed",
    viewTitle: "Follow links",
    viewParent: "Parent (what it follows)",
    viewChildren: "Children (what follows it)",
    noParent: "Not following anything",
    noChildren: "Nothing follows it yet",
    detach: "Remove",
    detachParent: "Remove follow",
    close: "Close",
    nodeLabel: "Node",
    groupLabel: "Group",
    viewHint: "Moving the parent moves its children; moving a child does not move the parent.",
    unknown: "Target no longer exists",
    clearAll: "Clear all follow links",
    clearAllDone: "All follow links cleared",
    clearAllDetail: (n) => `${n} follow link${n === 1 ? "" : "s"}`,
    viewAll: "View all follow links",
    allTitle: "All follow links",
    allSub: (parents, children) => `This graph · ${parents} parent${parents === 1 ? "" : "s"} · ${children} child${children === 1 ? "" : "ren"}`,
    allDirection: "Parent → child",
    allEmpty: "No follow links in this graph",
    parentTag: "Parent",
    childCount: (n) => `${n} child${n === 1 ? "" : "ren"}`,
    dragWindow: "Drag to move window",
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

function escapeHtml(str) {
  return String(str).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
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
  if (severity === "error") {
    try {
      console.error("[NodeTools]", summary, detail ?? "");
    } catch (err) {
    }
  }
}

function currentGraph(canvas) {
  try {
    return canvas?.graph ?? app.canvas?.graph ?? app.graph ?? null;
  } catch (err) {
    return null;
  }
}

function canvasElement() {
  try {
    return app.canvasEl ?? app.canvas?.canvas ?? null;
  } catch (err) {
    return null;
  }
}

function isGroupItem(item) {
  try {
    return !!(item && item._children instanceof Set && typeof item.recomputeInsideNodes === "function");
  } catch (err) {
    return false;
  }
}

function isNodeItem(item) {
  try {
    if (!item || isGroupItem(item) || typeof item.setPos !== "function") return false;
    return !!(item.graph || item.id !== undefined || item.type !== undefined);
  } catch (err) {
    return false;
  }
}

function isBindable(item) {
  return isGroupItem(item) || isNodeItem(item);
}

function isItemInGraph(graph, item) {
  try {
    if (!graph || !item) return false;
    if (isGroupItem(item)) return Array.isArray(graph._groups) && graph._groups.includes(item);
    if (isNodeItem(item)) return typeof graph.getNodeById === "function" && graph.getNodeById(item.id) === item;
    return false;
  } catch (err) {
    return false;
  }
}

function itemKey(item) {
  try {
    if (!item || item.id === undefined || item.id === null) return "";
    if (isGroupItem(item)) return `group:${String(item.id)}`;
    if (isNodeItem(item)) return `node:${String(item.id)}`;
    return "";
  } catch (err) {
    return "";
  }
}

function itemName(item) {
  try {
    const title = String(item?.title ?? "").trim();
    if (title) return title;
    if (isGroupItem(item)) return item?.id !== undefined ? `Group ${item.id}` : "Group";
    const type = String(item?.type ?? "").trim();
    if (type) return type;
    return item?.id !== undefined ? `#${item.id}` : "";
  } catch (err) {
    return "";
  }
}

function kindLabel(item) {
  return isGroupItem(item) ? L("groupLabel") : L("nodeLabel");
}

function kindLabelWithId(item) {
  const kind = kindLabel(item);
  const id = item?.id;
  if (id === undefined || id === null || id === "") return kind;
  return `${kind} #${String(id)}`;
}

function itemPos(item) {
  try {
    const p = item?.pos;
    if (!p) return null;
    const x = Number(p[0]);
    const y = Number(p[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return [x, y];
  } catch (err) {
    return null;
  }
}

function isPinned(item) {
  try {
    return !!(item && (item.pinned === true || item.flags?.pinned === true));
  } catch (err) {
    return false;
  }
}

function resolveItem(graph, key) {
  try {
    if (!graph || typeof key !== "string") return null;
    if (key.startsWith("group:")) {
      const id = key.slice(6);
      return (graph._groups || []).find((g) => String(g?.id) === id) || null;
    }
    if (key.startsWith("node:")) {
      const id = key.slice(5);
      let node = null;
      try {
        node = graph.getNodeById?.(id) || graph.getNodeById?.(Number(id));
      } catch (err) {
        node = null;
      }
      if (!node) node = (graph._nodes || []).find((n) => String(n?.id) === id) || null;
      return node;
    }
    return null;
  } catch (err) {
    return null;
  }
}

function readLinks(graph) {
  try {
    const store = graph?.extra?.[STORE_KEY];
    const links = store && typeof store === "object" ? store.links : null;
    if (!links || typeof links !== "object" || Array.isArray(links)) return {};
    const out = {};
    for (const [child, parent] of Object.entries(links)) {
      if (typeof parent === "string") out[child] = parent;
    }
    return out;
  } catch (err) {
    return {};
  }
}

function sanitizeLinks(graph) {
  const out = {};
  const raw = readLinks(graph);
  for (const [childKey, parentKey] of Object.entries(raw)) {
    const child = resolveItem(graph, childKey);
    const parent = resolveItem(graph, parentKey);
    if (!isBindable(child) || !isBindable(parent) || child === parent) continue;
    const ck = itemKey(child);
    const pk = itemKey(parent);
    if (!ck || !pk || ck === pk) continue;
    out[ck] = pk;
  }
  return out;
}

function writeLinks(graph, links) {
  try {
    if (!graph) return false;
    const keys = Object.keys(links || {}).filter((key) => typeof links[key] === "string");
    if (!keys.length) {
      if (graph.extra && typeof graph.extra === "object") {
        delete graph.extra[STORE_KEY];
      }
      return true;
    }
    if (!graph.extra || typeof graph.extra !== "object") graph.extra = {};
    const sorted = {};
    for (const key of keys.sort()) sorted[key] = links[key];
    graph.extra[STORE_KEY] = { version: STORE_VERSION, links: sorted };
    return true;
  } catch (err) {
    return false;
  }
}

function buildRelationIndex(graph) {
  const raw = readLinks(graph);
  const parentByKey = new Map();
  const parentItemByChild = new Map();
  const childrenByParent = new Map();
  for (const [rawChildKey, rawParentKey] of Object.entries(raw)) {
    const child = resolveItem(graph, rawChildKey);
    const parent = resolveItem(graph, rawParentKey);
    if (!isBindable(child) || !isBindable(parent) || child === parent) continue;
    const ck = itemKey(child);
    const pk = itemKey(parent);
    if (!ck || !pk || ck === pk) continue;
    parentByKey.set(ck, pk);
    parentItemByChild.set(child, parent);
    let list = childrenByParent.get(parent);
    if (!list) {
      list = [];
      childrenByParent.set(parent, list);
    }
    list.push(child);
  }
  return { parentByKey, parentItemByChild, childrenByParent };
}

function wouldCreateCycle(parentByKey, childKey, parentKey) {
  if (!childKey || !parentKey || childKey === parentKey) return true;
  const seen = new Set();
  let current = parentKey;
  while (current) {
    if (current === childKey) return true;
    if (seen.has(current)) return true;
    seen.add(current);
    current = parentByKey.get(current) || "";
  }
  return false;
}

function validateAssignments(graph, followers, parentItem) {
  if (!graph || !isBindable(parentItem)) return { ok: false, reason: "invalid" };
  const parentKey = itemKey(parentItem);
  if (!parentKey) return { ok: false, reason: "invalid" };
  const temp = new Map(Object.entries(sanitizeLinks(graph)));
  for (const follower of followers || []) {
    if (!isBindable(follower)) continue;
    const childKey = itemKey(follower);
    if (!childKey) continue;
    if (childKey === parentKey) return { ok: false, reason: "self" };
    if (wouldCreateCycle(temp, childKey, parentKey)) return { ok: false, reason: "cycle" };
    temp.set(childKey, parentKey);
  }
  return { ok: true };
}

function runChange(canvas, graph, fn) {
  try {
    graph?.beforeChange?.();
    canvas?.emitBeforeChange?.();
    let result = false;
    try {
      result = fn();
      graph?.change?.();
      canvas?.setDirty?.(true, true);
      graph?.setDirtyCanvas?.(true, true);
      return result;
    } catch (err) {
      return false;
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
  } catch (err) {
    return false;
  }
}

function assignFollowers(canvas, followers, parentItem) {
  const graph = currentGraph(canvas);
  if (!graph || !isBindable(parentItem) || !isItemInGraph(graph, parentItem)) {
    return { ok: false, reason: "invalid" };
  }
  const parentKey = itemKey(parentItem);
  const list = [];
  const seen = new Set();
  for (const follower of followers || []) {
    if (!isBindable(follower) || follower === parentItem || !isItemInGraph(graph, follower)) continue;
    const key = itemKey(follower);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    list.push(follower);
  }
  if (!list.length) return { ok: false, reason: "empty" };
  const check = validateAssignments(graph, list, parentItem);
  if (!check.ok) return check;
  const links = sanitizeLinks(graph);
  let changed = false;
  for (const follower of list) {
    const key = itemKey(follower);
    if (links[key] !== parentKey) {
      links[key] = parentKey;
      changed = true;
    }
  }
  if (!changed) return { ok: true, count: list.length, changed: false };
  const ok = runChange(canvas, graph, () => writeLinks(graph, links));
  if (!ok) return { ok: false, reason: "write" };
  return { ok: true, count: list.length, changed: true };
}

function detachParent(canvas, childItem) {
  const graph = currentGraph(canvas);
  if (!graph || !isBindable(childItem)) return false;
  const key = itemKey(childItem);
  const links = sanitizeLinks(graph);
  if (!key || !links[key]) return false;
  const ok = runChange(canvas, graph, () => {
    delete links[key];
    return writeLinks(graph, links);
  });
  return !!ok;
}

function clearAllBindings(canvas) {
  const graph = currentGraph(canvas);
  if (!graph) return false;
  const count = Object.keys(sanitizeLinks(graph)).length;
  if (!count) return false;
  const ok = runChange(canvas, graph, () => writeLinks(graph, {}));
  if (ok) toast("success", L("clearAllDone"), L("clearAllDetail", count));
  return !!ok;
}

function selectedAll(canvas) {
  try {
    return Array.from(canvas?.selectedItems || []).filter(Boolean);
  } catch (err) {
    return [];
  }
}

function bindableSelection(canvas) {
  return selectedAll(canvas).filter(isBindable);
}

function followersForBindThis(canvas, contextItem) {
  const sel = bindableSelection(canvas);
  if (contextItem && sel.includes(contextItem)) return sel;
  return contextItem ? [contextItem] : [];
}

function followersForBindOthers(canvas, contextItem) {
  return bindableSelection(canvas).filter((item) => item !== contextItem);
}

function pruneFollowers(graph, followers, parentItem, notify) {
  const parentKey = itemKey(parentItem);
  const temp = new Map(Object.entries(sanitizeLinks(graph)));
  const out = [];
  let skipped = 0;
  for (const item of followers || []) {
    if (!isBindable(item) || item === parentItem) continue;
    const key = itemKey(item);
    if (!key) continue;
    if (wouldCreateCycle(temp, key, parentKey)) {
      skipped += 1;
      continue;
    }
    out.push(item);
    temp.set(key, parentKey);
  }
  if (skipped > 0 && notify) toast("warn", L("cycleSkipped", skipped));
  return out;
}

function groupAtPoint(graph, gx, gy) {
  if (!graph) return null;
  try {
    if (typeof graph.getGroupOnPos === "function") {
      const group = graph.getGroupOnPos(gx, gy);
      if (group) return group;
    }
  } catch (err) {
  }
  const groups = Array.isArray(graph._groups) ? graph._groups : [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const group = groups[i];
    try {
      if (group?.isPointInside?.(gx, gy)) return group;
    } catch (err) {
    }
  }
  return null;
}

function groupUnderMouse(canvas) {
  const graph = currentGraph(canvas);
  if (!graph) return null;
  try {
    const gm = canvas?.graph_mouse ?? app.canvas?.graph_mouse;
    if (!gm) return null;
    const gx = Number(gm[0]);
    const gy = Number(gm[1]);
    if (!Number.isFinite(gx) || !Number.isFinite(gy)) return null;
    return groupAtPoint(graph, gx, gy);
  } catch (err) {
    return null;
  }
}

function itemAtEvent(event, el, graph) {
  try {
    const canvas = app.canvas;
    if (!canvas || !el || !graph) return null;
    const rect = el.getBoundingClientRect();
    const ds = canvas.ds ?? { scale: 1, offset: [0, 0] };
    const scale = ds.scale || 1;
    const gx = (event.clientX - rect.left) / scale - (ds.offset?.[0] ?? 0);
    const gy = (event.clientY - rect.top) / scale - (ds.offset?.[1] ?? 0);
    let node = null;
    try {
      node = graph.getNodeOnPos?.(gx, gy, graph._nodes, 0) || null;
    } catch (err) {
      node = null;
    }
    if (node && isBindable(node) && isItemInGraph(graph, node)) return node;
    return groupAtPoint(graph, gx, gy);
  } catch (err) {
    return null;
  }
}

function buildRelationItems(contextItem, canvas) {
  const graph = currentGraph(canvas);
  if (!contextItem || !isBindable(contextItem) || !isItemInGraph(graph, contextItem)) return [];
  return [
    {
      content: L("bindThis"),
      callback: () => {
        startBindParentPick(canvas, followersForBindThis(canvas, contextItem));
      },
    },
    {
      content: L("bindOthers"),
      callback: () => {
        startBindChildrenPick(canvas, contextItem, followersForBindOthers(canvas, contextItem));
      },
    },
    {
      content: L("view"),
      callback: () => {
        openFollowViewer(canvas, contextItem);
      },
    },
  ];
}

function patchLegacyNodeMenu() {
  let proto = null;
  try {
    proto = app.canvas?.constructor?.prototype ?? window.LGraphCanvas?.prototype ?? null;
  } catch (err) {
    proto = null;
  }
  if (!proto || typeof proto.getNodeMenuOptions !== "function") return false;
  if (proto.getNodeMenuOptions.__ntFollowPatched) return true;
  const original = proto.getNodeMenuOptions;
  const wrapped = function (node) {
    const isOuter = !!(this && this.constructor && this.constructor.prototype && this.constructor.prototype.getNodeMenuOptions === wrapped);
    const options = original.apply(this, arguments) || [];
    if (!isOuter || newMenuApiUsed || !node) return options;
    const items = buildRelationItems(node, this);
    if (!items.length) return options;
    options.push(null);
    options.push(...items);
    return options;
  };
  wrapped.__ntFollowPatched = true;
  proto.getNodeMenuOptions = wrapped;
  return true;
}

function patchGroupNativeMenu() {
  let proto = null;
  try {
    const graph = app.canvas?.graph ?? app.graph;
    const group = (graph?._groups || []).find(Boolean);
    if (group) proto = Object.getPrototypeOf(group);
  } catch (err) {
    proto = null;
  }
  if (!proto || typeof proto.getMenuOptions !== "function" || proto.getMenuOptions.__ntFollowGroupMenu) return false;
  const original = proto.getMenuOptions;
  const wrapped = function () {
    const items = original.apply(this, arguments) || [];
    try {
      const more = buildRelationItems(this, app.canvas);
      if (more.length) items.push(null, ...more);
    } catch (err) {
    }
    return items;
  };
  wrapped.__ntFollowGroupMenu = true;
  proto.getMenuOptions = wrapped;
  return true;
}

function guardMenus() {
  try {
    setInterval(() => {
      try {
        patchLegacyNodeMenu();
        patchGroupNativeMenu();
        patchDragHooks();
      } catch (err) {
      }
    }, 800);
  } catch (err) {
  }
}

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
#${BAR_ID} {
  position: fixed; top: 64px; left: 50%; transform: translateX(-50%);
  z-index: 99998; display: flex; align-items: center; gap: 10px;
  max-width: calc(100vw - 24px); padding: 9px 14px; border-radius: 9px;
  border: 1px solid #3b82f6; background: var(--comfy-menu-bg, #1f1f23);
  color: var(--input-text, #eaeaea);
  font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  font-size: 12.5px; box-shadow: 0 8px 26px rgba(0,0,0,0.45), 0 0 0 3px rgba(59,130,246,0.14);
  pointer-events: none; user-select: none; box-sizing: border-box;
}
#${BAR_ID} .nt-follow-dot { width: 8px; height: 8px; border-radius: 50%; background: #3b82f6; flex: none; }
#${BAR_ID} .nt-follow-body { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
#${BAR_ID} .nt-follow-msg { font-size: 13px; font-weight: 600; white-space: nowrap; }
#${BAR_ID} .nt-follow-sub { font-size: 11px; opacity: 0.62; white-space: nowrap; }
#${BAR_ID} .nt-follow-actions { display: flex; align-items: center; gap: 6px; margin-left: 4px; pointer-events: auto; }
#${BAR_ID} button { appearance: none; border: 0; border-radius: 6px; padding: 5px 10px; font: 600 12px/18px system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; cursor: pointer; white-space: nowrap; }
#${BAR_ID} button.nt-follow-ok { background: #3b82f6; color: #eff6ff; }
#${BAR_ID} button.nt-follow-ok:disabled { opacity: 0.4; cursor: default; }
#${BAR_ID} button.nt-follow-cancel { background: rgba(148,163,184,0.18); color: inherit; }
#${MODAL_ID} { position: fixed; inset: 0; z-index: 100000; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.45); font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; }
#${MODAL_ID} .nt-follow-dialog { width: min(460px, 92vw); max-height: 72vh; display: flex; flex-direction: column; border-radius: 10px; border: 1px solid #3b82f6; background: var(--comfy-menu-bg, #1f1f23); color: var(--input-text, #eaeaea); box-shadow: 0 18px 55px rgba(0,0,0,0.6), 0 0 0 3px rgba(59,130,246,0.12); overflow: hidden; }
#${MODAL_ID} .nt-follow-head { display: flex; align-items: flex-start; gap: 10px; padding: 14px 16px 10px; border-bottom: 1px solid rgba(148,163,184,0.18); cursor: move; user-select: none; touch-action: none; }
#${MODAL_ID} .nt-follow-headtext { flex: 1 1 auto; min-width: 0; }
#${MODAL_ID} .nt-follow-grip { flex: none; opacity: 0.45; font-size: 17px; line-height: 1; padding: 2px 2px 0 4px; }
#${MODAL_ID} .nt-follow-title { font-size: 15px; font-weight: 700; }
#${MODAL_ID} .nt-follow-sub { margin-top: 4px; font-size: 12px; opacity: 0.68; }
#${MODAL_ID} .nt-follow-content { padding: 12px 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
#${MODAL_ID} .nt-follow-section { display: flex; flex-direction: column; gap: 5px; }
#${MODAL_ID} .nt-follow-section-title { font-size: 12px; font-weight: 600; opacity: 0.8; }
#${MODAL_ID} .nt-follow-empty { font-size: 12px; opacity: 0.58; padding: 7px 9px; border: 1px dashed rgba(148,163,184,0.28); border-radius: 6px; }
#${MODAL_ID} .nt-follow-row { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 6px; background: var(--comfy-input-bg, #2a2a2a); }
#${MODAL_ID} .nt-follow-tree { gap: 0; padding: 8px; border-radius: 8px; background: var(--comfy-input-bg, #2a2a2a); }
#${MODAL_ID} .nt-follow-tree-parent { display: flex; align-items: center; gap: 7px; min-width: 0; padding: 2px 2px 8px; }
#${MODAL_ID} .nt-follow-parent-tag { flex: none; font-size: 10px; line-height: 18px; padding: 0 7px; border-radius: 4px; border: 1px solid rgba(245,158,11,0.32); background: rgba(245,158,11,0.16); color: #f59e0b; font-weight: 700; }
#${MODAL_ID} .nt-follow-tree-parent .nt-follow-kind { background: rgba(245,158,11,0.10); border-color: rgba(245,158,11,0.62); color: #fbbf24; font-weight: 700; border-radius: 4px; }
#${MODAL_ID} .nt-follow-tree-parent .nt-follow-name { font-weight: 600; }
#${MODAL_ID} .nt-follow-child-count { flex: none; font-size: 10px; opacity: 0.55; white-space: nowrap; }
#${MODAL_ID} .nt-follow-tree-children { margin-left: 9px; padding-left: 16px; border-left: 1px solid rgba(148,163,184,0.3); display: flex; flex-direction: column; gap: 4px; }
#${MODAL_ID} .nt-follow-tree-child { position: relative; display: flex; align-items: center; gap: 7px; padding: 4px 6px; border-radius: 5px; background: rgba(148,163,184,0.06); }
#${MODAL_ID} .nt-follow-tree-child::before { content: ""; position: absolute; left: -16px; top: 50%; width: 12px; border-top: 1px solid rgba(148,163,184,0.3); }
#${MODAL_ID} .nt-follow-kind { flex: none; font-size: 11px; line-height: 18px; padding: 0 7px; border-radius: 999px; background: rgba(59,130,246,0.18); border: 1px solid rgba(59,130,246,0.35); }
#${MODAL_ID} .nt-follow-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
#${MODAL_ID} .nt-follow-row button, #${MODAL_ID} .nt-follow-tree-child button { flex: none; appearance: none; border: 1px solid rgba(148,163,184,0.35); border-radius: 6px; padding: 3px 9px; background: transparent; color: inherit; font-size: 12px; cursor: pointer; }
#${MODAL_ID} .nt-follow-foot { display: flex; align-items: center; gap: 10px; padding: 10px 16px 14px; border-top: 1px solid rgba(148,163,184,0.18); }
#${MODAL_ID} .nt-follow-hint { flex: 1 1 auto; font-size: 11px; opacity: 0.55; line-height: 1.4; }
#${MODAL_ID} .nt-follow-close { flex: none; appearance: none; border: 0; border-radius: 6px; padding: 6px 14px; background: #3b82f6; color: #eff6ff; font-size: 12px; font-weight: 600; cursor: pointer; }
`;
  document.head.appendChild(style);
}

function buildFollowBar(state) {
  ensureStyle();
  document.getElementById(BAR_ID)?.remove();
  const bar = document.createElement("div");
  bar.id = BAR_ID;
  bar.dataset.kind = "follow";
  bar.innerHTML = `
    <span class="nt-follow-dot"></span>
    <div class="nt-follow-body">
      <div class="nt-follow-msg"></div>
      <div class="nt-follow-sub"></div>
    </div>
    <div class="nt-follow-actions">
      ${state.mode === "children" ? `<button type="button" class="nt-follow-ok">${escapeHtml(L("confirm"))}</button>` : ""}
      <button type="button" class="nt-follow-cancel">${escapeHtml(L("cancel"))}</button>
    </div>
  `;
  document.body.appendChild(bar);
  const stop = (event) => event.stopPropagation();
  const ok = bar.querySelector(".nt-follow-ok");
  const cancel = bar.querySelector(".nt-follow-cancel");
  ok?.addEventListener("pointerdown", stop);
  cancel?.addEventListener("pointerdown", stop);
  ok?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    confirmChildrenBinding(state);
  });
  cancel?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    disarmFollowPick();
  });
  state.bar = bar;
  refreshFollowBar(state);
}

function refreshFollowBar(state) {
  const bar = state.bar || document.getElementById(BAR_ID);
  if (!bar || !bar.isConnected || bar.dataset.kind !== "follow") return;
  const count = state.followers.length;
  const msg = bar.querySelector(".nt-follow-msg");
  const sub = bar.querySelector(".nt-follow-sub");
  const ok = bar.querySelector(".nt-follow-ok");
  if (msg) {
    msg.textContent = state.mode === "parent"
      ? L("pickParentMsg", count)
      : L("pickChildrenMsg", itemName(state.parent), count);
  }
  if (sub) {
    sub.textContent = state.mode === "parent" ? L("pickParentSub") : L("pickChildrenSub");
  }
  if (ok) ok.disabled = count < 1;
}

function paintPickSelection(state) {
  try {
    const items = state.selectionAfter && state.selectionAfter.length
      ? state.selectionAfter.slice()
      : state.followers.slice();
    if (items.length) state.canvas.selectItems(items);
    else state.canvas.deselectAll?.();
  } catch (err) {
  }
}

function schedulePickReassert(state, delay = 0) {
  if (followPick !== state) return;
  const id = setTimeout(() => {
    state.timers = state.timers.filter((x) => x !== id);
    if (followPick !== state) return;
    paintPickSelection(state);
    refreshFollowBar(state);
  }, delay);
  state.timers.push(id);
}

function armPickGestureReassert(state) {
  schedulePickReassert(state, 0);
  try {
    requestAnimationFrame(() => {
      if (followPick !== state) return;
      paintPickSelection(state);
      refreshFollowBar(state);
    });
  } catch (err) {
  }
  const settle = () => {
    window.removeEventListener("click", settle, true);
    state.cleanups = state.cleanups.filter((x) => x !== settle);
    schedulePickReassert(state, 0);
    try {
      requestAnimationFrame(() => {
        if (followPick !== state) return;
        paintPickSelection(state);
        refreshFollowBar(state);
      });
    } catch (err) {
    }
  };
  window.addEventListener("click", settle, true);
  state.cleanups.push(settle);
}

function finishPickAfterGesture(state) {
  try {
    paintPickSelection(state);
  } catch (err) {
  }
  const settle = () => {
    window.removeEventListener("click", settle, true);
    state.cleanups = state.cleanups.filter((x) => x !== settle);
    paintPickSelection(state);
    try {
      requestAnimationFrame(() => {
        if (followPick === state) paintPickSelection(state);
      });
    } catch (err) {
    }
    const id = setTimeout(() => {
      if (followPick === state) {
        paintPickSelection(state);
        disarmFollowPick({ keepSelection: true });
      }
    }, 0);
    state.timers.push(id);
  };
  window.addEventListener("click", settle, true);
  state.cleanups.push(settle);
  const fallback = setTimeout(() => {
    if (followPick === state) disarmFollowPick({ keepSelection: true });
  }, 500);
  state.timers.push(fallback);
}

function disarmFollowPick(opts = {}) {
  if (!followPick) return;
  const state = followPick;
  followPick = null;
  try {
    for (const id of state.timers || []) clearTimeout(id);
    for (const fn of state.cleanups || []) {
      window.removeEventListener("pointerup", fn, false);
      window.removeEventListener("pointerup", fn, true);
      window.removeEventListener("mouseup", fn, false);
      window.removeEventListener("mouseup", fn, true);
      window.removeEventListener("click", fn, false);
      window.removeEventListener("click", fn, true);
    }
    state.el?.removeEventListener("pointerdown", state.handler, true);
    state.el?.removeEventListener("mousedown", state.swallow, true);
    state.el?.removeEventListener("pointerup", state.swallow, true);
    state.el?.removeEventListener("mouseup", state.swallow, true);
    state.el?.removeEventListener("click", state.swallow, true);
    window.removeEventListener("keydown", state.keyHandler, true);
    state.el.style.cursor = state.cursor;
  } catch (err) {
  }
  state.bar?.remove();
  if (!opts.keepSelection) {
    try {
      const items = (state.initialSelection || []).filter(Boolean);
      if (items.length) app.canvas?.selectItems?.(items);
      else app.canvas?.deselectAll?.();
    } catch (err) {
    }
  }
  try {
    app.canvas?.setDirty?.(true, true);
  } catch (err) {
  }
}

function startFollowPick(canvas, graph, mode, opts) {
  if (!canvas || !graph) return;
  if (followPick) disarmFollowPick({ keepSelection: true });
  if (followViewer) closeFollowViewer();
  const el = canvasElement();
  if (!el) return;
  const state = {
    canvas,
    graph,
    el,
    mode,
    parent: opts.parent || null,
    followers: (opts.followers || []).slice(),
    initialSelection: selectedAll(canvas),
    handler: null,
    keyHandler: null,
    swallow: null,
    cursor: "",
    timers: [],
    cleanups: [],
    finished: false,
    bar: null,
    selectionAfter: null,
  };
  state.handler = (event) => {
    if (followPick !== state) return;
    if (event.button !== 0) {
      disarmFollowPick();
      return;
    }
    if (state.finished) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const item = itemAtEvent(event, state.el, state.graph);
    if (!item) {
      disarmFollowPick();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (!isBindable(item) || !isItemInGraph(state.graph, item)) return;
    if (state.mode === "parent") {
      let followers = state.followers.slice();
      if (followers.includes(item)) {
        if (followers.length < 2) {
          toast("warn", L("selfFollow"));
          return;
        }
        followers = followers.filter((x) => x !== item);
      }
      const check = validateAssignments(state.graph, followers, item);
      if (!check.ok) {
        toast("warn", check.reason === "self" ? L("selfFollow") : L("cycle"));
        return;
      }
      const res = assignFollowers(state.canvas, followers, item);
      if (!res.ok) {
        toast("warn", L("bindFailed"));
        return;
      }
      state.followers = followers;
      state.finished = true;
      state.selectionAfter = [item];
      paintPickSelection(state);
      toast("success", L("bindDone"), L("bindDoneDetail", itemName(item), res.count));
      finishPickAfterGesture(state);
      return;
    }
    if (item === state.parent) {
      toast("warn", L("selfFollow"));
      return;
    }
    const at = state.followers.indexOf(item);
    if (at >= 0) {
      state.followers.splice(at, 1);
    } else {
      const check = validateAssignments(state.graph, [...state.followers, item], state.parent);
      if (!check.ok) {
        toast("warn", check.reason === "self" ? L("selfFollow") : L("cycle"));
        return;
      }
      state.followers.push(item);
    }
    paintPickSelection(state);
    refreshFollowBar(state);
    armPickGestureReassert(state);
  };
  state.swallow = (event) => {
    if (followPick !== state) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  };
  state.keyHandler = (event) => {
    if (followPick !== state) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      disarmFollowPick();
      return;
    }
    if (event.key === "Enter" && state.mode === "children") {
      event.preventDefault();
      event.stopPropagation();
      confirmChildrenBinding(state);
    }
  };
  try {
    state.cursor = el.style.cursor || "";
    el.style.cursor = "crosshair";
  } catch (err) {
  }
  el.addEventListener("pointerdown", state.handler, true);
  el.addEventListener("mousedown", state.swallow, true);
  el.addEventListener("pointerup", state.swallow, true);
  el.addEventListener("mouseup", state.swallow, true);
  el.addEventListener("click", state.swallow, true);
  window.addEventListener("keydown", state.keyHandler, true);
  followPick = state;
  buildFollowBar(state);
  paintPickSelection(state);
}

function startBindParentPick(canvas, followers) {
  const graph = currentGraph(canvas);
  if (!graph) return;
  const list = [];
  const seen = new Set();
  for (const item of followers || []) {
    if (!isBindable(item) || !isItemInGraph(graph, item)) continue;
    const key = itemKey(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    list.push(item);
  }
  if (!list.length) {
    toast("info", L("noFollowers"));
    return;
  }
  startFollowPick(canvas, graph, "parent", { followers: list });
}

function startBindChildrenPick(canvas, parentItem, initialFollowers) {
  const graph = currentGraph(canvas);
  if (!graph || !isBindable(parentItem) || !isItemInGraph(graph, parentItem)) return;
  const list = pruneFollowers(graph, initialFollowers || [], parentItem, true);
  startFollowPick(canvas, graph, "children", { parent: parentItem, followers: list });
}

function confirmChildrenBinding(state) {
  if (!state || followPick !== state || state.mode !== "children" || state.finished) return;
  if (!state.followers.length) {
    toast("info", L("noFollowers"));
    return;
  }
  const check = validateAssignments(state.graph, state.followers, state.parent);
  if (!check.ok) {
    toast("warn", check.reason === "self" ? L("selfFollow") : L("cycle"));
    return;
  }
  const res = assignFollowers(state.canvas, state.followers, state.parent);
  if (!res.ok) {
    toast("warn", L("bindFailed"));
    return;
  }
  state.finished = true;
  state.selectionAfter = [state.parent];
  paintPickSelection(state);
  toast("success", L("bindDone"), L("bindDoneDetail", itemName(state.parent), res.count));
  disarmFollowPick({ keepSelection: true });
}

function ensureViewer() {
  ensureStyle();
  let root = document.getElementById(MODAL_ID);
  if (root) return root;
  root = document.createElement("div");
  root.id = MODAL_ID;
  root.innerHTML = `
    <div class="nt-follow-dialog" role="dialog" aria-modal="true">
      <div class="nt-follow-head">
        <div class="nt-follow-headtext">
          <div class="nt-follow-title"></div>
          <div class="nt-follow-sub"></div>
        </div>
        <span class="nt-follow-grip" aria-hidden="true">⠿</span>
      </div>
      <div class="nt-follow-content"></div>
      <div class="nt-follow-foot">
        <div class="nt-follow-hint"></div>
        <button type="button" class="nt-follow-close"></button>
      </div>
    </div>
  `;
  document.body.appendChild(root);
  return root;
}

function enableViewerDrag(viewer) {
  const root = document.getElementById(MODAL_ID);
  const dialog = root?.querySelector(".nt-follow-dialog");
  const head = root?.querySelector(".nt-follow-head");
  if (!dialog || !head) return;
  const rootRect = root.getBoundingClientRect();
  const rect = dialog.getBoundingClientRect();
  viewer.left = Math.max(0, Math.min(Math.max(0, rootRect.width - rect.width), rect.left - rootRect.left));
  viewer.top = Math.max(0, Math.min(Math.max(0, rootRect.height - rect.height), rect.top - rootRect.top));
  dialog.style.position = "absolute";
  dialog.style.left = `${viewer.left}px`;
  dialog.style.top = `${viewer.top}px`;
  dialog.style.margin = "0";
  let activeCleanup = null;
  const maxLeft = Math.max(0, rootRect.width - rect.width);
  const maxTop = Math.max(0, rootRect.height - rect.height);
  head.title = L("dragWindow");
  const onDown = (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const startLeft = viewer.left;
    const startTop = viewer.top;
    const onMove = (moveEvent) => {
      viewer.left = Math.min(maxLeft, Math.max(0, startLeft + (moveEvent.clientX - startX)));
      viewer.top = Math.min(maxTop, Math.max(0, startTop + (moveEvent.clientY - startY)));
      dialog.style.left = `${viewer.left}px`;
      dialog.style.top = `${viewer.top}px`;
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
      activeCleanup = null;
    };
    activeCleanup = onUp;
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
  };
  head.addEventListener("pointerdown", onDown);
  viewer.dragCleanup = () => {
    head.removeEventListener("pointerdown", onDown);
    if (activeCleanup) activeCleanup();
  };
}

function appendViewerItem(parent, item) {
  const kind = document.createElement("span");
  kind.className = "nt-follow-kind";
  kind.textContent = kindLabelWithId(item);
  const name = document.createElement("span");
  name.className = "nt-follow-name";
  name.textContent = itemName(item);
  name.title = `${kindLabelWithId(item)} · ${itemName(item)}`;
  parent.append(kind, name);
}

function addViewerSection(container, labelText, items, emptyText, detachText, onDetach) {
  const section = document.createElement("section");
  section.className = "nt-follow-section";
  const title = document.createElement("div");
  title.className = "nt-follow-section-title";
  title.textContent = labelText;
  section.appendChild(title);
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "nt-follow-empty";
    empty.textContent = emptyText;
    section.appendChild(empty);
    container.appendChild(section);
    return;
  }
  for (const item of items) {
    const row = document.createElement("div");
    row.className = "nt-follow-row";
    row.dataset.key = itemKey(item);
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = detachText;
    button.addEventListener("pointerdown", (event) => event.stopPropagation());
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      onDetach(item);
    });
    appendViewerItem(row, item);
    row.appendChild(button);
    section.appendChild(row);
  }
  container.appendChild(section);
}

function compareViewerItems(a, b) {
  const ai = Number(a?.id);
  const bi = Number(b?.id);
  if (Number.isFinite(ai) && Number.isFinite(bi) && ai !== bi) return ai - bi;
  return itemKey(a).localeCompare(itemKey(b));
}

function allBindingGroups(graph) {
  const index = buildRelationIndex(graph);
  const groups = [];
  let childCount = 0;
  for (const [parent, children] of index.childrenByParent.entries()) {
    if (!isBindable(parent)) continue;
    const list = Array.from(children || []).filter(isBindable).sort(compareViewerItems);
    if (!list.length) continue;
    groups.push({ parent, children: list });
    childCount += list.length;
  }
  groups.sort((a, b) => compareViewerItems(a.parent, b.parent));
  return { groups, childCount };
}

function addBindingTree(container, canvas, parent, children) {
  const section = document.createElement("section");
  section.className = "nt-follow-section nt-follow-tree";
  section.dataset.parentKey = itemKey(parent);
  const parentRow = document.createElement("div");
  parentRow.className = "nt-follow-tree-parent";
  parentRow.dataset.key = itemKey(parent);
  const tag = document.createElement("span");
  tag.className = "nt-follow-parent-tag";
  tag.textContent = L("parentTag");
  parentRow.appendChild(tag);
  appendViewerItem(parentRow, parent);
  const count = document.createElement("span");
  count.className = "nt-follow-child-count";
  count.textContent = L("childCount", children.length);
  parentRow.appendChild(count);
  const box = document.createElement("div");
  box.className = "nt-follow-tree-children";
  for (const child of children) {
    const row = document.createElement("div");
    row.className = "nt-follow-tree-child";
    row.dataset.childKey = itemKey(child);
    appendViewerItem(row, child);
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = L("detach");
    button.addEventListener("pointerdown", (event) => event.stopPropagation());
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (detachParent(canvas, child)) toast("success", L("detachDone"));
      renderFollowViewer();
    });
    row.appendChild(button);
    box.appendChild(row);
  }
  section.append(parentRow, box);
  container.appendChild(section);
}

function renderFollowViewer() {
  if (!followViewer) return;
  const { graph, key, canvas, all } = followViewer;
  const root = document.getElementById(MODAL_ID);
  if (!root) {
    closeFollowViewer();
    return;
  }
  const title = root.querySelector(".nt-follow-title");
  const sub = root.querySelector(".nt-follow-sub");
  const content = root.querySelector(".nt-follow-content");
  const hint = root.querySelector(".nt-follow-hint");
  const close = root.querySelector(".nt-follow-close");
  if (!title || !sub || !content || !hint || !close) return;
  hint.textContent = L("viewHint");
  close.textContent = L("close");
  close.onclick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    closeFollowViewer();
  };
  content.replaceChildren();
  if (all) {
    const { groups, childCount } = allBindingGroups(graph);
    title.textContent = `🔗 ${L("allTitle")}`;
    sub.textContent = L("allSub", groups.length, childCount);
    if (!groups.length) {
      const empty = document.createElement("div");
      empty.className = "nt-follow-empty";
      empty.textContent = L("allEmpty");
      content.appendChild(empty);
      return;
    }
    const heading = document.createElement("div");
    heading.className = "nt-follow-section-title";
    heading.textContent = L("allDirection");
    content.appendChild(heading);
    for (const group of groups) addBindingTree(content, canvas, group.parent, group.children);
    return;
  }
  const item = resolveItem(graph, key);
  if (!item || !isBindable(item) || !isItemInGraph(graph, item)) {
    closeFollowViewer();
    return;
  }
  title.textContent = `🔗 ${L("viewTitle")}`;
  sub.textContent = `${kindLabelWithId(item)} · ${itemName(item)}`;
  const index = buildRelationIndex(graph);
  const parentKey = index.parentByKey.get(key);
  const parent = parentKey ? resolveItem(graph, parentKey) : null;
  const children = index.childrenByParent.get(item) || [];
  addViewerSection(
    content,
    L("viewParent"),
    parent ? [parent] : [],
    L("noParent"),
    L("detachParent"),
    (target) => {
      if (detachParent(canvas, item)) toast("success", L("detachDone"));
      renderFollowViewer();
    },
  );
  addViewerSection(
    content,
    `${L("viewChildren")} · ${children.length}`,
    children,
    L("noChildren"),
    L("detach"),
    (target) => {
      if (detachParent(canvas, target)) toast("success", L("detachDone"));
      renderFollowViewer();
    },
  );
}

function openFollowViewer(canvas, targetItem) {
  const graph = currentGraph(canvas);
  const key = itemKey(targetItem);
  if (!graph || !key || !isBindable(targetItem) || !isItemInGraph(graph, targetItem)) return;
  if (followPick) disarmFollowPick({ keepSelection: true });
  closeFollowViewer();
  const root = ensureViewer();
  followViewer = {
    canvas,
    graph,
    key,
    onKey: (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closeFollowViewer();
    },
    onDown: (event) => {
      if (event.target === root) closeFollowViewer();
    },
  };
  window.addEventListener("keydown", followViewer.onKey, true);
  root.addEventListener("pointerdown", followViewer.onDown);
  renderFollowViewer();
  if (followViewer) enableViewerDrag(followViewer);
}

function openAllFollowViewer(canvas) {
  const graph = currentGraph(canvas);
  if (!graph) return;
  if (followPick) disarmFollowPick({ keepSelection: true });
  closeFollowViewer();
  const root = ensureViewer();
  followViewer = {
    canvas,
    graph,
    all: true,
    key: "",
    onKey: (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closeFollowViewer();
    },
    onDown: (event) => {
      if (event.target === root) closeFollowViewer();
    },
  };
  window.addEventListener("keydown", followViewer.onKey, true);
  root.addEventListener("pointerdown", followViewer.onDown);
  renderFollowViewer();
  if (followViewer) enableViewerDrag(followViewer);
}

function closeFollowViewer() {
  if (!followViewer) return;
  try {
    followViewer.dragCleanup?.();
    window.removeEventListener("keydown", followViewer.onKey, true);
    document.getElementById(MODAL_ID)?.removeEventListener("pointerdown", followViewer.onDown);
  } catch (err) {
  }
  document.getElementById(MODAL_ID)?.remove();
  followViewer = null;
}

const followDragSessions = new WeakMap();

function snapshotGraphPositions(graph) {
  const map = new Map();
  const add = (item) => {
    if (!item || map.has(item)) return;
    const pos = itemPos(item);
    if (pos) map.set(item, pos);
  };
  try {
    for (const node of graph?._nodes || []) add(node);
    for (const group of graph?._groups || []) add(group);
    const reroutes = graph?.reroutes;
    if (reroutes) {
      if (typeof reroutes.values === "function") {
        for (const reroute of reroutes.values()) add(reroute);
      } else if (Array.isArray(reroutes)) {
        for (const reroute of reroutes) add(reroute);
      } else if (typeof reroutes === "object") {
        for (const reroute of Object.values(reroutes)) add(reroute);
      }
    }
  } catch (err) {
  }
  return map;
}

function directDragItems(canvas) {
  const out = new Set();
  const selected = selectedAll(canvas);
  const mods = canvas?._lastDragModifiers || {};
  const selectionOnly = !!(mods.ctrlKey || mods.metaKey);
  const add = (item) => {
    if (!item || out.has(item) || isPinned(item)) return;
    out.add(item);
    if (!selectionOnly && isGroupItem(item)) {
      for (const child of item.children || []) add(child);
    }
  };
  for (const item of selected) add(item);
  return out;
}

function collectAffectedDragItems(state, directSet) {
  const affected = new Set(directSet);
  const queue = Array.from(directSet);
  const queued = new Set(queue);
  const add = (item) => {
    if (!item || affected.has(item) || isPinned(item) || queued.has(item)) return;
    affected.add(item);
    queue.push(item);
    queued.add(item);
  };
  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    if (!item || isPinned(item)) continue;
    const followers = state.index.childrenByParent.get(item) || [];
    for (const child of followers) add(child);
    if (isGroupItem(item) && !directSet.has(item)) {
      if (!state.recomputed.has(item)) {
        try {
          item.recomputeInsideNodes?.();
        } catch (err) {
        }
        state.recomputed.add(item);
      }
      for (const child of item.children || []) add(child);
    }
  }
  return affected;
}

function pickDragDelta(state, directSet) {
  let found = false;
  let dx = 0;
  let dy = 0;
  for (const item of directSet) {
    const base = state.initial.get(item);
    const cur = itemPos(item);
    if (!base || !cur) continue;
    found = true;
    dx = cur[0] - base[0];
    dy = cur[1] - base[1];
    if (Math.abs(dx) > 0.0001 || Math.abs(dy) > 0.0001) break;
  }
  return found ? [dx, dy] : [0, 0];
}

function setItemPosition(item, x, y) {
  try {
    if (isGroupItem(item) || typeof item.setPos !== "function") {
      item.pos = [x, y];
      return;
    }
    item.setPos(x, y);
  } catch (err) {
    try {
      item.pos = [x, y];
    } catch (err2) {
    }
  }
}

function tickFollowDrag(state) {
  if (!state || followDragSessions.get(state.canvas) !== state) return;
  const canvas = state.canvas;
  const graph = currentGraph(canvas);
  if (!graph || graph !== state.graph) return;
  const directSet = directDragItems(canvas);
  if (!directSet.size) return;
  const [dx, dy] = pickDragDelta(state, directSet);
  const affected = collectAffectedDragItems(state, directSet);
  let changed = false;
  for (const item of affected) {
    if (directSet.has(item) || isPinned(item)) continue;
    if (!itemPos(item)) continue;
    let base = state.initial.get(item);
    if (!base) {
      base = itemPos(item);
      if (!base) continue;
      state.initial.set(item, base);
    }
    const x = base[0] + dx;
    const y = base[1] + dy;
    const cur = itemPos(item);
    if (cur && Math.abs(cur[0] - x) < 0.0001 && Math.abs(cur[1] - y) < 0.0001) continue;
    setItemPosition(item, x, y);
    changed = true;
  }
  if (changed) {
    try {
      canvas.setDirty?.(true, true);
      graph.setDirtyCanvas?.(true, true);
    } catch (err) {
    }
  }
}

function finishFollowDrag(canvas) {
  const state = followDragSessions.get(canvas);
  if (!state) return;
  try {
    tickFollowDrag(state);
  } catch (err) {
  }
  if (state.raf) {
    try {
      cancelAnimationFrame(state.raf);
    } catch (err) {
    }
  }
  state.raf = 0;
  followDragSessions.delete(canvas);
}

function scheduleFollowDrag(state) {
  if (!state || followDragSessions.get(state.canvas) !== state || state.raf) return;
  state.raf = requestAnimationFrame(() => {
    state.raf = 0;
    if (followDragSessions.get(state.canvas) !== state) return;
    if (!state.canvas.isDragging) {
      finishFollowDrag(state.canvas);
      return;
    }
    try {
      tickFollowDrag(state);
    } catch (err) {
    }
    if (followDragSessions.get(state.canvas) === state) scheduleFollowDrag(state);
  });
}

function startFollowDrag(canvas) {
  const graph = currentGraph(canvas);
  if (!canvas || !graph) return;
  const index = buildRelationIndex(graph);
  if (!index.childrenByParent.size) return;
  finishFollowDrag(canvas);
  const state = {
    canvas,
    graph,
    index,
    initial: snapshotGraphPositions(graph),
    recomputed: new Set(),
    raf: 0,
  };
  followDragSessions.set(canvas, state);
  scheduleFollowDrag(state);
}

function patchDragHooks() {
  let proto = null;
  try {
    proto = app.canvas?.constructor?.prototype ?? window.LGraphCanvas?.prototype ?? null;
  } catch (err) {
    proto = null;
  }
  if (!proto) return false;
  if (proto.__ntFollowDragPatched) return true;
  const start = proto._startDraggingItems;
  const end = proto._processDraggedItems;
  if (typeof start !== "function" || typeof end !== "function") return false;
  proto._startDraggingItems = function (...args) {
    const result = start.apply(this, args);
    try {
      startFollowDrag(this);
    } catch (err) {
    }
    return result;
  };
  proto._processDraggedItems = function (...args) {
    const result = end.apply(this, args);
    try {
      finishFollowDrag(this);
    } catch (err) {
    }
    return result;
  };
  proto.__ntFollowDragPatched = true;
  return true;
}

app.registerExtension({
  name: EXT_NAME,

  async setup() {
    patchLegacyNodeMenu();
    patchGroupNativeMenu();
    patchDragHooks();
    guardMenus();
  },

  getNodeMenuItems(node) {
    newMenuApiUsed = true;
    const canvas = app.canvas;
    if (!node) return [];
    return buildRelationItems(node, canvas);
  },

  getCanvasMenuItems(canvas) {
    const graph = currentGraph(canvas);
    if (!graph) return [];
    const group = groupUnderMouse(canvas);
    if (group) return buildRelationItems(group, canvas);
    const count = Object.keys(sanitizeLinks(graph)).length;
    if (!count) return [];
    return [
      {
        content: `🔗 ${L("viewAll")}`,
        callback: () => openAllFollowViewer(canvas),
      },
      {
        content: `🧹 ${L("clearAll")}（${count}）`,
        callback: () => clearAllBindings(canvas),
      },
    ];
  },
});
