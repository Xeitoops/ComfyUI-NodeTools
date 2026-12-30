import { app } from "../../scripts/app.js";

const EXT_NAME = "NodeTools.NodeMenuPosition";
const SETTING_ID = "NodeTools.NodeMenuPosition";
const CUSTOM_ID = "NodeTools.NodeMenuPosition.Custom";
const PRESETS_ID = "NodeTools.NodeMenuPosition.Presets";
const PREVIEW_ID = "NodeTools.NodeMenuPosition.Preview";
const STYLE_ID = "nt-menu-position-style";

const POS_TOP = "top";
const POS_AFTER_INFO = "afterInfo";
const POS_BOTTOM = "bottom";
const POS_CUSTOM = "custom";
const DEFAULT_MODE = POS_AFTER_INFO;

const OUR_TEXT_RE = /^(交换节点位置|Swap node positions|插入到连线|从连线中分离|高亮所有(输入|输出)端连线|取消所有(输入|输出)端高亮|替换节点|复制节点宽高|粘贴节点宽高|悬浮节点|取消悬浮|临时移动节点|此项跟随|让其他项跟随此项|查看跟随关系|Insert into link|Detach from link|Highlight all (input|output) links|Remove highlight from all (input|output) links|Replace node|Copy node size|Paste node size|Float node|Unfloat|Temp move node|Follow parent|Make others follow this|View follow links)/;
const INFO_RE = /^(节点信息|Node Info)$/i;
const VALID_MODES = new Set([POS_TOP, POS_AFTER_INFO, POS_BOTTOM, POS_CUSTOM]);
const PREVIEW_HOSTS = new Set();
const SRC_SYM = Symbol("ntMenuSource");
const LABEL_SOURCE_RULES = [
  [/^(Output Share Node|Input Share Node)$/i, "Apt_Preset"],
  [/^LMCQ-/i, "LMCQ"],
  [/\(rgthree\)/i, "rgthree"],
];
let lastListScroll = 0;
let previewDraft = null;
let previewSel = new Set();
let moveStep = 1;
let previewMsg = "";
let previewPresetName = "";
let previewSelectedPreset = "";

function settingsApi() {
  try {
    return app?.ui?.settings ?? null;
  } catch (err) {
    return null;
  }
}

function menuLang() {
  let v = "";
  try {
    v = settingsApi()?.getSettingValue?.("Comfy.Locale") || "";
  } catch (err) {
    v = "";
  }
  if (!v) v = (document?.documentElement?.lang || navigator?.language || "").toString();
  return String(v).toLowerCase().startsWith("zh") ? "zh" : "en";
}

function P(zh, en) {
  return menuLang() === "zh" ? zh : en;
}

function isSep(it) {
  return it === null || it === undefined;
}

function labelOf(it) {
  if (typeof it === "string") return it.replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  if (!it || typeof it !== "object") return "";
  if (typeof it.t === "string") return it.t;
  const raw = String(it.content ?? it.title ?? it.label ?? "");
  return raw.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

function normKey(label) {
  return String(label)
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s*[（(]\s*已选\s*\d+\s*个\s*[）)]\s*$/, "")
    .replace(/\s*[（(]\s*\d+\s*[）)]\s*$/, "");
}

function sourceLabel(raw) {
  if (!raw) return "";
  const n = String(raw);
  if (n === "ComfyUI.NodeInserter" || n === "ComfyUI.NodeReplacer" || n === "NodeTools.SizeTools" || n.startsWith("NodeTools.")) return "NodeTools";
  if (n.startsWith("KJNodes.")) return "KJNodes";
  const parts = n.split(".");
  if (parts.length > 1 && (parts[0] === "ComfyUI" || parts[0] === "Comfy" || parts[0] === "comfyui")) return parts[1];
  return parts[0];
}

function sourceOfItem(it) {
  if (!it || typeof it !== "object") return "";
  try {
    if (typeof it[SRC_SYM] === "string" && it[SRC_SYM]) return it[SRC_SYM];
  } catch (err) {}
  const t = labelOf(it);
  for (const rule of LABEL_SOURCE_RULES) {
    if (rule[0].test(t)) return rule[1];
  }
  return "";
}

function isOurs(it) {
  if (isSep(it)) return false;
  const text = labelOf(it).replace(/^[^\p{L}\p{N}]+/u, "");
  return OUR_TEXT_RE.test(text);
}

function rankOf(it) {
  const text = labelOf(it).replace(/^[^\p{L}\p{N}]+/u, "");
  if (/^(交换节点位置|Swap node positions)/i.test(text)) return /多选|multiple/i.test(text) ? 6 : 5;
  if (/^(插入到连线|Insert into link)/i.test(text)) return 10;
  if (/^(从连线中分离|Detach from link)/i.test(text)) return 20;
  if (/^(替换节点|Replace node)/i.test(text)) return 30;
  if (/^(高亮所有(输入|输出)端连线|取消所有(输入|输出)端高亮|Highlight all (input|output) links|Remove highlight from all (input|output) links)/i.test(text)) return 40;
  if (/^(复制节点宽高|Copy node size)/i.test(text)) return /点击|\(click\)/i.test(text) ? 60 : 50;
  if (/^(粘贴节点宽高|Paste node size)/i.test(text)) return 70;
  if (/^(悬浮节点|取消悬浮|临时移动节点|Float node|Unfloat|Temp move node)/i.test(text)) return 80;
  if (/^(此项跟随|Follow parent)/i.test(text)) return 86;
  if (/^(让其他项跟随此项|Make others follow this)/i.test(text)) return 87;
  if (/^(查看跟随关系|View follow links)/i.test(text)) return 88;
  return 99;
}

function sortOurs(list) {
  return list
    .map((it, i) => ({ it, i, r: rankOf(it) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.it);
}

function cleanStrArr(a) {
  if (!Array.isArray(a)) return null;
  return a.map((x) => (typeof x === "string" ? x : null));
}

function cleanSrcArr(a, n) {
  const out = new Array(n).fill("");
  if (Array.isArray(a)) {
    for (let i = 0; i < Math.min(n, a.length); i++) {
      if (typeof a[i] === "string") out[i] = a[i];
    }
  }
  return out;
}

function modeValue() {
  let v = null;
  try {
    v = settingsApi()?.getSettingValue?.(SETTING_ID);
  } catch (err) {
    v = null;
  }
  return VALID_MODES.has(v) ? v : DEFAULT_MODE;
}

function customValue() {
  let raw = null;
  try {
    raw = settingsApi()?.getSettingValue?.(CUSTOM_ID);
  } catch (err) {
    raw = null;
  }
  const out = { seq: [], src: [], order: null, before: null, ours: [] };
  if (raw && typeof raw === "object") {
    const seq = cleanStrArr(raw.seq);
    if (seq) out.seq = seq;
    out.src = cleanSrcArr(raw.src, out.seq.length);
    const order = cleanStrArr(raw.order);
    if (order && order.length) out.order = order;
    if (Array.isArray(raw.before)) out.before = raw.before.filter((x) => typeof x === "string");
    if (Array.isArray(raw.ours)) out.ours = raw.ours.filter((x) => typeof x === "string");
  }
  return out;
}

function presetsValue() {
  let raw = null;
  try {
    raw = settingsApi()?.getSettingValue?.(PRESETS_ID);
  } catch (err) {
    raw = null;
  }
  const out = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const k of Object.keys(raw)) {
      const v = raw[k];
      if (!Array.isArray(v)) continue;
      out[k] = v.map((x) => (x === null ? null : typeof x === "string" ? x : null));
    }
  }
  return out;
}

let writeChain = Promise.resolve();

function writeSetting(key, value) {
  const s = settingsApi();
  if (!s) return writeChain;
  const run = async () => {
    try {
      if (typeof s.setSettingValueAsync === "function") await s.setSettingValueAsync(key, value);
      else s.setSettingValue?.(key, value);
      await new Promise((resolve) => setTimeout(resolve, 80));
    } catch (err) {}
  };
  writeChain = writeChain.then(run, run);
  return writeChain;
}

function saveCustom(obj) {
  return writeSetting(CUSTOM_ID, obj);
}

function infoPosition(labels) {
  for (let i = labels.length - 1; i >= 0; i--) {
    if (INFO_RE.test(labels[i])) return i + 1;
  }
  return 0;
}

function anchorPosition(labels, prefix) {
  if (!Array.isArray(prefix)) return null;
  if (!prefix.length) return { index: 0, anchor: null };
  for (let i = prefix.length - 1; i >= 0; i--) {
    const want = String(prefix[i]).trim();
    if (!want) continue;
    let best = -1;
    let bestScore = -1;
    for (let j = 0; j < labels.length; j++) {
      if (labels[j] !== want) continue;
      let score = 0;
      let k = 1;
      while (i - k >= 0 && j - k >= 0 && labels[j - k] === String(prefix[i - k]).trim()) {
        score++;
        k++;
      }
      if (score > bestScore || (score === bestScore && j > best)) {
        bestScore = score;
        best = j;
      }
    }
    if (best >= 0) return { index: best + 1, anchor: want };
  }
  return null;
}

function cleanRest(items) {
  const out = [];
  for (const it of items) {
    if (isSep(it)) {
      if (!out.length || isSep(out[out.length - 1])) continue;
      out.push(null);
    } else {
      out.push(it);
    }
  }
  while (out.length && isSep(out[out.length - 1])) out.pop();
  return out;
}

function targetPosition(labels, mode, custom) {
  if (mode === POS_TOP) return 0;
  if (mode === POS_BOTTOM) return labels.length;
  if (mode === POS_CUSTOM && custom) {
    const found = anchorPosition(labels, custom.before);
    if (found) return found.index;
  }
  return infoPosition(labels);
}

function applyModePlacement(all, mode, custom) {
  const ours = [];
  const restRaw = [];
  for (const it of all) {
    if (isOurs(it)) ours.push(it);
    else restRaw.push(it);
  }
  if (!ours.length) return all;
  const ordered = sortOurs(ours);
  const rest = cleanRest(restRaw);
  const labels = rest.filter((it) => !isSep(it)).map(labelOf);
  const p = Math.max(0, Math.min(labels.length, targetPosition(labels, mode, custom || {})));
  let cut = 0;
  if (p > 0) {
    let seen = 0;
    for (let i = 0; i < rest.length; i++) {
      if (isSep(rest[i])) continue;
      seen++;
      if (seen === p) {
        cut = i + 1;
        break;
      }
    }
  }
  const out = [];
  for (let i = 0; i < cut; i++) out.push(rest[i]);
  if (out.length && !isSep(out[out.length - 1])) out.push(null);
  for (const it of ordered) out.push(it);
  if (rest.length > cut && !isSep(rest[cut])) out.push(null);
  for (let i = cut; i < rest.length; i++) out.push(rest[i]);
  while (out.length && isSep(out[out.length - 1])) out.pop();
  return out;
}

function applyOrderTemplate(all, order) {
  const cur = [];
  for (const it of all) if (!isSep(it)) cur.push(it);
  if (!cur.length || !Array.isArray(order) || !order.length) return null;
  const buckets = new Map();
  for (let i = 0; i < cur.length; i++) {
    const k = normKey(labelOf(cur[i]));
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(i);
  }
  const matchedAt = new Array(order.length).fill(-1);
  for (let ti = 0; ti < order.length; ti++) {
    if (order[ti] === null) continue;
    const q = buckets.get(normKey(order[ti]));
    if (q && q.length) matchedAt[ti] = q.shift();
  }
  const used = new Set();
  for (const x of matchedAt) if (x >= 0) used.add(x);
  if (!used.size) return null;
  const after = new Map();
  const head = [];
  let prev = -1;
  for (let i = 0; i < cur.length; i++) {
    if (used.has(i)) {
      prev = i;
      continue;
    }
    if (prev >= 0) {
      if (!after.has(prev)) after.set(prev, []);
      after.get(prev).push(i);
    } else head.push(i);
  }
  const out = [];
  for (const h of head) out.push(cur[h]);
  for (let ti = 0; ti < order.length; ti++) {
    if (order[ti] === null) {
      out.push(null);
      continue;
    }
    const i = matchedAt[ti];
    if (i < 0) continue;
    out.push(cur[i]);
    if (after.has(i)) for (const j of after.get(i)) out.push(cur[j]);
  }
  return cleanRest(out);
}

function applySeqPlacement(all, mode, custom) {
  if (mode === POS_CUSTOM) {
    if (Array.isArray(custom.order) && custom.order.length) {
      const r = applyOrderTemplate(all, custom.order);
      if (r) return r;
    }
    return applyModePlacement(all, POS_CUSTOM, custom);
  }
  return applyModePlacement(all, mode, null);
}

function clampStep(v) {
  let n = parseInt(String(v), 10);
  if (!Number.isFinite(n) || n < 1) n = 1;
  if (n > 99) n = 99;
  return n;
}

function moveSelectionTo(display, sel, targetBefore) {
  const items = display.filter((d) => !isSep(d));
  const selItems = items.filter((d) => sel.has(d));
  if (!selItems.length) return display;
  const others = display.filter((d) => isSep(d) || !sel.has(d));
  const unselCount = items.length - selItems.length;
  const before = Math.max(0, Math.min(unselCount, targetBefore));
  let cut = 0;
  if (before > 0) {
    cut = others.length;
    let seen = 0;
    for (let i = 0; i < others.length; i++) {
      if (isSep(others[i])) continue;
      seen++;
      if (seen === before) {
        cut = i + 1;
        break;
      }
    }
  }
  return cleanRest([...others.slice(0, cut), ...selItems, ...others.slice(cut)]);
}

function shiftSelection(display, sel, dir, step) {
  const items = display.filter((d) => !isSep(d));
  const selItems = items.filter((d) => sel.has(d));
  if (!selItems.length) return display;
  const first = items.indexOf(selItems[0]);
  const last = items.indexOf(selItems[selItems.length - 1]);
  const unselCount = items.length - selItems.length;
  let targetBefore;
  if (dir < 0) {
    targetBefore = Math.max(0, first - step);
  } else {
    const afterCount = items.length - 1 - last;
    const targetAfter = Math.max(0, afterCount - step);
    targetBefore = unselCount - targetAfter;
  }
  return moveSelectionTo(display, sel, targetBefore);
}

function restoreSelectionToDefault(display, sel, defaultDisplay) {
  const items = display.filter((d) => !isSep(d));
  const selItems = items.filter((d) => sel.has(d));
  if (!selItems.length) return display;
  const bucketSel = new Map();
  const bucketUn = new Map();
  const add = (map, k, o) => {
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(o);
  };
  for (const d of items) {
    const k = normKey(d.t);
    if (sel.has(d)) add(bucketSel, k, d);
    else add(bucketUn, k, d);
  }
  const result = [];
  const take = (k) => {
    if (bucketSel.has(k) && bucketSel.get(k).length) return bucketSel.get(k).shift();
    if (bucketUn.has(k) && bucketUn.get(k).length) return bucketUn.get(k).shift();
    return null;
  };
  for (const d of defaultDisplay) {
    if (isSep(d)) continue;
    const pick = take(normKey(d.t));
    if (pick) result.push(pick);
  }
  for (const map of [bucketUn, bucketSel]) {
    for (const arr of map.values()) {
      for (const o of arr) result.push(o);
    }
  }
  const out = [];
  let ri = 0;
  for (const d of defaultDisplay) {
    if (isSep(d)) out.push(null);
    else if (ri < result.length) out.push(result[ri++]);
  }
  for (; ri < result.length; ri++) out.push(result[ri]);
  return cleanRest(out);
}

function descsFromSaved(custom) {
  const out = [];
  for (let i = 0; i < custom.seq.length; i++) {
    const t = custom.seq[i];
    out.push(t === null ? null : { t, s: custom.src[i] || "" });
  }
  if (!custom.order && custom.ours.length) {
    const labels = out.filter((d) => !isSep(d)).map((d) => d.t);
    const f = anchorPosition(labels, custom.before || []);
    const gap = f ? f.index : infoPosition(labels);
    let pos = out.length;
    if (gap <= 0) {
      pos = 0;
    } else {
      let seen = 0;
      for (let i = 0; i < out.length; i++) {
        if (isSep(out[i])) continue;
        seen++;
        if (seen === gap) {
          pos = i + 1;
          break;
        }
      }
    }
    out.splice(pos, 0, ...custom.ours.map((t) => ({ t, s: "NodeTools" })));
  }
  return cleanRest(out);
}

function rememberMenu(descs) {
  try {
    const cur = customValue();
    const nonsep = descs.filter((d) => !isSep(d)).length;
    if (!nonsep) return;
    const labels = descs.map((d) => (isSep(d) ? null : d.t));
    const srcs = descs.map((d) => (isSep(d) ? "" : d.s || ""));
    const curCount = cur.seq.filter((x) => x !== null).length;
    if (curCount > nonsep) return;
    if (curCount === nonsep) {
      if (localeDirty) {
        localeDirty = false;
        const oldLabels = cur.seq.filter((x) => x !== null);
        const newLabels = labels.filter((x) => x !== null);
        const used = new Set();
        let newOrder = null;
        if (Array.isArray(cur.order)) {
          newOrder = cur.order.map((x) => {
            if (x === null) return null;
            const k = normKey(x);
            for (let i = 0; i < oldLabels.length; i++) {
              if (used.has(i)) continue;
              if (normKey(oldLabels[i]) === k) {
                used.add(i);
                return newLabels[i] !== undefined ? newLabels[i] : x;
              }
            }
            return x;
          });
        }
        const next = { seq: labels, src: srcs, order: newOrder, before: cur.before, ours: cur.ours };
        saveCustom(next);
        refreshPreviews();
        return next;
      }
      const a = cur.src.filter(Boolean).length;
      const b = srcs.filter(Boolean).length;
      if (b <= a) return;
    }
    const next = { seq: labels, src: srcs, order: cur.order, before: cur.before, ours: cur.ours };
    saveCustom(next);
    refreshPreviews();
    return next;
  } catch (err) {}
  return null;
}

function tagSources() {
  let exts = null;
  try {
    exts = app.extensions;
  } catch (err) {
    exts = null;
  }
  if (!exts) return;
  for (const ext of exts) {
    try {
      if (!ext || ext.__ntSrcTagged) continue;
      const orig = ext.getNodeMenuItems;
      if (typeof orig !== "function" || orig.__ntSrcWrapped) continue;
      const wrapped = function () {
        const r = orig.apply(this, arguments);
        try {
          if (Array.isArray(r)) {
            for (const it of r) {
              if (it && typeof it === "object" && !it[SRC_SYM]) it[SRC_SYM] = ext.name || "";
            }
          }
        } catch (err) {}
        return r;
      };
      wrapped.__ntSrcWrapped = true;
      ext.getNodeMenuItems = wrapped;
      ext.__ntSrcTagged = true;
    } catch (err) {}
  }
}

let localeDirty = false;
let installedWrapper = null;
let ntMenuDepth = 0;

function patchMenu() {
  let proto = null;
  try {
    proto = app?.canvas?.constructor?.prototype ?? null;
  } catch (err) {
    proto = null;
  }
  if (!proto || typeof proto.getNodeMenuOptions !== "function") return false;
  const prev = proto.getNodeMenuOptions;
  if (prev === installedWrapper) return true;
  const out = function (node) {
    if (ntMenuDepth > 0) return prev.apply(this, arguments);
    ntMenuDepth++;
    try {
      const items = prev.apply(this, arguments);
      try {
        if (Array.isArray(items) && node) {
          const descs = items.map((it) => (isSep(it) ? null : { t: labelOf(it), s: sourceOfItem(it), o: it }));
          const fresh = rememberMenu(descs);
          const placed = applySeqPlacement(descs, modeValue(), fresh || customValue());
          if (Array.isArray(placed)) {
            const outItems = placed.map((d) => (d === null ? null : d.o !== undefined ? d.o : d.t));
            return outItems;
          }
        }
      } catch (err) {}
      return items;
    } finally {
      ntMenuDepth--;
    }
  };
  out.__ntMenuPosition = true;
  out.__ntSizeReorder = true;
  proto.getNodeMenuOptions = out;
  installedWrapper = out;
  return true;
}

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = [
    ".nt-mp-panel{width:100%;max-width:440px;font-size:13px;line-height:1.4}",
    ".nt-mp-hint{opacity:.8;margin-bottom:6px}",
    ".nt-mp-empty{opacity:.75;padding:8px;border:1px dashed var(--border-color,#555);border-radius:6px}",
    ".nt-mp-chips{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px;align-items:center}",
    ".nt-mp-chip{font-size:11px;line-height:18px;padding:0 8px;border-radius:999px;border:1px solid var(--border-color,#555);background:transparent;color:inherit;cursor:pointer;white-space:nowrap}",
    ".nt-mp-chip.nt-mp-on{background:rgba(59,130,246,.35);border-color:#3b82f6}",
    ".nt-mp-selinfo{opacity:.8;font-size:12px}",
    ".nt-mp-actions{display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin-bottom:6px}",
    ".nt-mp-mini{font-size:12px;padding:2px 8px;border-radius:6px;border:1px solid var(--border-color,#555);background:var(--comfy-input-bg,#2a2a2a);color:inherit;cursor:pointer;white-space:nowrap}",
    ".nt-mp-mini:disabled{opacity:.4;cursor:default}",
    ".nt-mp-stepwrap{font-size:12px;opacity:.85}",
    ".nt-mp-step{width:46px;padding:1px 4px;border-radius:4px;border:1px solid var(--border-color,#555);background:var(--comfy-input-bg,#2a2a2a);color:inherit;font-size:12px}",
    ".nt-mp-savebar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:8px}",
    ".nt-mp-dirty{font-size:12px;color:#f59e0b;font-weight:600}",
    ".nt-mp-msg{font-size:12px;opacity:.85}",
    ".nt-mp-row2{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin-top:6px;font-size:12px}",
    ".nt-mp-preset{min-width:100px;max-width:140px;padding:2px 4px;border-radius:4px;border:1px solid var(--border-color,#555);background:var(--comfy-input-bg,#2a2a2a);color:inherit;font-size:12px}",
    ".nt-mp-name{flex:1 1 100px;min-width:90px;max-width:150px;padding:2px 6px;border-radius:4px;border:1px solid var(--border-color,#555);background:var(--comfy-input-bg,#2a2a2a);color:inherit;font-size:12px}",
    ".nt-mp-list{position:relative;display:flex;flex-direction:column;gap:2px;max-height:300px;overflow-y:auto;padding:4px;border:1px solid var(--border-color,#444);border-radius:6px;background:var(--comfy-input-bg,#1e1e1e);user-select:none}",
    ".nt-mp-row{display:flex;align-items:center;gap:6px;padding:2px 6px;border-radius:4px;background:var(--comfy-input-bg,#2a2a2a);white-space:nowrap;overflow:hidden;flex:0 0 auto;cursor:grab;touch-action:none}",
    ".nt-mp-row.nt-mp-checked{background:rgba(59,130,246,.3);box-shadow:inset 0 0 0 1px #3b82f6}",
    ".nt-mp-row.nt-mp-dragging{cursor:grabbing;opacity:.55}",
    ".nt-mp-grip{opacity:.55;flex:0 0 auto;font-size:11px}",
    ".nt-mp-check{flex:0 0 auto;margin:0;cursor:pointer;accent-color:#3b82f6}",
    ".nt-mp-text{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    ".nt-mp-badge{flex:0 0 auto;font-size:11px;line-height:16px;padding:0 7px;border-radius:999px;border:1px solid var(--border-color,#555);background:rgba(59,130,246,.16);cursor:pointer;white-space:nowrap}",
    ".nt-mp-sep{height:1px;background:var(--border-color,#555);margin:3px 0;flex:0 0 auto}",
    ".nt-mp-drop{position:absolute;left:4px;right:4px;height:3px;margin-top:-2px;background:#3b82f6;border-radius:2px;pointer-events:none;z-index:2}",
    ".nt-mp-btn{margin-top:6px;padding:3px 10px;border-radius:6px;border:1px solid var(--border-color,#555);background:var(--comfy-input-bg,#2a2a2a);color:inherit;cursor:pointer;font-size:12px}",
  ].join("");
  document.head.appendChild(s);
}

function renderPreview(host) {
  ensureStyle();
  const mode = modeValue();
  const custom = customValue();
  const saved = descsFromSaved(custom);
  const savedDisplay = saved.length ? applySeqPlacement(saved, mode, custom) : [];
  const sig = JSON.stringify(custom.seq);
  if (!previewDraft || previewDraft.seqSig !== sig) {
    previewDraft = saved.length ? { display: savedDisplay, seqSig: sig, reset: false } : null;
    previewSel.clear();
  }
  const display = previewDraft ? previewDraft.display : [];
  const live = new Set(display.filter((d) => !isSep(d)));
  for (const d of [...previewSel]) if (!live.has(d)) previewSel.delete(d);
  const dirtyOrder = JSON.stringify(display.map((d) => (isSep(d) ? null : d.t)));
  const savedOrder = JSON.stringify(savedDisplay.map((d) => (isSep(d) ? null : d.t)));
  const savedIsDefault = mode === DEFAULT_MODE && !(custom.order && custom.order.length);
  const dirty = dirtyOrder !== savedOrder || (!!(previewDraft && previewDraft.reset) && !savedIsDefault);

  const panel = document.createElement("div");
  panel.className = "nt-mp-panel";

  const hint = document.createElement("div");
  hint.className = "nt-mp-hint";
  hint.textContent = saved.length
    ? P("拖动任意菜单项或在列表里调整顺序；勾选多项（或点来源徽章）可整组操作。改动先存草稿，点「保存」才生效。", "Drag any item to reorder, or tick several items (or click a source badge) to move the group. Changes stay in a draft until you click Save.")
    : P("右键任意节点一次再回到这里，就会显示该节点完整的右键菜单。", "Right-click any node once, then come back here to see its complete right-click menu.");
  panel.appendChild(hint);

  if (!saved.length) {
    const empty = document.createElement("div");
    empty.className = "nt-mp-empty";
    empty.textContent = P("还没有读到右键菜单。", "No right-click menu captured yet.");
    panel.appendChild(empty);
    host.replaceChildren(panel);
    return;
  }

  const srcItems = new Map();
  for (const d of display) {
    if (isSep(d)) continue;
    const sl = sourceLabel(d.s || "");
    if (!sl) continue;
    if (!srcItems.has(sl)) srcItems.set(sl, []);
    srcItems.get(sl).push(d);
  }

  const chips = document.createElement("div");
  chips.className = "nt-mp-chips";
  const selInfo = document.createElement("span");
  selInfo.className = "nt-mp-selinfo";
  const chipInfos = [];
  for (const entry of [...srcItems.entries()].sort((a, b) => b[1].length - a[1].length)) {
    const name = entry[0];
    const items = entry[1];
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "nt-mp-chip";
    chip.textContent = name + " × " + items.length;
    chip.title = P("选中来源为 " + name + " 的全部菜单项", "Select all items from " + name);
    chip.addEventListener("click", () => {
      const allOn = items.every((d) => previewSel.has(d));
      if (allOn) for (const d of items) previewSel.delete(d);
      else for (const d of items) previewSel.add(d);
      sync();
    });
    chips.appendChild(chip);
    chipInfos.push({ el: chip, items });
  }
  panel.appendChild(chips);

  const mkBtn = (text, title, handler) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "nt-mp-mini";
    b.textContent = text;
    if (title) b.title = title;
    b.addEventListener("click", handler);
    return b;
  };

  const actions = document.createElement("div");
  actions.className = "nt-mp-actions";
  const topBtn = mkBtn(P("置顶", "Top"), P("把勾选的菜单项整组移到最前", "Move the selected items to the top"), () => quickMove("top"));
  const bottomBtn = mkBtn(P("置底", "Bottom"), P("把勾选的菜单项整组移到最后", "Move the selected items to the bottom"), () => quickMove("bottom"));
  const upBtn = mkBtn(P("上移 ▲", "Up ▲"), P("把勾选的菜单项整组向上移动指定步数", "Move the selected items up by the step"), () => quickMove("up"));
  const downBtn = mkBtn(P("下移 ▼", "Down ▼"), P("把勾选的菜单项整组向下移动指定步数", "Move the selected items down by the step"), () => quickMove("down"));
  const stepWrap = document.createElement("label");
  stepWrap.className = "nt-mp-stepwrap";
  stepWrap.textContent = P("步数", "Step");
  const stepInput = document.createElement("input");
  stepInput.type = "number";
  stepInput.min = "1";
  stepInput.max = "99";
  stepInput.step = "1";
  stepInput.className = "nt-mp-step";
  stepInput.value = String(moveStep);
  stepInput.title = P("每次上移/下移的菜单项数量（不数分隔线）", "How many items one Up/Down click moves (separators not counted)");
  stepInput.addEventListener("change", () => {
    moveStep = clampStep(stepInput.value);
    stepInput.value = String(moveStep);
  });
  const clearBtn = mkBtn(P("清空选择", "Clear selection"), P("取消所有勾选", "Clear all ticks"), () => {
    previewSel.clear();
    sync();
  });
  actions.appendChild(topBtn);
  actions.appendChild(bottomBtn);
  actions.appendChild(upBtn);
  actions.appendChild(downBtn);
  actions.appendChild(stepWrap);
  actions.appendChild(stepInput);
  actions.appendChild(clearBtn);
  actions.appendChild(selInfo);
  panel.appendChild(actions);

  const list = document.createElement("div");
  list.className = "nt-mp-list";
  list.scrollTop = lastListScroll;
  list.addEventListener("scroll", () => {
    lastListScroll = list.scrollTop;
  });
  panel.appendChild(list);

  const displayEls = [];
  const rowInfos = [];
  let sync = null;

  for (let i = 0; i < display.length; i++) {
    const d = display[i];
    if (isSep(d)) {
      const sep = document.createElement("div");
      sep.className = "nt-mp-sep";
      list.appendChild(sep);
      displayEls.push(sep);
      continue;
    }
    const row = document.createElement("div");
    row.className = "nt-mp-row";
    const grip = document.createElement("span");
    grip.className = "nt-mp-grip";
    grip.textContent = "⠿";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.className = "nt-mp-check";
    const text = document.createElement("span");
    text.className = "nt-mp-text";
    text.textContent = d.t;
    text.title = d.t;
    row.appendChild(grip);
    row.appendChild(cb);
    row.appendChild(text);
    const sl = sourceLabel(d.s || "");
    if (sl) {
      const badge = document.createElement("span");
      badge.className = "nt-mp-badge";
      badge.textContent = sl + "\u200b";
      badge.title = P("来源：" + sl + "。点击选中同来源全部菜单项", "Source: " + sl + ". Click to select all items of this source");
      badge.addEventListener("pointerdown", (e) => e.stopPropagation());
      badge.addEventListener("click", (e) => {
        e.stopPropagation();
        const arr = srcItems.get(sl) || [];
        const allOn = arr.length > 0 && arr.every((x) => previewSel.has(x));
        if (allOn) for (const x of arr) previewSel.delete(x);
        else for (const x of arr) previewSel.add(x);
        sync();
      });
      row.appendChild(badge);
    }
    cb.addEventListener("change", () => {
      if (cb.checked) previewSel.add(d);
      else previewSel.delete(d);
      sync();
    });
    row.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      if (ev.target && ev.target.closest && ev.target.closest(".nt-mp-check, .nt-mp-badge")) return;
      ev.preventDefault();
      const sx = ev.clientX;
      const sy = ev.clientY;
      let lastY = sy;
      let started = false;
      let st = null;
      let af = 0;
      const marker = document.createElement("div");
      marker.className = "nt-mp-drop";
      marker.style.display = "none";
      list.appendChild(marker);

      const tick = () => {
        af = 0;
        if (!started || !st) return;
        const rc = list.getBoundingClientRect();
        let dy = 0;
        if (lastY < rc.top + 28) dy = -12;
        else if (lastY > rc.bottom - 28) dy = 12;
        if (dy) {
          const beforeTop = list.scrollTop;
          list.scrollTop = Math.max(0, Math.min(list.scrollHeight - list.clientHeight, list.scrollTop + dy));
          if (list.scrollTop !== beforeTop) updateDrop(st, lastY, marker);
        }
        af = requestAnimationFrame(tick);
      };

      const onMove = (e) => {
        lastY = e.clientY;
        if (!started) {
          if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) < 4) return;
          started = true;
          st = beginDrag(d);
          if (!st) return;
          if (!af) af = requestAnimationFrame(tick);
        }
        if (st) updateDrop(st, e.clientY, marker);
      };
      const onUp = (e) => {
        if (af) cancelAnimationFrame(af);
        af = 0;
        window.removeEventListener("pointermove", onMove, true);
        window.removeEventListener("pointerup", onUp, true);
        window.removeEventListener("pointercancel", onUp, true);
        try {
          marker.remove();
        } catch (err) {}
        if (st) for (const j of st.dragIdx) displayEls[j].classList.remove("nt-mp-dragging");
        if (e && e.type === "pointercancel") return;
        if (!started) {
          if (previewSel.has(d)) previewSel.delete(d);
          else previewSel.add(d);
          sync();
          return;
        }
        if (st) commitDrop(st);
      };
      window.addEventListener("pointermove", onMove, true);
      window.addEventListener("pointerup", onUp, true);
      window.addEventListener("pointercancel", onUp, true);
    });
    list.appendChild(row);
    displayEls.push(row);
    rowInfos.push({ d, row, cb });
  }

  sync = () => {
    for (const r of rowInfos) {
      const on = previewSel.has(r.d);
      r.row.classList.toggle("nt-mp-checked", on);
      r.cb.checked = on;
    }
    for (const c of chipInfos) {
      c.el.classList.toggle("nt-mp-on", c.items.length > 0 && c.items.every((x) => previewSel.has(x)));
    }
    selInfo.textContent = previewSel.size ? P("已选 " + previewSel.size + " 项", previewSel.size + " selected") : "";
    updateActions();
  };

  const beginDrag = (clickD) => {
    const dragSet = previewSel.has(clickD) ? new Set(previewSel) : new Set([clickD]);
    const dragIdx = [];
    const others = [];
    for (let i = 0; i < display.length; i++) {
      const x = display[i];
      if (isSep(x) || !dragSet.has(x)) {
        others.push(i);
        continue;
      }
      dragIdx.push(i);
    }
    for (const j of dragIdx) displayEls[j].classList.add("nt-mp-dragging");
    return { dragIdx, dragDescs: dragIdx.map((j) => display[j]), others, k: others.length };
  };

  const updateDrop = (st, y, marker) => {
    let k = st.others.length;
    for (let j = 0; j < st.others.length; j++) {
      const el = displayEls[st.others[j]];
      const rc = el.getBoundingClientRect();
      if (y < rc.top + rc.height / 2) {
        k = j;
        break;
      }
    }
    st.k = k;
    marker.style.display = "block";
    if (k < st.others.length) marker.style.top = Math.max(0, displayEls[st.others[k]].offsetTop - 1) + "px";
    else marker.style.top = Math.max(0, list.scrollHeight - 4) + "px";
  };

  const commitDrop = (st) => {
    const before = st.others.slice(0, st.k).map((j) => display[j]);
    const after = st.others.slice(st.k).map((j) => display[j]);
    const cleaned = cleanRest([...before, ...st.dragDescs, ...after]);
    previewDraft.display = cleaned;
    previewDraft.reset = false;
    previewMsg = "";
    refreshPreviews();
  };

  const quickMove = (kind) => {
    if (!previewDraft || !previewSel.size) return;
    let next = display;
    if (kind === "top") {
      next = moveSelectionTo(display, previewSel, 0);
    } else if (kind === "bottom") {
      const total = display.filter((d) => !isSep(d)).length;
      next = moveSelectionTo(display, previewSel, total - previewSel.size);
    } else {
      const n = clampStep(stepInput.value);
      moveStep = n;
      stepInput.value = String(n);
      next = shiftSelection(display, previewSel, kind === "up" ? -1 : 1, n);
    }
    previewDraft.display = next;
    previewDraft.reset = false;
    previewMsg = "";
    refreshPreviews();
  };

  const saveBar = document.createElement("div");
  saveBar.className = "nt-mp-savebar";
  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.className = "nt-mp-btn";
  saveBtn.style.marginTop = "0";
  saveBtn.textContent = P("保存", "Save");
  saveBtn.addEventListener("click", () => {
    if (!previewDraft) return;
    const c = customValue();
    const labels = previewDraft.display.map((d) => (isSep(d) ? null : d.t));
    if (previewDraft.reset) {
      saveCustom({ seq: c.seq, src: c.src, order: null, before: null, ours: c.ours });
      writeSetting(SETTING_ID, DEFAULT_MODE);
    } else {
      saveCustom({ seq: c.seq, src: c.src, order: labels, before: null, ours: c.ours });
      if (modeValue() !== POS_CUSTOM) writeSetting(SETTING_ID, POS_CUSTOM);
    }
    writeChain.then(() => {
      previewDraft = null;
      previewSel.clear();
      previewMsg = P("已保存", "Saved");
      refreshPreviews();
    });
  });
  const dirtyTag = document.createElement("span");
  dirtyTag.className = "nt-mp-dirty";
  dirtyTag.textContent = dirty ? P("未保存", "Unsaved") : "";
  const msgSpan = document.createElement("span");
  msgSpan.className = "nt-mp-msg";
  msgSpan.textContent = previewMsg;
  saveBar.appendChild(saveBtn);
  saveBar.appendChild(dirtyTag);
  saveBar.appendChild(msgSpan);
  panel.appendChild(saveBar);

  const presets = presetsValue();
  const presetNames = Object.keys(presets);
  if (previewSelectedPreset && !presetNames.includes(previewSelectedPreset)) previewSelectedPreset = "";

  const presetBar = document.createElement("div");
  presetBar.className = "nt-mp-row2";
  const presetLabel = document.createElement("span");
  presetLabel.textContent = P("预设：", "Preset:");
  const presetSelect = document.createElement("select");
  presetSelect.className = "nt-mp-preset";
  const emptyOpt = document.createElement("option");
  emptyOpt.value = "";
  emptyOpt.textContent = P("（选择预设）", "(choose)");
  presetSelect.appendChild(emptyOpt);
  for (const nm of presetNames) {
    const o = document.createElement("option");
    o.value = nm;
    o.textContent = nm;
    presetSelect.appendChild(o);
  }
  presetSelect.value = previewSelectedPreset || "";
  const loadPresetBtn = mkBtn(P("读取预设", "Load preset"), P("把预设顺序载入草稿（仍需点保存才生效）", "Load the preset order into the draft (still needs Save)"), () => {
    const nm = presetSelect.value;
    if (!nm) {
      previewMsg = P("请先选择预设", "Choose a preset first");
      refreshPreviews();
      return;
    }
    const map = presetsValue();
    const ord = map[nm];
    if (!ord) {
      previewMsg = P("找不到这个预设", "Preset not found");
      refreshPreviews();
      return;
    }
    const nd = applyOrderTemplate(saved, ord);
    if (!nd) {
      previewMsg = P("预设与当前菜单没有可匹配的项", "The preset has no matching items in this menu");
      refreshPreviews();
      return;
    }
    previewDraft = { display: nd, seqSig: sig, reset: false };
    previewSel.clear();
    previewSelectedPreset = nm;
    previewPresetName = nm;
    previewMsg = P("已读取预设，点「保存」后生效", "Preset loaded; click Save to apply");
    refreshPreviews();
  });
  const deletePresetBtn = mkBtn(P("删除预设", "Delete preset"), P("删除选中的预设", "Delete the selected preset"), () => {
    const nm = presetSelect.value;
    if (!nm) {
      previewMsg = P("请先选择预设", "Choose a preset first");
      refreshPreviews();
      return;
    }
    const map = presetsValue();
    if (!Object.prototype.hasOwnProperty.call(map, nm)) {
      previewMsg = P("找不到这个预设", "Preset not found");
      refreshPreviews();
      return;
    }
    delete map[nm];
    writeSetting(PRESETS_ID, map).then(() => {
      previewSelectedPreset = "";
      if (previewPresetName === nm) previewPresetName = "";
      previewMsg = P("已删除预设：" + nm, "Preset deleted: " + nm);
      refreshPreviews();
    });
  });
  presetBar.appendChild(presetLabel);
  presetBar.appendChild(presetSelect);
  presetBar.appendChild(loadPresetBtn);
  presetBar.appendChild(deletePresetBtn);
  panel.appendChild(presetBar);

  const presetSaveBar = document.createElement("div");
  presetSaveBar.className = "nt-mp-row2";
  const nameLabel = document.createElement("span");
  nameLabel.textContent = P("名称：", "Name:");
  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.className = "nt-mp-name";
  nameInput.placeholder = P("输入预设名称", "Preset name");
  nameInput.value = previewPresetName;
  nameInput.maxLength = 60;
  const savePresetBtn = mkBtn(P("保存为预设", "Save as preset"), P("把当前草稿顺序保存成一个预设", "Save the current draft order as a preset"), () => {
    const nm = nameInput.value.trim();
    if (!nm) {
      previewMsg = P("请先输入预设名称", "Enter a preset name first");
      refreshPreviews();
      return;
    }
    previewPresetName = nm;
    const map = presetsValue();
    map[nm] = previewDraft.display.map((d) => (isSep(d) ? null : d.t));
    writeSetting(PRESETS_ID, map).then(() => {
      previewSelectedPreset = nm;
      previewMsg = P("已保存为预设：" + nm, "Saved as preset: " + nm);
      refreshPreviews();
    });
  });
  presetSaveBar.appendChild(nameLabel);
  presetSaveBar.appendChild(nameInput);
  presetSaveBar.appendChild(savePresetBtn);
  panel.appendChild(presetSaveBar);

  const restoreBar = document.createElement("div");
  restoreBar.className = "nt-mp-actions";
  restoreBar.style.marginTop = "8px";
  const restoreSelBtn = mkBtn(P("恢复默认", "Restore default"), P("把勾选的菜单项放回默认位置（未勾选时不可用）", "Move the selected items back to their default positions"), () => {
    if (!previewSel.size || !previewDraft) return;
    const defDisplay = applySeqPlacement(saved, DEFAULT_MODE, { order: null, before: null });
    const next = restoreSelectionToDefault(display, previewSel, defDisplay);
    previewDraft.display = next;
    previewDraft.reset = false;
    previewMsg = "";
    refreshPreviews();
  });
  const resetAllBtn = mkBtn(P("全部重置", "Reset all"), P("把当前菜单顺序全部恢复默认（不影响已保存的预设）", "Reset the whole menu order to default (presets are kept)"), () => {
    const defDisplay = applySeqPlacement(saved, DEFAULT_MODE, { order: null, before: null });
    previewDraft = { display: defDisplay, seqSig: sig, reset: true };
    previewSel.clear();
    previewMsg = P("已重置（未保存）", "Reset (unsaved)");
    refreshPreviews();
  });
  restoreBar.appendChild(restoreSelBtn);
  restoreBar.appendChild(resetAllBtn);
  panel.appendChild(restoreBar);

  const updateActions = () => {
    const none = previewSel.size === 0;
    topBtn.disabled = none;
    bottomBtn.disabled = none;
    upBtn.disabled = none;
    downBtn.disabled = none;
    clearBtn.disabled = none;
    restoreSelBtn.disabled = none;
    saveBtn.disabled = !dirty;
  };

  host.replaceChildren(panel);
  sync();
}

function refreshPreviews() {
  for (const host of [...PREVIEW_HOSTS]) {
    try {
      if (!host.isConnected) {
        PREVIEW_HOSTS.delete(host);
        continue;
      }
      renderPreview(host);
    } catch (err) {}
  }
}

function makePreviewHost() {
  const host = document.createElement("div");
  host.className = "nt-mp-host";
  PREVIEW_HOSTS.add(host);
  renderPreview(host);
  return host;
}

function bringPreviewIntoView() {
  const host = [...PREVIEW_HOSTS].find((h) => h.isConnected);
  if (!host) return;
  try {
    host.scrollIntoView({ block: "nearest" });
  } catch (err) {}
}

function addSettings() {
  try {
    const s = settingsApi();
    if (!s?.addSetting) return false;
    const lookup = s.settingsLookup || s.settingsById || {};
    const has = (id) => !!(lookup && lookup[id]);
    if (has(SETTING_ID) && has(CUSTOM_ID) && has(PRESETS_ID) && has(PREVIEW_ID)) return true;
    if (!has(SETTING_ID)) {
      s.addSetting({
        id: SETTING_ID,
        category: ["NodeTools", "节点菜单", "右键菜单位置"],
        name: "节点右键菜单位置",
        type: "combo",
        options: [
          { text: "置顶", value: POS_TOP },
          { text: "节点信息下方", value: POS_AFTER_INFO },
          { text: "置底", value: POS_BOTTOM },
          { text: "自定义", value: POS_CUSTOM },
        ],
        defaultValue: DEFAULT_MODE,
        tooltip: "设置节点右键菜单里 NodeTools 这一组的位置；选「自定义」后可在下方预览整个菜单：所有菜单项都能拖动，支持多选、置顶/置底、按步数上/下移、恢复默认与全部重置；改动先存草稿，点「保存」才生效，还可保存/读取预设。",
        onChange: (value) => {
          previewDraft = null;
          previewSel.clear();
          refreshPreviews();
          if (value === POS_CUSTOM) {
            requestAnimationFrame(() => requestAnimationFrame(bringPreviewIntoView));
          }
        },
      });
    }
    if (!has(CUSTOM_ID)) {
      s.addSetting({
        id: CUSTOM_ID,
        category: ["NodeTools", "节点菜单", "右键菜单位置"],
        name: "NodeTools 菜单顺序（内部数据）",
        type: "hidden",
        defaultValue: { seq: [], src: [], order: null, before: null, ours: [] },
      });
    }
    if (!has(PRESETS_ID)) {
      s.addSetting({
        id: PRESETS_ID,
        category: ["NodeTools", "节点菜单", "右键菜单位置"],
        name: "NodeTools 菜单预设（内部数据）",
        type: "hidden",
        defaultValue: {},
      });
    }
    if (!has(PREVIEW_ID)) {
      s.addSetting({
        id: PREVIEW_ID,
        category: ["NodeTools", "节点菜单", "右键菜单位置"],
        name: "右键菜单预览",
        type: () => makePreviewHost(),
        defaultValue: 1,
        tooltip: "最近一次读到的节点右键菜单。所有菜单项都能拖动；可多选整组移动、置顶/置底、按步数上/下移；改动点「保存」才生效，支持保存为预设、读取预设、恢复默认与全部重置。",
      });
    }
    return true;
  } catch (err) {
    return false;
  }
}

function watchLocale() {
  try {
    const s = settingsApi();
    if (!s || s.__ntMenuPositionLocaleWatched) return;
    if (typeof s.addEventListener !== "function") return;
    s.addEventListener("Comfy.Locale.change", () => {
      localeDirty = true;
      refreshPreviews();
    });
    s.__ntMenuPositionLocaleWatched = true;
  } catch (err) {}
}

app.registerExtension({
  name: EXT_NAME,
  async setup() {
    let settingsDone = false;
    const tryInstall = () => {
      patchMenu();
      tagSources();
      if (!settingsDone) settingsDone = addSettings();
      watchLocale();
    };
    tryInstall();
    const timer = setInterval(() => {
      try {
        tryInstall();
      } catch (err) {}
    }, 400);
  },
});
