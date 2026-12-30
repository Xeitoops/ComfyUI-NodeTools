import { app } from "../../scripts/app.js";

const EXT_NAME = "NodeTools.GroupSizeTools";
const LOG = "NodeTools-group-size";
const STORE_KEY = "NodeTools.GroupSizeTools.clipboard";
const ITEM_RE = /复制框宽高|粘贴框宽高|Copy group size|Paste group size|合并分组框|合并框|Merge groups/;
const ANCHOR_RE = /^(Add Group|添加组)$/;

let armed = null;
let mergeArmed = null;

const TEXT = {
  zh: {
    copy: "复制框宽高（右键）",
    copyPick: "复制框宽高（点击-仅框）",
    copyPickNodes: "复制框宽高（点击-含节点）",
    pasteOnly: "粘贴框宽高（仅框）",
    pasteNodes: "粘贴框宽高（含节点）",
    noneCopied: "还没有复制过框宽高",
    noGroup: "这里没有框",
    failed: "粘贴失败",
    copied: "已复制框宽高",
    copiedDetail: (w, h, n) => (n > 0 ? `${w} × ${h} · ${n} 个节点` : `${w} × ${h}`),
    pasted: "已粘贴框宽高",
    pastedDetail: (w, h) => `${w} × ${h}`,
    pastedNodes: "已粘贴框宽高（含节点）",
    pastedNodesDetail: (w, h, ok, all, flex, moved, unresolved) => {
      const parts = [`${w} × ${h}`];
      if (all > 0) parts.push(ok === all ? `${ok} 个节点` : `${ok}/${all} 个节点`);
      if (flex > 0) parts.push(`相近匹配 ${flex}`);
      if (moved > 0) parts.push(`挪开 ${moved}`);
      if (unresolved > 0) parts.push(`未挪开 ${unresolved}`);
      return parts.join(" · ");
    },
    pickTitle: "左键点一个框，立即粘贴框宽高",
    pickTitleNodes: "左键点一个框，立即粘贴框宽高（含节点）",
    pickSub: (w, h) => `框宽高 ${w} × ${h} · 取消：Esc / 右键 / 点空白`,
    pickSubNodes: (w, h) => `框宽高 ${w} × ${h}（含节点）· 取消：Esc / 右键 / 点空白`,
    doneCount: (n) => `已粘贴 ${n} 个`,
    alreadyDone: "这个框已经贴过了",
    merge: "合并分组框",
    mergePickMsg: (n) => `合并分组框：已选 ${n} 个框`,
    mergePickSub: "继续点其他框加入 · 点「确定合并」 · 取消：Esc / 右键 / 点空白",
    mergeConfirm: "确定",
    mergeCancel: "取消",
    mergeNeedTwo: "至少需要选择两个框",
    mergePinned: "被 Pin 固定的框不能合并，请先取消 Pin",
    mergeNoEnough: "至少需要两个框",
    mergeDone: "已合并分组框",
    mergeDoneDetail: (name, w, h) => `${name} · ${w} × ${h}`,
    mergeFail: "合并分组框失败",
  },
  en: {
    copy: "Copy group size (right-click)",
    copyPick: "Copy group size (click, group only)",
    copyPickNodes: "Copy group size (click, with nodes)",
    pasteOnly: "Paste group size (group only)",
    pasteNodes: "Paste group size (with nodes)",
    noneCopied: "No group size copied yet",
    noGroup: "No group here",
    failed: "Paste failed",
    copied: "Group size copied",
    copiedDetail: (w, h, n) => (n > 0 ? `${w} × ${h} · ${n} nodes` : `${w} × ${h}`),
    pasted: "Group size pasted",
    pastedDetail: (w, h) => `${w} × ${h}`,
    pastedNodes: "Group size and node layout pasted",
    pastedNodesDetail: (w, h, ok, all, flex, moved, unresolved) => {
      const parts = [`${w} × ${h}`];
      if (all > 0) parts.push(ok === all ? `${ok} nodes` : `${ok}/${all} nodes`);
      if (flex > 0) parts.push(`similar-type ${flex}`);
      if (moved > 0) parts.push(`moved ${moved}`);
      if (unresolved > 0) parts.push(`not moved ${unresolved}`);
      return parts.join(" · ");
    },
    pickTitle: "Left-click a group to paste its size",
    pickTitleNodes: "Left-click a group to paste its size and node layout",
    pickSub: (w, h) => `Group size ${w} × ${h} · Cancel: Esc / right-click / click empty canvas`,
    pickSubNodes: (w, h) => `Group size ${w} × ${h} (with nodes) · Cancel: Esc / right-click / click empty canvas`,
    doneCount: (n) => `Pasted ${n}`,
    alreadyDone: "This group was already done",
    merge: "Merge groups",
    mergePickMsg: (n) => `Merge groups: ${n} selected`,
    mergePickSub: "Click more groups to add · press Merge when done · Cancel: Esc / right-click / click empty canvas",
    mergeConfirm: "OK",
    mergeCancel: "Cancel",
    mergeNeedTwo: "Select at least two groups",
    mergePinned: "A pinned group cannot be merged. Unpin it first.",
    mergeNoEnough: "Need at least two groups",
    mergeDone: "Groups merged",
    mergeDoneDetail: (name, w, h) => `${name} · ${w} × ${h}`,
    mergeFail: "Failed to merge groups",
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

function round2(value) {
  return Math.round(value * 100) / 100;
}

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function currentGraph(canvas) {
  try {
    return canvas?.graph ?? app.canvas?.graph ?? app.graph ?? null;
  } catch (err) {
    return null;
  }
}

function groupPos(group) {
  try {
    const p = group?.pos;
    if (!p) return null;
    const x = Number(p[0]);
    const y = Number(p[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return [x, y];
  } catch (err) {
    return null;
  }
}

function groupSizeOf(group) {
  try {
    const s = group?.size;
    if (!s) return null;
    const w = Number(s[0]);
    const h = Number(s[1]);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
    return { w, h };
  } catch (err) {
    return null;
  }
}

function groupBounds(group) {
  try {
    const b = group?.boundingRect;
    if (b && b.length >= 4) {
      const out = [Number(b[0]), Number(b[1]), Number(b[2]), Number(b[3])];
      if (out.every(Number.isFinite) && out[2] > 0 && out[3] > 0) return out;
    }
  } catch (err) {
  }
  const p = groupPos(group);
  const s = groupSizeOf(group);
  if (!p || !s) return null;
  return [p[0], p[1], s.w, s.h];
}

function groupAtPoint(graph, gx, gy) {
  if (!graph) return null;
  try {
    if (typeof graph.getGroupOnPos === "function") {
      const g = graph.getGroupOnPos(gx, gy);
      if (g) return g;
    }
  } catch (err) {
  }
  const groups = graph._groups;
  if (!Array.isArray(groups)) return null;
  for (let i = groups.length - 1; i >= 0; i--) {
    const b = groupBounds(groups[i]);
    if (b && gx >= b[0] && gy >= b[1] && gx <= b[0] + b[2] && gy <= b[1] + b[3]) return groups[i];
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

function nodeType(node) {
  try {
    return String(node?.type ?? node?.comfyClass ?? "");
  } catch (err) {
    return "";
  }
}

function nodeTitle(node) {
  try {
    return String(node?.title ?? "").trim();
  } catch (err) {
    return "";
  }
}

function nodeSizeOf(node) {
  try {
    const s = node?.size;
    if (!s) return null;
    const w = Number(s[0]);
    const h = Number(s[1]);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
    return { w, h };
  } catch (err) {
    return null;
  }
}

function snapshotGroup(group) {
  const pos = groupPos(group);
  const size = groupSizeOf(group);
  if (!group || !pos || !size) return null;
  try {
    if (typeof group.recomputeInsideNodes === "function") group.recomputeInsideNodes();
  } catch (err) {
  }
  const nodes = [];
  const list = Array.isArray(group.nodes) ? group.nodes : [];
  for (const node of list) {
    const np = node?.pos;
    const ns = nodeSizeOf(node);
    if (!np || !ns) continue;
    const x = Number(np[0]);
    const y = Number(np[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    nodes.push({
      type: nodeType(node),
      title: nodeTitle(node),
      rx: round2(x - pos[0]),
      ry: round2(y - pos[1]),
      w: round2(ns.w),
      h: round2(ns.h),
    });
  }
  return { w: round2(size.w), h: round2(size.h), nodes };
}

function cleanSnapshot(value) {
  if (!value || typeof value !== "object") return null;
  const w = num(value.w, NaN);
  const h = num(value.h, NaN);
  if (!(w > 0) || !(h > 0)) return null;
  const nodes = [];
  if (Array.isArray(value.nodes)) {
    for (const item of value.nodes) {
      if (!item || typeof item !== "object") continue;
      const rx = num(item.rx, NaN);
      const ry = num(item.ry, NaN);
      const nw = num(item.w, NaN);
      const nh = num(item.h, NaN);
      if (![rx, ry, nw, nh].every((v) => Number.isFinite(v))) continue;
      if (!(nw > 0) || !(nh > 0)) continue;
      nodes.push({
        type: String(item.type ?? ""),
        title: String(item.title ?? ""),
        rx: round2(rx),
        ry: round2(ry),
        w: round2(nw),
        h: round2(nh),
      });
    }
  }
  return { w: round2(w), h: round2(h), nodes };
}

let memoryClipboard = null;

function loadClipboard() {
  try {
    const raw = globalThis.sessionStorage?.getItem(STORE_KEY);
    if (raw) {
      const snap = cleanSnapshot(JSON.parse(raw));
      if (snap) {
        memoryClipboard = snap;
        return snap;
      }
    }
  } catch (err) {
  }
  return memoryClipboard;
}

function saveClipboard(snap) {
  const clean = cleanSnapshot(snap);
  if (!clean) return null;
  memoryClipboard = clean;
  try {
    globalThis.sessionStorage?.setItem(STORE_KEY, JSON.stringify(clean));
  } catch (err) {
  }
  return clean;
}

function matchNodes(srcNodes, targets) {
  const info = targets.map((node) => ({ node, type: nodeType(node), title: nodeTitle(node), used: false }));
  const source = srcNodes.map((item) => ({ item, used: false }));
  const pairs = [];
  const make = (s, t, flex) => {
    s.used = true;
    t.used = true;
    pairs.push({ source: s.item, target: t.node, flex });
  };
  for (const s of source) {
    if (!s.item.title) continue;
    for (const t of info) {
      if (t.used) continue;
      if (t.type !== s.item.type || t.title !== s.item.title) continue;
      make(s, t, false);
      break;
    }
  }
  const titleCand = [];
  for (let i = 0; i < source.length; i++) {
    const s = source[i];
    if (s.used) continue;
    for (let j = 0; j < info.length; j++) {
      const t = info[j];
      if (t.used) continue;
      if (t.type !== s.item.type) continue;
      const sim = titleSimilarity(s.item.title, t.title);
      if (sim <= 0) continue;
      titleCand.push({ sim, i, j, s, t });
    }
  }
  titleCand.sort((a, b) => b.sim - a.sim || a.i - b.i || a.j - b.j);
  for (const c of titleCand) {
    if (c.s.used || c.t.used) continue;
    make(c.s, c.t, false);
  }
  for (const s of source) {
    if (s.used) continue;
    for (const t of info) {
      if (t.used) continue;
      if (t.type !== s.item.type) continue;
      make(s, t, false);
      break;
    }
  }
  if (source.length === info.length) {
    const wa = source.filter((s) => !s.used);
    const wb = info.filter((t) => !t.used);
    if (wa.length && wb.length) {
      const cand = [];
      for (let i = 0; i < wa.length; i++) {
        for (let j = 0; j < wb.length; j++) {
          const ts = typeSimilarity(wa[i].item.type, wb[j].type);
          if (ts < 0.6) continue;
          const tt = titleSimilarity(wa[i].item.title, wb[j].title);
          cand.push({ score: ts * 0.8 + tt * 0.2, i, j, s: wa[i], t: wb[j] });
        }
      }
      cand.sort((a, b) => b.score - a.score || a.i - b.i || a.j - b.j);
      for (const c of cand) {
        if (c.s.used || c.t.used) continue;
        make(c.s, c.t, true);
      }
    }
  }
  return pairs;
}

function cleanTypeName(value) {
  try {
    return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  } catch (err) {
    return "";
  }
}

function editDistance(a, b) {
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = [];
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[n];
}

function typeSimilarity(a, b) {
  const x = cleanTypeName(a);
  const y = cleanTypeName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const short = x.length <= y.length ? x : y;
  const long = short === x ? y : x;
  let score = 1 - editDistance(x, y) / Math.max(x.length, y.length);
  if (short.length >= 8 && (long.startsWith(short) || long.includes(short))) score = Math.max(score, 0.9);
  return score;
}

function titleTokens(value) {
  try {
    const out = new Set();
    const text = String(value ?? "").toLowerCase().replace(/[+-]/g, (m) => ` ${m} `);
    for (const part of text.split(/[^\p{L}\p{N}+\-]+/u)) {
      if (part) out.add(part);
    }
    return out;
  } catch (err) {
    return new Set();
  }
}

function titleSimilarity(a, b) {
  const x = titleTokens(a);
  const y = titleTokens(b);
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const part of x) if (y.has(part)) shared++;
  return shared / (x.size + y.size - shared);
}

function rectOf(node) {
  try {
    const p = node?.pos;
    const s = node?.size;
    if (!p || !s) return null;
    const x = Number(p[0]);
    const y = Number(p[1]);
    const w = Number(s[0]);
    const h = Number(s[1]);
    if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
    const title = Number(node?.constructor?.titleHeight);
    const th = Number.isFinite(title) && title > 0 ? title : 30;
    return [x, y - th, w, h + th];
  } catch (err) {
    return null;
  }
}

function rectAt(node, x, y) {
  const base = rectOf(node);
  if (!base) return null;
  try {
    const px = Number(node.pos[0]);
    const py = Number(node.pos[1]);
    return [x + (base[0] - px), y + (base[1] - py), base[2], base[3]];
  } catch (err) {
    return [x, y - 30, Number(node?.size?.[0]) || 0, (Number(node?.size?.[1]) || 0) + 30];
  }
}

function rectsHit(a, b, pad) {
  const p = pad ?? 0;
  return a[0] < b[0] + b[2] + p && a[0] + a[2] + p > b[0] && a[1] < b[1] + b[3] + p && a[1] + a[3] + p > b[1];
}

function findFreeSpot(node, frame, titleHeight, obstacles, gap) {
  const base = rectOf(node);
  if (!base || !frame) return null;
  const title = num(titleHeight, 30);
  const offX = base[0] - Number(node.pos[0]);
  const offY = base[1] - Number(node.pos[1]);
  const w = base[2];
  const h = base[3];
  const margin = 4;
  const left = frame[0] + margin;
  const top = frame[1] + title + margin;
  const right = frame[0] + frame[2] - margin;
  const bottom = frame[1] + frame[3] - margin;
  const minX = left - offX;
  const maxX = right - w - offX;
  const minY = top - offY;
  const maxY = bottom - h - offY;
  if (maxX < minX || maxY < minY) return null;
  const region = [left, top, right - left, bottom - top];
  const local = [];
  for (const other of obstacles) {
    if (other === node) continue;
    const r = rectOf(other);
    if (r && rectsHit(r, region, num(gap, 0) + 2)) local.push(r);
  }
  const px = Number(node.pos[0]);
  const py = Number(node.pos[1]);
  for (const g of [Math.max(0, num(gap, 0)), 0]) {
    const xs = [minX, maxX, Math.min(maxX, Math.max(minX, px))];
    const ys = [minY, maxY, Math.min(maxY, Math.max(minY, py))];
    for (const r of local) {
      const rx1 = r[0] + r[2] + g - offX;
      const rx2 = r[0] - g - w - offX;
      if (rx1 >= minX && rx1 <= maxX) xs.push(rx1);
      if (rx2 >= minX && rx2 <= maxX) xs.push(rx2);
      const ry1 = r[1] + r[3] + g - offY;
      const ry2 = r[1] - g - h - offY;
      if (ry1 >= minY && ry1 <= maxY) ys.push(ry1);
      if (ry2 >= minY && ry2 <= maxY) ys.push(ry2);
    }
    const ux = [...new Set(xs)];
    const uy = [...new Set(ys)];
    let best = null;
    let bestD = Infinity;
    for (const x of ux) {
      for (const y of uy) {
        const rect = [x + offX, y + offY, w, h];
        if (rect[0] < left - 0.01 || rect[1] < top - 0.01 || rect[0] + w > right + 0.01 || rect[1] + h > bottom + 0.01) continue;
        let clash = false;
        for (const r of local) {
          if (rectsHit(rect, r, g)) {
            clash = true;
            break;
          }
        }
        if (clash) continue;
        const dx = x - px;
        const dy = y - py;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = [x, y];
        }
      }
    }
    if (best) return best;
  }
  return null;
}

function findOutsideSpot(node, frame, obstacles, pad) {
  const base = rectOf(node);
  if (!base) return null;
  if (!frame) return null;
  const w = base[2];
  const h = base[3];
  const gap = 16;
  const candidates = [];
  const test = (x, y) => {
    const rect = rectAt(node, x, y);
    if (!rect) return;
    if (rectsHit(rect, frame, gap)) return;
    for (const other of obstacles) {
      if (other === node) continue;
      const or = rectOf(other);
      if (or && rectsHit(rect, or, pad)) return;
    }
    candidates.push([Math.round(x), Math.round(y), Math.abs(x - node.pos[0]) + Math.abs(y - node.pos[1])]);
  };
  const ys = [];
  for (let y = frame[1] - h - gap; y <= frame[1] + frame[3] + gap; y += 22) ys.push(y);
  for (let k = 0; k < 6; k++) {
    const right = frame[0] + frame[2] + gap + k * 32;
    const left = frame[0] - w - gap - k * 32;
    for (const y of ys) {
      test(right, y);
      test(left, y);
    }
  }
  const xs = [];
  for (let x = frame[0] - w - gap; x <= frame[0] + frame[2] + gap + w; x += 24) xs.push(x);
  for (let k = 0; k < 6; k++) {
    const bottom = frame[1] + frame[3] + gap + k * 32;
    const top = frame[1] - h - gap - k * 32;
    for (const x of xs) {
      test(x, bottom);
      test(x, top);
    }
  }
  candidates.sort((a, b) => a[2] - b[2]);
  return candidates[0] ? [candidates[0][0], candidates[0][1]] : null;
}

function setNodePos(node, x, y) {
  try {
    if (typeof node?.setPos === "function") node.setPos(x, y);
    else if (node) node.pos = [x, y];
  } catch (err) {
  }
}

function groupDisplayName(group) {
  const name = String(group?.title || "").trim();
  if (name) return name;
  return group?.id !== undefined ? `#${group.id}` : "";
}

function isCustomGroupTitle(group) {
  const name = String(group?.title ?? "").trim();
  if (!name) return false;
  return !/^(group|分组|组)$/i.test(name);
}

function mergedBoundsOf(groups) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const group of groups || []) {
    const b = groupBounds(group);
    if (!b) continue;
    left = Math.min(left, b[0]);
    top = Math.min(top, b[1]);
    right = Math.max(right, b[0] + b[2]);
    bottom = Math.max(bottom, b[1] + b[3]);
  }
  if (!Number.isFinite(left) || !Number.isFinite(top) || right <= left || bottom <= top) return null;
  return [left, top, right - left, bottom - top];
}

function groupSelection(canvas = app.canvas) {
  const graph = currentGraph(canvas);
  const all = Array.isArray(graph?._groups) ? graph._groups : [];
  const out = [];
  try {
    for (const item of canvas?.selectedItems || []) {
      if (all.includes(item) && !out.includes(item)) out.push(item);
    }
  } catch (err) {
  }
  return out;
}

function orderedMergeSelection(contextGroup, canvas = app.canvas) {
  const sel = groupSelection(canvas);
  if (sel.length >= 2) return sel.slice();
  if (contextGroup && sel.includes(contextGroup) && sel.length === 1) return sel.slice();
  return [];
}

function selectCanvasGroups(groups) {
  try {
    if (app.canvas && typeof app.canvas.selectItems === "function") {
      app.canvas.selectItems(groups);
      app.canvas.setDirty?.(true, true);
    }
  } catch (err) {
  }
}

function mergeGroups(groups) {
  try {
    const canvas = app.canvas;
    const graph = currentGraph(canvas);
    const all = Array.isArray(graph?._groups) ? graph._groups : [];
    const list = [];
    for (const group of Array.isArray(groups) ? groups : []) {
      if (group && all.includes(group) && !list.includes(group)) list.push(group);
    }
    if (list.length < 2) {
      toast("info", L("mergeNeedTwo"));
      return false;
    }
    if (list.some((group) => group.pinned)) {
      toast("warn", L("mergePinned"));
      return false;
    }
    const main = list[0];
    const rest = list.slice(1);
    const bounds = mergedBoundsOf(list);
    if (!bounds) return false;
    let title = String(main.title ?? "").trim();
    if (!isCustomGroupTitle(main)) {
      const custom = rest.find((group) => isCustomGroupTitle(group));
      title = custom ? String(custom.title ?? "").trim() : String(main.title ?? "");
    }
    const minW = num(main?.constructor?.minWidth, 140);
    const minH = num(main?.constructor?.minHeight, 80);
    const w = Math.max(minW > 0 ? minW : 140, bounds[2]);
    const h = Math.max(minH > 0 ? minH : 80, bounds[3]);
    const outerGroups = [];
    const containsBounds = (outer, inner) => {
      if (!outer || !inner) return false;
      return (
        outer[0] <= inner[0] + 0.001 &&
        outer[1] <= inner[1] + 0.001 &&
        outer[0] + outer[2] >= inner[0] + inner[2] - 0.001 &&
        outer[1] + outer[3] >= inner[1] + inner[3] - 0.001
      );
    };
    const mergedSet = new Set(list);
    for (const group of all) {
      if (!group || mergedSet.has(group)) continue;
      try {
        const gb = groupBounds(group);
        let hit = false;
        for (const item of list) {
          const ib = groupBounds(item);
          if (group.children?.has?.(item) || containsBounds(gb, ib)) {
            hit = true;
            break;
          }
        }
        if (hit) outerGroups.push(group);
      } catch (err) {
      }
    }
    const refreshGroups = () => {
      for (const group of [main, ...outerGroups]) {
        try {
          group.recomputeInsideNodes?.();
        } catch (err) {
        }
      }
    };
    graph?.beforeChange?.();
    canvas?.emitBeforeChange?.();
    try {
      if (typeof main.setBounds === "function") {
        main.setBounds(bounds[0], bounds[1], w, h);
      } else {
        main.pos = [bounds[0], bounds[1]];
        main.size = [w, h];
      }
      main.title = title;
      for (const group of rest) graph?.remove?.(group);
      refreshGroups();
      graph?.change?.();
      canvas?.setDirty?.(true, true);
      graph?.setDirtyCanvas?.(true, true);
    } finally {
      graph?.afterChange?.();
      canvas?.emitAfterChange?.();
    }
    refreshGroups();
    try {
      requestAnimationFrame(refreshGroups);
    } catch (err) {
    }
    selectCanvasGroups([main]);
    toast("success", L("mergeDone"), L("mergeDoneDetail", title, Math.round(w), Math.round(h)));
    return true;
  } catch (err) {
    toast("error", L("mergeFail"), String(err));
    return false;
  }
}

function applyGroupSize(group, size) {
  const pos = groupPos(group);
  if (!pos || !size) return false;
  const minW = num(group?.constructor?.minWidth, 140);
  const minH = num(group?.constructor?.minHeight, 80);
  const w = Math.max(minW > 0 ? minW : 140, num(size.w, 0));
  const h = Math.max(minH > 0 ? minH : 80, num(size.h, 0));
  try {
    if (typeof group.setBounds === "function") {
      group.setBounds(pos[0], pos[1], w, h);
      return true;
    }
    group.size = [w, h];
    return true;
  } catch (err) {
    return false;
  }
}

function pasteGroup(contextGroup, withNodes) {
  const clip = loadClipboard();
  if (!clip) {
    toast("info", L("noneCopied"));
    return;
  }
  if (!contextGroup) {
    toast("info", L("noGroup"));
    return;
  }
  const targetPos = groupPos(contextGroup);
  if (!targetPos) {
    toast("info", L("noGroup"));
    return;
  }
  if (withNodes) {
    try {
      contextGroup.recomputeInsideNodes?.();
    } catch (err) {
    }
  }
  const canvas = app.canvas;
  const graph = currentGraph(canvas);
  const targets = withNodes && Array.isArray(contextGroup.nodes) ? Array.from(contextGroup.nodes) : [];
  const srcNodes = Array.isArray(clip.nodes) ? clip.nodes : [];
  const pairs = withNodes ? matchNodes(srcNodes, targets) : [];
  const matched = new Set(pairs.map((p) => p.target));
  const targetSet = new Set(targets);
  const allGraphNodes = Array.isArray(graph?._nodes) ? graph._nodes.slice() : Array.isArray(app.graph?._nodes) ? app.graph._nodes.slice() : [];
  try {
    graph?.beforeChange?.();
  } catch (err) {
  }
  try {
    canvas?.emitBeforeChange?.();
  } catch (err) {
  }
  let ok = false;
  let moved = 0;
  let unresolved = 0;
  try {
    ok = applyGroupSize(contextGroup, clip);
    if (ok && withNodes) {
      for (const pair of pairs) {
        const node = pair.target;
        const x = targetPos[0] + pair.source.rx;
        const y = targetPos[1] + pair.source.ry;
        setNodePos(node, x, y);
        if (!pair.flex) {
          try {
            if (typeof node?.setSize === "function") {
              node.setSize([pair.source.w, pair.source.h]);
            } else if (node?.size) {
              node.size[0] = pair.source.w;
              node.size[1] = pair.source.h;
              node.onResize?.(node.size);
            }
          } catch (err) {
          }
        }
        try {
          node?.setDirtyCanvas?.(true, true);
        } catch (err) {
        }
      }
      const groupRect = groupBounds(contextGroup);
      const gap = 8;
      const active = allGraphNodes.filter((node) => rectOf(node));
      const relocated = new Set();
      const collide = (node, other) => {
        const b = rectOf(node);
        const o = rectOf(other);
        if (!b || !o) return false;
        return rectsHit(b, o, 0);
      };
      const hitsOther = (node, only) => {
        for (const other of active) {
          if (other === node) continue;
          if (only && !only(other)) continue;
          if (collide(node, other)) return true;
        }
        return false;
      };
      const placeAside = (node) => {
        let spot = null;
        if (groupRect) {
          spot = findFreeSpot(node, groupRect, num(contextGroup?.titleHeight, 30), active, gap);
          if (!spot) spot = findOutsideSpot(node, groupRect, active, gap);
          if (!spot) spot = findOutsideSpot(node, groupRect, active, 0);
        }
        if (!spot) {
          unresolved++;
          return;
        }
        setNodePos(node, spot[0], spot[1]);
        relocated.add(node);
        moved++;
        try {
          node?.setDirtyCanvas?.(true, true);
        } catch (err) {
        }
      };
      for (const pair of pairs) {
        if (pair.flex) continue;
        const node = pair.target;
        if (!hitsOther(node, (o) => !targetSet.has(o))) continue;
        placeAside(node);
      }
      for (const pair of pairs) {
        if (!pair.flex) continue;
        const node = pair.target;
        if (!hitsOther(node, (o) => matched.has(o) || !targetSet.has(o))) continue;
        placeAside(node);
      }
      for (const node of targets) {
        if (matched.has(node)) continue;
        if (!hitsOther(node, (o) => matched.has(o) || relocated.has(o))) continue;
        placeAside(node);
      }
    }
    try {
      contextGroup.recomputeInsideNodes?.();
    } catch (err) {
    }
    try {
      graph?.change?.();
    } catch (err) {
    }
    try {
      canvas?.setDirty?.(true, true);
    } catch (err) {
    }
    try {
      graph?.setDirtyCanvas?.(true, true);
    } catch (err) {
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
  if (!ok) {
    toast("error", L("failed"));
    return;
  }
  const w = Math.round(clip.w);
  const h = Math.round(clip.h);
  if (withNodes) {
    const flex = pairs.filter((p) => p.flex).length;
    toast("success", L("pastedNodes"), L("pastedNodesDetail", w, h, pairs.length, srcNodes.length, flex, moved, unresolved));
  } else {
    toast("success", L("pasted"), L("pastedDetail", w, h));
  }
}

function copyGroup(contextGroup) {
  if (!contextGroup) {
    toast("info", L("noGroup"));
    return null;
  }
  const snap = saveClipboard(snapshotGroup(contextGroup));
  if (!snap) {
    toast("warn", L("noGroup"));
    return null;
  }
  toast("success", L("copied"), L("copiedDetail", Math.round(snap.w), Math.round(snap.h), snap.nodes.length));
  return snap;
}

function canvasElement() {
  try {
    return app.canvasEl ?? app.canvas?.canvas ?? null;
  } catch (err) {
    return null;
  }
}

function pickGroupAt(event, el) {
  const cnv = app.canvas;
  const graph = currentGraph(cnv);
  if (!cnv || !graph) return null;
  try {
    const rect = el.getBoundingClientRect();
    const ds = cnv.ds ?? { scale: 1, offset: [0, 0] };
    const scale = ds.scale || 1;
    const ox = ds.offset?.[0] ?? 0;
    const oy = ds.offset?.[1] ?? 0;
    const gx = (event.clientX - rect.left) / scale - ox;
    const gy = (event.clientY - rect.top) / scale - oy;
    return groupAtPoint(graph, gx, gy);
  } catch (err) {
    return null;
  }
}

function ensureStyle() {
  if (document.getElementById("nt-gsize-style")) return;
  const style = document.createElement("style");
  style.id = "nt-gsize-style";
  style.textContent = `
#nt-gsize-bar {
  position: fixed; top: 64px; left: 50%; transform: translateX(-50%);
  z-index: 99998; display: flex; align-items: center; gap: 10px;
  padding: 9px 14px; border-radius: 9px; border: 1px solid #22c55e;
  background: var(--comfy-menu-bg, #1f1f23); color: var(--input-text, #eaeaea);
  font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  font-size: 12.5px; box-shadow: 0 8px 26px rgba(0,0,0,0.45), 0 0 0 3px rgba(34,197,94,0.14);
  pointer-events: none; user-select: none;
}
#nt-gsize-bar .nt-gsize-dot { width: 8px; height: 8px; border-radius: 50%; background: #22c55e; flex: none; }
#nt-gsize-bar .nt-gsize-body { display: flex; flex-direction: column; gap: 3px; }
#nt-gsize-bar .nt-gsize-msg { font-size: 13px; font-weight: 600; }
#nt-gsize-bar .nt-gsize-sub { font-size: 11px; opacity: 0.62; white-space: nowrap; }
#nt-gsize-bar .nt-gsize-actions { display: flex; align-items: center; gap: 6px; margin-left: 4px; pointer-events: auto; }
#nt-gsize-bar button { appearance: none; border: 0; border-radius: 6px; padding: 5px 10px; font: 600 12px/18px system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; cursor: pointer; }
#nt-gsize-bar button.nt-gsize-ok { background: #22c55e; color: #052e16; }
#nt-gsize-bar button.nt-gsize-ok:disabled { opacity: 0.4; cursor: default; }
#nt-gsize-bar button.nt-gsize-cancel { background: rgba(255,255,255,0.12); color: var(--input-text, #eaeaea); }
`;
  document.head.appendChild(style);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function showBar(size, withNodes) {
  document.getElementById("nt-gsize-bar")?.remove();
  ensureStyle();
  const bar = document.createElement("div");
  bar.id = "nt-gsize-bar";
  bar.innerHTML = `
    <span class="nt-gsize-dot"></span>
    <div class="nt-gsize-body">
      <div class="nt-gsize-msg">${escapeHtml(L(withNodes ? "pickTitleNodes" : "pickTitle"))}</div>
      <div class="nt-gsize-sub">${escapeHtml(L(withNodes ? "pickSubNodes" : "pickSub", Math.round(size.w), Math.round(size.h)))}</div>
    </div>
  `;
  document.body.appendChild(bar);
}

function refreshMergeBar(state) {
  const bar = document.getElementById("nt-gsize-bar");
  if (!bar || !bar.isConnected || bar.dataset.kind !== "merge") {
    showMergeBar(state);
    return;
  }
  const count = state.selected.length;
  const msg = bar.querySelector(".nt-gsize-msg");
  const ok = bar.querySelector(".nt-gsize-ok");
  if (msg) msg.textContent = L("mergePickMsg", count);
  if (ok) ok.disabled = count < 2;
}

function showMergeBar(state) {
  const existing = document.getElementById("nt-gsize-bar");
  if (existing && existing.isConnected && existing.dataset.kind === "merge") {
    refreshMergeBar(state);
    return;
  }
  existing?.remove();
  ensureStyle();
  const count = state.selected.length;
  const bar = document.createElement("div");
  bar.id = "nt-gsize-bar";
  bar.dataset.kind = "merge";
  bar.innerHTML = `
    <span class="nt-gsize-dot"></span>
    <div class="nt-gsize-body">
      <div class="nt-gsize-msg">${escapeHtml(L("mergePickMsg", count))}</div>
      <div class="nt-gsize-sub">${escapeHtml(L("mergePickSub"))}</div>
    </div>
    <div class="nt-gsize-actions">
      <button type="button" class="nt-gsize-ok"${count < 2 ? " disabled" : ""}>${escapeHtml(L("mergeConfirm"))}</button>
      <button type="button" class="nt-gsize-cancel">${escapeHtml(L("mergeCancel"))}</button>
    </div>
  `;
  document.body.appendChild(bar);
  const stop = (event) => event.stopPropagation();
  const ok = bar.querySelector(".nt-gsize-ok");
  const cancel = bar.querySelector(".nt-gsize-cancel");
  for (const btn of [ok, cancel]) {
    btn?.addEventListener("pointerdown", stop);
    btn?.addEventListener("mousedown", stop);
  }
  ok?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (state.selected.length < 2) {
      toast("info", L("mergeNeedTwo"));
      return;
    }
    const list = state.selected.slice();
    state.merged = true;
    mergeGroups(list);
    disarmMergePick();
  });
  cancel?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    disarmMergePick();
  });
}

function updateBar(size, done, withNodes) {
  const bar = document.getElementById("nt-gsize-bar");
  if (!bar) return;
  const msg = bar.querySelector(".nt-gsize-msg");
  if (msg) msg.textContent = `${L(withNodes ? "pickTitleNodes" : "pickTitle")} ${L("doneCount", done)}`;
}

function disarmPick() {
  if (!armed) return;
  const cur = armed;
  armed = null;
  try {
    cur.el?.removeEventListener("pointerdown", cur.handler, true);
    try {
      cur.el.style.cursor = cur.cursor;
    } catch (err) {
    }
  } catch (err) {
  }
  try {
    window.removeEventListener("keydown", cur.keyHandler, true);
  } catch (err) {
  }
  document.getElementById("nt-gsize-bar")?.remove();
  try {
    app.canvas?.setDirty?.(true, true);
  } catch (err) {
  }
}

function armPick(size, doneIds, withNodes) {
  disarmMergePick();
  disarmPick();
  const el = canvasElement();
  if (!el) return;
  const done = new Set(doneIds ?? []);
  let count = 0;
  const nodesMode = !!withNodes;
  const handler = (event) => {
    if (event.button !== 0) {
      disarmPick();
      return;
    }
    const group = pickGroupAt(event, el);
    if (!group) {
      disarmPick();
      return;
    }
    if (done.has(group.id)) {
      toast("info", L("alreadyDone"));
      return;
    }
    pasteGroup(group, nodesMode);
    done.add(group.id);
    count += 1;
    updateBar(size, count, nodesMode);
  };
  const keyHandler = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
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
  showBar(size, nodesMode);
}

function disarmMergePick() {
  if (!mergeArmed) return;
  const cur = mergeArmed;
  mergeArmed = null;
  try {
    for (const id of cur.timers || []) clearTimeout(id);
    for (const fn of cur.cleanups || []) {
      window.removeEventListener("pointerup", fn, false);
      window.removeEventListener("mouseup", fn, false);
      window.removeEventListener("click", fn, false);
    }
    cur.el?.removeEventListener("pointerdown", cur.handler, true);
    cur.el?.removeEventListener("mousedown", cur.swallow, true);
    cur.el?.removeEventListener("pointerup", cur.swallow, true);
    cur.el?.removeEventListener("mouseup", cur.swallow, true);
    cur.el?.removeEventListener("click", cur.swallow, true);
    cur.el.style.cursor = cur.cursor;
  } catch (err) {
  }
  try {
    window.removeEventListener("keydown", cur.keyHandler, true);
  } catch (err) {
  }
  document.getElementById("nt-gsize-bar")?.remove();
  if (!cur.merged) {
    try {
      app.canvas?.deselectAll?.();
    } catch (err) {
    }
  }
  try {
    app.canvas?.setDirty?.(true, true);
  } catch (err) {
  }
}

function startMergePick(anchorGroup) {
  disarmPick();
  disarmMergePick();
  const canvas = app.canvas;
  const el = canvasElement();
  if (!el) return;
  const graph = currentGraph(canvas);
  const groups = Array.isArray(graph?._groups) ? graph._groups.filter(Boolean) : [];
  if (groups.length < 2) {
    toast("info", L("mergeNoEnough"));
    return;
  }
  const initial = anchorGroup && groups.includes(anchorGroup) ? [anchorGroup] : [];
  const state = { el, selected: initial, handler: null, keyHandler: null, cursor: "", merged: false, swallow: null, timers: [], cleanups: [] };
  const reassert = () => {
    if (mergeArmed !== state) return;
    selectCanvasGroups(state.selected);
    refreshMergeBar(state);
  };
  const scheduleReassert = (delay) => {
    const id = setTimeout(() => {
      state.timers = state.timers.filter((x) => x !== id);
      reassert();
    }, delay);
    state.timers.push(id);
  };
  state.handler = (event) => {
    if (event.button !== 0) {
      disarmMergePick();
      return;
    }
    const group = pickGroupAt(event, el);
    if (!group) {
      disarmMergePick();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (!groups.includes(group)) return;
    if (group.pinned) {
      toast("warn", L("mergePinned"));
      return;
    }
    const at = state.selected.indexOf(group);
    if (at >= 0) state.selected.splice(at, 1);
    else state.selected.push(group);
    selectCanvasGroups(state.selected);
    refreshMergeBar(state);
    scheduleReassert(0);
    const settle = () => {
      window.removeEventListener("pointerup", settle, false);
      window.removeEventListener("mouseup", settle, false);
      window.removeEventListener("click", settle, false);
      state.cleanups = state.cleanups.filter((x) => x !== settle);
      reassert();
      scheduleReassert(0);
    };
    state.cleanups.push(settle);
    window.addEventListener("pointerup", settle, false);
    window.addEventListener("mouseup", settle, false);
    window.addEventListener("click", settle, false);
    try {
      requestAnimationFrame(reassert);
    } catch (err) {
    }
  };
  state.swallow = (event) => {
    if (!mergeArmed) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  };
  state.keyHandler = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      disarmMergePick();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      if (state.selected.length < 2) {
        toast("info", L("mergeNeedTwo"));
        return;
      }
      const list = state.selected.slice();
      state.merged = true;
      mergeGroups(list);
      disarmMergePick();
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
  mergeArmed = state;
  if (state.selected.length) selectCanvasGroups(state.selected);
  showMergeBar(state);
}

function startPick(contextGroup, withNodes) {
  if (!contextGroup) {
    toast("info", L("noGroup"));
    return;
  }
  const snap = saveClipboard(snapshotGroup(contextGroup));
  if (!snap) {
    toast("warn", L("noGroup"));
    return;
  }
  armPick(snap, [contextGroup.id], withNodes);
}

function buildMergeItem(contextGroup, canvas = app.canvas) {
  const graph = currentGraph(canvas);
  const groups = Array.isArray(graph?._groups) ? graph._groups.filter(Boolean) : [];
  return {
    content: `🧩 ${L("merge")}`,
    disabled: groups.length < 2,
    callback: () => {
      const cv = app.canvas;
      const quick = orderedMergeSelection(contextGroup, cv);
      if (quick.length >= 2) {
        mergeGroups(quick);
        return;
      }
      startMergePick(contextGroup);
    },
  };
}

function buildItems(contextGroup) {
  const clip = loadClipboard();
  return [
    {
      content: `📏 ${L("copy")}`,
      callback: () => copyGroup(contextGroup),
    },
    {
      content: `📏 ${L("copyPick")}`,
      callback: () => startPick(contextGroup, false),
    },
    {
      content: `📏 ${L("copyPickNodes")}`,
      callback: () => startPick(contextGroup, true),
    },
    {
      content: `📐 ${L("pasteOnly")}`,
      disabled: !clip,
      callback: () => pasteGroup(contextGroup, false),
    },
    {
      content: `📐 ${L("pasteNodes")}`,
      disabled: !clip,
      callback: () => pasteGroup(contextGroup, true),
    },
    buildMergeItem(contextGroup, app.canvas),
  ];
}

function menuText(item) {
  try {
    return String(item?.content ?? item?.title ?? item?.label ?? "").trim();
  } catch (err) {
    return "";
  }
}

function isOurItem(item) {
  return ITEM_RE.test(menuText(item));
}

function isAnchor(item) {
  return ANCHOR_RE.test(menuText(item));
}

function keepSearchAfterOwn(items) {
  try {
    const baseFind = Array.prototype.findIndex;
    Object.defineProperty(items, "findIndex", {
      configurable: true,
      enumerable: false,
      writable: true,
      value: function (predicate, thisArg) {
        const found = baseFind.call(this, predicate, thisArg);
        try {
          if (found >= 0) {
            const hit = this[found];
            let onGroupAdd = null;
            try {
              onGroupAdd = globalThis.LGraphCanvas?.onGroupAdd ?? app.canvas?.constructor?.onGroupAdd ?? null;
            } catch (err) {
              onGroupAdd = null;
            }
            if (onGroupAdd && hit && typeof hit === "object" && hit.callback === onGroupAdd) {
              let last = -1;
              for (let i = 0; i < this.length; i++) {
                if (isOurItem(this[i])) last = i;
              }
              if (last > found) return last;
            }
          }
        } catch (err) {
        }
        return found;
      },
    });
  } catch (err) {
  }
  return items;
}

function reorderMenuItems(items) {
  if (!Array.isArray(items)) return items;
  const ours = [];
  const rest = [];
  for (const item of items) {
    if (isOurItem(item)) ours.push(item);
    else rest.push(item);
  }
  if (!ours.length) return items;
  let anchor = -1;
  for (let i = 0; i < rest.length; i++) {
    if (isAnchor(rest[i])) {
      anchor = i;
      break;
    }
  }
  if (anchor < 0) return items;
  return keepSearchAfterOwn(rest.slice(0, anchor + 1).concat(ours, rest.slice(anchor + 1)));
}

function patchCanvasMenu() {
  let proto = null;
  try {
    proto = app.canvas?.constructor?.prototype ?? window.LGraphCanvas?.prototype ?? null;
  } catch (err) {
    proto = null;
  }
  if (!proto || typeof proto.getCanvasMenuOptions !== "function") return false;
  if (proto.getCanvasMenuOptions.__ntGroupSizeReorder) return true;
  const original = proto.getCanvasMenuOptions;
  const wrapped = function () {
    const items = original.apply(this, arguments) || [];
    try {
      return reorderMenuItems(items);
    } catch (err) {
      return items;
    }
  };
  wrapped.__ntGroupSizeReorder = true;
  proto.getCanvasMenuOptions = wrapped;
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
  if (!proto || typeof proto.getMenuOptions !== "function" || proto.getMenuOptions.__ntGroupMergeMenu) return false;
  const original = proto.getMenuOptions;
  const wrapped = function () {
    const items = original.apply(this, arguments) || [];
    try {
      items.push(null, buildMergeItem(this, app.canvas));
    } catch (err) {
    }
    return items;
  };
  wrapped.__ntGroupMergeMenu = true;
  proto.getMenuOptions = wrapped;
  return true;
}

function guardCanvasMenu() {
  try {
    setInterval(() => {
      try {
        patchCanvasMenu();
        patchGroupNativeMenu();
      } catch (err) {
      }
    }, 800);
  } catch (err) {
  }
}

app.registerExtension({
  name: EXT_NAME,

  async setup() {
    patchCanvasMenu();
    patchGroupNativeMenu();
    guardCanvasMenu();
  },

  getCanvasMenuItems(canvas) {
    const graph = currentGraph(canvas);
    const groups = Array.isArray(graph?._groups) ? graph._groups.filter(Boolean) : [];
    if (!groups.length) return [];
    const group = groupUnderMouse(canvas);
    if (group) return buildItems(group);
    if (groups.length < 2 || groupSelection(canvas).length < 2) return [];
    return [buildMergeItem(null, canvas)];
  },
});
