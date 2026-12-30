

import { app } from "../../scripts/app.js";

const EXT_NAME = "ComfyUI.NodeInserter";
const VERSION = "1.3.1";
const LOG = "[NodeInserter]";



function LG() {
  return (
    window.LiteGraph ||
    window.comfyAPI?.litegraph?.LiteGraph ||
    window.comfyAPI?.LiteGraph ||
    null
  );
}


function typeTokens(t) {
  if (t === null || t === undefined) return ["*"];
  if (Array.isArray(t)) {
    const out = [];
    for (const x of t) out.push(...typeTokens(x));
    return out.length ? out : ["*"];
  }
  const s = String(t).trim();
  if (!s) return ["*"];
  return s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}


function compatible(destType, srcType) {
  const d = typeTokens(destType);
  const s = typeTokens(srcType);
  if (d.includes("*") || s.includes("*")) return true;
  return s.some((x) => d.includes(x));
}


function getLink(graph, id) {
  if (!graph || id === null || id === undefined) return null;
  const links = graph.links ?? graph._links;
  if (!links) return null;
  if (typeof links.get === "function") return links.get(id) ?? null;
  return links[id] ?? null;
}

function eachLink(graph, fn) {
  const links = graph?.links ?? graph?._links;
  if (!links) return;
  if (typeof links.forEach === "function" && typeof links.get === "function") {
    links.forEach((l, k) => fn(l, k));
    return;
  }
  for (const k of Object.keys(links)) fn(links[k], k);
}

function toast(severity, summary, detail, life = 6000) {
  if (dryRunDepth > 0) return;
  try {
    const t = app.extensionManager?.toast;
    if (t?.add) {
      t.add({ severity, summary: tr(summary), detail: tr(detail), life });
      return;
    }
  } catch (err) {
      }
  if (severity === "error") console.error(LOG, summary, detail ?? "");
}



let changeDepth = 0;
let piniaCache = null;
let warnedCount = false;

function piniaOf() {
  if (piniaCache) return piniaCache;
  try {

    const el =
      document.getElementById("vue-app") ||
      document.querySelector("#vue-app") ||
      document.body?.firstElementChild;
    const vueApp = el?.__vue_app__;
    const p = vueApp?.config?.globalProperties?.$pinia;
    if (p?._s?.get) piniaCache = p;
  } catch (err) {
      }
  return piniaCache;
}


function changeTracker() {
  try {
    const direct =
      app.extensionManager?.workflow?.activeWorkflow ??
      app.workflowManager?.activeWorkflow ??
      null;
    if (direct?.changeTracker) return direct.changeTracker;

    const store = piniaOf()?._s?.get?.("workflow");
    return store?.activeWorkflow?.changeTracker ?? null;
  } catch (err) {
    return null;
  }
}

function beginChange() {
  if (dryRunDepth > 0) return;
  changeDepth++;
  if (changeDepth > 1) return;


  try {
    app.graph?.beforeChange?.();
  } catch (err) {
      }

  try {
    app.canvas?.emitBeforeChange?.();
  } catch (err) {
      }

  try {
    changeTracker()?.beforeChange?.();
  } catch (err) {
      }
}

function endChange() {
  if (dryRunDepth > 0) return;
  if (changeDepth === 0) return;
  changeDepth--;
  if (changeDepth > 0) return;

  try {
    app.graph?.afterChange?.();
  } catch (err) {
      }
  try {
    app.canvas?.emitAfterChange?.();
  } catch (err) {
      }

  const t = changeTracker();
  if (t) {

    try {
      t.afterChange?.();
    } catch (err) {
          }


    if (t.changeCount !== 0) {
      if (!warnedCount) {
        warnedCount = true;
        console.warn(LOG, "撤销事务计数没归零，已修正", t.changeCount);
      }
      t.changeCount = 0;
    }
    try {
      t.captureCanvasState?.();
    } catch (err) {
          }
  } else {

    try {
      window.dispatchEvent(new MouseEvent("mouseup"));
    } catch (err) {
          }
  }
}


function commitUndo() {
  if (dryRunDepth > 0) return false;
  const t = changeTracker();
  if (t?.captureCanvasState) {

    if (t.changeCount > 0) t.changeCount = 0;
    try {
      t.captureCanvasState();
      return true;
    } catch (err) {
          }
  }
  try {
    window.dispatchEvent(new MouseEvent("mouseup"));
  } catch (err) {
      }
  return false;
}

function nodeName(n) {
  return n?.title || n?.type || "节点";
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
  if (sel) for (const n of Object.values(sel)) add(n);

  if (!out.length && Array.isArray(app.graph?._nodes)) {
    for (const n of app.graph._nodes) if (n?.selected) add(n);
  }
  return out;
}




function canvasElement() {
  try {
    return app.canvas?.canvas ?? app.canvasEl ?? null;
  } catch (err) {
    return null;
  }
}


function eventToGraph(e) {
  const cnv = app.canvas;
  const el = canvasElement();
  if (!cnv || !el) return null;
  const rect = el.getBoundingClientRect();
  const ds = cnv.ds ?? { scale: 1, offset: [0, 0] };
  const scale = ds.scale || 1;
  return {
    x: (e.clientX - rect.left) / scale - (ds.offset?.[0] ?? 0),
    y: (e.clientY - rect.top) / scale - (ds.offset?.[1] ?? 0),
    scale,
    el,
  };
}


function slotPos(node, index, isInput) {
  try {

    if (typeof node.getSlotPosition === "function") {
      const p = node.getSlotPosition(index, isInput);
      if (p && isFinite(p[0]) && isFinite(p[1])) return [p[0], p[1]];
    }
  } catch (err) {
      }
  try {
    const p = isInput ? node.getInputPos?.(index) : node.getOutputPos?.(index);
    if (p && isFinite(p[0]) && isFinite(p[1])) return [p[0], p[1]];
  } catch (err) {
      }

  const w = node.size?.[0] ?? 200;
  const h = node.size?.[1] ?? 100;
  return isInput ? [node.pos[0], node.pos[1] + h * 0.5] : [node.pos[0] + w, node.pos[1] + h * 0.5];
}

function measureNumberedSlotGap(node, isInput) {
  const slots = (isInput ? node?.inputs : node?.outputs) ?? [];
  const numbered = [];
  slots.forEach((s, idx) => {
    const m = /^(.*?)(\d+)$/.exec(String(s?.name ?? ""));
    if (m) numbered.push({ idx, num: Number(m[2]) });
  });
  for (let i = numbered.length - 1; i > 0; i--) {
    const b = numbered[i];
    const a = numbered[i - 1];
    if (b.num !== a.num + 1) continue;
    const pa = slotPos(node, a.idx, isInput);
    const pb = slotPos(node, b.idx, isInput);
    if (!pa || !pb) continue;
    const gap = pb[1] - pa[1];
    if (gap > 0) return gap;
  }
  return null;
}

function estimateSlotPos(node, index, isInput, refNode) {
  const slots = (isInput ? node?.inputs : node?.outputs) ?? [];
  if (index < slots.length) return slotPos(node, index, isInput);
  if (!slots.length) return slotPos(node, index, isInput);
  const gap = measureNumberedSlotGap(node, isInput) ?? (refNode ? measureNumberedSlotGap(refNode, isInput) : null);
  if (gap == null) return slotPos(node, index, isInput);
  const numberedIdx = [];
  slots.forEach((s, idx) => {
    if (/^(.*?)(\d+)$/.test(String(s?.name ?? ""))) numberedIdx.push(idx);
  });
  const anchorIdx = numberedIdx.length ? numberedIdx[numberedIdx.length - 1] : slots.length - 1;
  const anchorPos = slotPos(node, anchorIdx, isInput);
  const growthStep = index - slots.length + 1; 
  return [anchorPos[0], anchorPos[1] + gap * growthStep];
}

function rerouteChain(graph, link) {
  const out = [];
  const store = graph?.reroutes;
  if (!store) return out;

  let pid = link?.parentId;
  let guard = 0;
  while (pid !== null && pid !== undefined && guard++ < 200) {
    const r = typeof store.get === "function" ? store.get(pid) : store[pid];
    if (!r) break;
    out.unshift([r.pos[0], r.pos[1]]);
    pid = r.parentId;
  }
  return out;
}

function bezier(p0, c1, c2, p1, u) {
  const v = 1 - u;
  const a = v * v * v;
  const b = 3 * v * v * u;
  const c = 3 * v * u * u;
  const d = u * u * u;
  return [
    a * p0[0] + b * c1[0] + c * c2[0] + d * p1[0],
    a * p0[1] + b * c1[1] + c * c2[1] + d * p1[1],
  ];
}


function buildPolyline(graph, link, kind) {
  const a = graph.getNodeById(link.origin_id);
  const b = graph.getNodeById(link.target_id);
  if (!a || !b) return null;

  const start = link.origin_slot === -1
    ? [a.pos[0] + 10, a.pos[1] + 10]
    : slotPos(a, link.origin_slot, false);
  const end = link.target_slot === -1
    ? [b.pos[0] + 10, b.pos[1] + 10]
    : slotPos(b, link.target_slot, true);

  const sDir = slotDirOf(a.outputs?.[link.origin_slot]) ?? (kind === "splineClassic" ? "right" : null);
  const eDir = slotDirOf(b.inputs?.[link.target_slot]) ?? (kind === "splineClassic" ? "left" : null);

  const mids = rerouteChain(graph, link);
  const stops = [start, ...mids, end];
  const pts = [];

  for (let i = 0; i < stops.length - 1; i++) {
    const s = stops[i];
    const t = stops[i + 1];
    const dist = Math.hypot(t[0] - s[0], t[1] - s[1]);
    const off = Math.max(30, dist * 0.25);

    if (kind === "chord") {
      pts.push(s, t);
      continue;
    }

    if (kind === "linear") {
      const o1 = sDir ? dirVec(sDir, 15) : [0, 0];
      const o2 = eDir ? dirVec(eDir, 15) : [0, 0];
      pts.push(s, [s[0] + o1[0], s[1] + o1[1]], [t[0] + o2[0], t[1] + o2[1]], t);
      continue;
    }

    if (kind === "straight") {
      const o1 = sDir ? dirVec(sDir, 10) : [0, 0];
      const o2 = eDir ? dirVec(eDir, 10) : [0, 0];
      const p1 = [s[0] + o1[0], s[1] + o1[1]];
      const p2 = [t[0] + o2[0], t[1] + o2[1]];
      const mx = (p1[0] + p2[0]) / 2;
      pts.push(s, p1, [mx, p1[1]], [mx, p2[1]], p2, t);
      continue;
    }


    const o1 = sDir ? dirVec(sDir, off) : [0, 0];
    const o2 = eDir ? dirVec(eDir, off) : [0, 0];
    const c1 = [s[0] + o1[0], s[1] + o1[1]];
    const c2 = [t[0] + o2[0], t[1] + o2[1]];
    const steps = 16;
    for (let k = 0; k <= steps; k++) pts.push(bezier(s, c1, c2, t, k / steps));
  }
  return pts;
}


function slotDirOf(slot) {
  const d = slot?.dir;
  if (d === "left" || d === "right" || d === "up" || d === "down") return d;
  return null;
}

function dirVec(dir, len) {
  switch (dir) {
    case "left": return [-len, 0];
    case "right": return [len, 0];
    case "up": return [0, -len];
    case "down": return [0, len];
    default: return [0, 0];
  }
}


function linkRenderMode() {
  const m = app.canvas?.links_render_mode;
  if (m === 0 || m === "0") return 0;
  if (m === 1 || m === "1") return 1;
  return 2;
}


function linkVariants(graph, link) {
  const mode = linkRenderMode();
  const kind = mode === 0 ? "straight" : mode === 1 ? "linear" : "spline";

  const out = [];
  const primary = buildPolyline(graph, link, kind);
  if (primary && primary.length >= 2) out.push({ kind, pts: primary });

  if (kind === "spline") {
    const legacy = buildPolyline(graph, link, "splineClassic");
    if (legacy && legacy.length >= 2) out.push({ kind: "splineClassic", pts: legacy });
  }
  return out;
}

function distToSegment(px, py, a, b) {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const len2 = vx * vx + vy * vy;
  if (len2 === 0) return Math.hypot(px - a[0], py - a[1]);
  let t = ((px - a[0]) * vx + (py - a[1]) * vy) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (a[0] + t * vx), py - (a[1] + t * vy));
}

function distToPolyline(px, py, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = distToSegment(px, py, pts[i], pts[i + 1]);
    if (d < best) best = d;
  }
  return best;
}


function nodeAt(graph, x, y) {
  try {
    return graph.getNodeOnPos?.(x, y, graph._nodes, 0) ?? null;
  } catch (err) {
    return null;
  }
}


function findLinkAt(x, y, tol, g) {
  const graph = g ?? app.graph;
  if (!graph) return null;


  const onNode = nodeAt(graph, x, y);
  if (onNode) {
    const viaSlot = inputSlotLinkAt(graph, onNode, x, y);
    if (viaSlot) return viaSlot;



  }

  let best = null;
  let bestD = Infinity;
  eachLink(graph, (link) => {
    if (!link || link.origin_id === undefined || link.target_id === undefined) return;
    const variants = linkVariants(graph, link);
    for (let i = 0; i < variants.length; i++) {
      const lim = i === 0 ? tol : tol * 0.7;
      const d = distToPolyline(x, y, variants[i].pts);
      if (d <= lim && d < bestD) {
        bestD = d;
        best = link;
      }
    }
  });
  return best;
}


function nearestLinkInfo(x, y) {
  const graph = app.graph;
  if (!graph) return null;
  let info = null;
  eachLink(graph, (link) => {
    if (!link || link.origin_id === undefined || link.target_id === undefined) return;
    for (const v of linkVariants(graph, link)) {
      const d = distToPolyline(x, y, v.pts);
      if (!info || d < info.dist) {
        const a = graph.getNodeById(link.origin_id);
        const b = graph.getNodeById(link.target_id);
        info = {
          dist: Math.round(d * 10) / 10,
          kind: v.kind,
          link: `${nodeName(a)}.out[${link.origin_slot}] → ${nodeName(b)}.in[${link.target_slot}]`,
        };
      }
    }
  });
  return info;
}


function inputSlotLinkAt(graph, node, x, y) {
  try {
    const hit = node.getSlotInPosition?.(x, y);
    if (hit) {
      if (hit.input && hit.input.link !== null && hit.input.link !== undefined) {
        return getLink(graph, hit.input.link);
      }
      return null;
    }
  } catch (err) {
      }

  let best = null;
  let bestD = 16;
  (node.inputs ?? []).forEach((s, i) => {
    if (s?.link === null || s?.link === undefined) return;
    const p = slotPos(node, i, true);
    if (!p) return;
    const d = Math.hypot(x - p[0], y - p[1]);
    if (d < bestD) {
      bestD = d;
      best = getLink(graph, s.link);
    }
  });
  return best;
}



function slotIsFree(slot, isInput) {


  if (isInput) {
    const v = slot?.link;
    return v === null || v === undefined || v === -1;
  }
  return (slot?.links?.length ?? 0) === 0;
}


function pickSlot(node, isInput, dataType, opts = {}) {
  const slots = (isInput ? node.inputs : node.outputs) ?? [];
  const want = typeTokens(dataType);
  const used = opts.used ?? null;
  const onlyFree = opts.onlyFree === true;

  let best = -1;
  let bestScore = -Infinity;

  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (!s) continue;
    if (used && used.has(i)) continue;
    if (onlyFree && !slotIsFree(s, isInput)) continue;


    const ok = isInput ? compatible(s.type, dataType) : compatible(dataType, s.type);
    if (!ok) continue;

    const st = typeTokens(s.type);
    let score = 0;
    if (!st.includes("*") && st.some((t) => want.includes(t))) score += 100;
    if (st.includes("*") || want.includes("*")) score -= 25;

    const free = slotIsFree(s, isInput);
    if (free) score += 30;
    else if (isInput) score -= 500;





    if (isInput && s.widget) score -= 40;

    score += Math.max(0, 12 - i) * 0.5;

    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}



function ensureSize(node) {
  try {
    if (!node.size || node.size[0] < 10 || node.size[1] < 10) {
      const sz = node.computeSize?.();
      if (Array.isArray(sz) && sz[0] > 0) node.size = [sz[0], sz[1]];
    }
  } catch (err) {
      }
}


function shiftDownstream(graph, start, dx) {
  if (!start || !dx) return 0;
  const seen = new Set([start.id]);
  const queue = [start];
  let moved = 0;

  while (queue.length) {
    const n = queue.shift();
    try {
      n.pos[0] += dx;
      n.setDirtyCanvas?.(true, true);
      moved++;
    } catch (err) {
          }
    for (const out of n.outputs ?? []) {
      for (const lid of out.links ?? []) {
        const l = getLink(graph, lid);
        if (!l) continue;
        const nxt = graph.getNodeById(l.target_id);
        if (!nxt || seen.has(nxt.id)) continue;
        seen.add(nxt.id);
        queue.push(nxt);
      }
    }
  }
  return moved;
}


function placeNode(node, origin, target, gx, gy, inIdx, fromNode) {
  ensureSize(node);
  const W = node.size?.[0] ?? 200;
  const H = node.size?.[1] ?? 100;


  const anchor = fromNode ?? origin;
  const aRight = anchor.pos[0] + (anchor.size?.[0] ?? 0);
  const bLeft = target.pos[0];
  const gap = bLeft - aRight;
  const pad = 34;

  let x;
  if (fromNode) {
    x = aRight + pad;
  } else if (gap >= W + pad * 2) {
    x = aRight + pad + (gap - W - pad * 2) / 2;
  } else {
    x = bLeft - W - pad;
  }

  node.pos[0] = x;


  const baseY = (typeof gy === "number" ? gy : target.pos[1]) - H / 2;
  node.pos[1] = baseY;
  const p = slotPos(node, inIdx, true);
  if (p && isFinite(p[1])) node.pos[1] += (typeof gy === "number" ? gy : p[1]) - p[1];


  if (node.pos[1] < -2000) node.pos[1] = -2000;


  const need = node.pos[0] + W + 30 - target.pos[0];
  if (need > 1) shiftDownstream(app.graph, target, need);

  node.setDirtyCanvas?.(true, true);
}




let lastInsertOutLinkId = null;

let lastInsertAutoCount = 0;

function safeConnect(fromNode, fromSlot, toNode, toSlot, rerouteId) {
  if (rerouteId !== null && rerouteId !== undefined) {
    try {
      const l = fromNode.connect(fromSlot, toNode, toSlot, rerouteId);
      if (l) return l;
    } catch (err) {
      console.warn(LOG, "带中转点连接失败，改用普通连接", err);
    }
  }
  try {
    return fromNode.connect(fromSlot, toNode, toSlot) ?? null;
  } catch (err) {
    console.warn(LOG, "连接失败", err);
    return null;
  }
}



let lastReport = null;

function nodeTag(n) {
  return n ? `${nodeName(n)}#${n.id}` : "?";
}


function nodeModeTag(n) {
  const m = n?.mode ?? 0;
  if (m === 4) return "【旁路】";
  if (m === 2) return "【静音】";
  if (m && m !== 0) return `【mode=${m}】`;
  return "";
}

function dumpNodeLines(node, graph) {
  if (!node) return ["(节点不存在)"];
  const rows = [];

  rows.push(
    `── ${nodeTag(node)}  [type=${node.type}]  `
      + `pos ${Math.round(node.pos?.[0] ?? 0)},${Math.round(node.pos?.[1] ?? 0)}`
      + nodeModeTag(node),
  );

  (node.inputs ?? []).forEach((s, i) => {
    const l = getLink(graph, s?.link);
    if (!l) {
      rows.push(`  in  [${i}] ${s.name} (${s.type})  ←  —`);
      return;
    }

    const ts = l.target_slot;
    const real = (node.inputs ?? [])[ts];
    const name = real?.name ?? s.name;
    const type = real?.type ?? s.type;
    const tag = ts === i ? "" : `　⚠实际槽位 in[${ts}]（挂在 in[${i}] 的 link 上）`;
    rows.push(
      `  in  [${ts}] ${name} (${type})  ←  ${nodeTag(graph.getNodeById(l.origin_id))}.out[${l.origin_slot}]  link.type=${l.type}${tag}`,
    );
  });

  (node.outputs ?? []).forEach((s, i) => {
    const ids = Array.isArray(s?.links) ? s.links : [];
    if (!ids.length) {
      rows.push(`  out [${i}] ${s.name} (${s.type})  →  —`);
      return;
    }
    for (const id of ids) {
      const l = getLink(graph, id);
      if (!l) {
        rows.push(`  out [${i}] ${s.name} (${s.type})  →  link#${id} 已失效`);
        continue;
      }



      const os = l.origin_slot;
      const real = (node.outputs ?? [])[os];
      const name = real?.name ?? s.name;
      const type = real?.type ?? s.type;
      const tag = os === i ? "" : `　⚠实际槽位 out[${os}]（挂在 out[${i}] 的 links 下）`;
      rows.push(
        `  out [${os}] ${name} (${type})  →  ${nodeTag(graph.getNodeById(l.target_id))}.in[${l.target_slot}]  link.type=${l.type}${tag}`,
      );
    }
  });

  return rows;
}

function dumpText(nodes, graph) {
  const g = graph ?? app.graph;
  return (nodes ?? [])
    .filter(Boolean)
    .flatMap((n) => [...dumpNodeLines(n, g), ""])
    .join("\n")
    .trimEnd();
}


function aroundNodes(node, graph) {
  const g = graph ?? app.graph;
  const out = [];
  const seen = new Set();
  const add = (n) => {
    if (n && n.id !== undefined && !seen.has(n.id)) {
      seen.add(n.id);
      out.push(n);
    }
  };
  add(node);
  for (const s of node?.inputs ?? []) {
    const l = getLink(g, s?.link);
    if (l) add(g.getNodeById(l.origin_id));
  }
  for (const s of node?.outputs ?? []) {
    for (const id of s?.links ?? []) {
      const l = getLink(g, id);
      if (l) add(g.getNodeById(l.target_id));
    }
  }
  return out;
}


function publishReport(kind, headline, sections) {
  if (dryRunDepth > 0) return false;
  const text = trBlock([
    `ComfyUI-NodeInserter v${VERSION} — ${tr(kind)}`,
    ...(headline ? [headline] : []),
    "",
    ...(sections ?? []),
  ].join("\n"));
  lastReport = text;

  let copied = false;
  try {
    const nav = globalThis.navigator;
    if (nav?.clipboard?.writeText) {
      nav.clipboard.writeText(text).then(
        () => {},
        () => {},
      );
      copied = true;
    }
  } catch (err) {

  }

  return copied;
}


function insertNodeIntoLink(node, link, opts = {}) {
  const graph = app.graph;
  if (!graph || !node || !link) return false;

  const origin = graph.getNodeById(link.origin_id);
  const target = graph.getNodeById(link.target_id);

  if (!origin || !target) {
    toast(
      "error",
      "这条线接不到两端节点",
      "可能指向子图的输入 / 输出，或连线已经失效，暂不支持插入。",
      7000
    );
    return false;
  }
  if (node === origin || node === target) {
    toast("warn", "不能插在自己所在的那条线上", "换一个节点或者换一条线。", 5000);
    return false;
  }


  const inType =
    origin.outputs?.[link.origin_slot]?.type ??
    link.type ??
    target.inputs?.[link.target_slot]?.type ??
    "*";
  const outType =
    target.inputs?.[link.target_slot]?.type ??
    link.type ??
    inType;

  const inIdx = pickSlot(node, true, inType);
  const outIdx = pickSlot(node, false, outType);

  if (inIdx < 0) {
    toast(
      "error",
      `${nodeName(node)} 接不上这条线的上游`,
      `它没有能接收 ${inType} 类型的输入位。`,
      8000
    );
    return false;
  }
  if (outIdx < 0) {
    toast(
      "error",
      `${nodeName(node)} 接不上这条线的下游`,
      `它没有能输出 ${outType} 类型的输出位。`,
      8000
    );
    return false;
  }
  if (!slotIsFree(node.inputs?.[inIdx], true)) {
    toast(
      "warn",
      `${nodeName(node)} 的 ${node.inputs[inIdx]?.name ?? "输入"} 位已经被占用`,
      "为了不破坏别的连线，这次没有插入。",
      8000
    );
    return false;
  }


  const L = LG();
  if (typeof L?.isValidConnection === "function") {
    const slotIn = typeTokens(node.inputs?.[inIdx]?.type);
    const slotOut = typeTokens(node.outputs?.[outIdx]?.type);
    const okIn = L.isValidConnection(inType, node.inputs?.[inIdx]?.type ?? inType);
    const okOut = L.isValidConnection(node.outputs?.[outIdx]?.type ?? outType, outType);
    if (!okIn || !okOut) {
      toast(
        "error",
        `${nodeName(node)} 的类型对不上这条线`,
        `${inType} → [${slotIn.join("/")} … ${slotOut.join("/")}] → ${outType}`,
        9000
      );
      return false;
    }
  }

  const rerouteId = link.parentId ?? null;
  const linkId = link.id;


  const beforeText = dumpText([origin, node, target], graph);

  beginChange();
  try {

    let removed = false;
    try {
      if (typeof graph.removeLink === "function") {
        graph.removeLink(linkId);
        removed = true;
      }
    } catch (err) {
      console.warn(LOG, "removeLink 失败，改用 disconnectInput", err);
    }
    if (!removed) {
      try {
        target.disconnectInput(link.target_slot);
      } catch (err) {
              }
    }


    const l1 = safeConnect(origin, link.origin_slot, node, inIdx, rerouteId);
    if (!l1) {

      safeConnect(origin, link.origin_slot, target, link.target_slot, rerouteId);
      toast("error", "上游没接上，已还原原来的连线", "这条线的类型可能不被这个节点接受。", 9000);
      return false;
    }


    const l2 = safeConnect(node, outIdx, target, link.target_slot, null);
    if (!l2) {
      toast(
        "error",
        "下游没接上",
        `已把 ${nodeName(origin)} 接到 ${nodeName(node)}，剩下的请手动补一根线。`,
        9000
      );
      return false;
    }


    lastInsertOutLinkId = l2?.id ?? null;
    lastInsertAutoCount = 0;


    placeNode(node, origin, target, opts.gx, opts.gy, inIdx, opts.placeFrom);









    let extraInfo = null;
    if (!opts.noExtras) {
      try {
        const { plan, skipped } = planExtraLinks(node, link, outIdx, inIdx);


        const auto = plan.filter((x) => x.parallel || x.intoTarget || x.sameFanout);
        const ask = plan.filter((x) => !x.parallel && !x.intoTarget && !x.sameFanout);

        const autoOk = applyExtras(node, auto);
        lastInsertAutoCount = autoOk;



        if (opts.collect) {



          for (const it of [...ask, ...skipped]) opts.collect.push(it.link);
        }
        extraInfo = {
          autoOk,
          autoList: auto.map((x) => ({
            type: String(x.type),
            from: x.from,
            to: x.to,
            kind: x.parallel ? "平行" : x.sameFanout ? "同一输出的分支" : "同下游",
            inName: x.inName,
            outName: x.outName,
          })),
          ask: opts.collect ? [] : ask,
          askList: ask.map((x) => ({ type: String(x.type), from: x.from, to: x.to })),
          skipped: skipped.length,
          skippedList: skipped.map((x) => ({
            type: String(x.type),
            from: `${nodeName(x.origin)}.${slotLabel(x.origin, x.link.origin_slot, false)}`,
            to: `${nodeName(x.target)}.${slotLabel(x.target, x.link.target_slot, true)}`,
          })),
        };
      } catch (err) {
        console.warn(LOG, "补兄弟线时出错", err);
      }
    }





    let feedInfo = null;
    if (!opts.noFeed) {
      try {
        feedInfo = feedEmptyInputs(node, graph, { target });
      } catch (err) {
        console.warn(LOG, "补空口时出错", err);
      }
    }


    node.setDirtyCanvas?.(true, true);
    origin.setDirtyCanvas?.(true, true);
    target.setDirtyCanvas?.(true, true);
    graph.setDirtyCanvas?.(true, true);
    app.canvas?.setDirty?.(true, true);

    try {
      app.canvas?.selectNode?.(node, false);
    } catch (err) {
      try {
        if (app.canvas) app.canvas.selected_nodes = { [node.id]: node };
      } catch (err2) {
              }
    }

    const bits = [];
    if (extraInfo?.autoOk) bits.push(`顺路接上 ${extraInfo.autoOk} 条线`);
    if (extraInfo?.ask?.length) bits.push(`另有 ${extraInfo.ask.length} 条等你确认`);
    if (extraInfo?.skipped) bits.push(`${extraInfo.skipped} 条接不上`);
    if (feedInfo?.added) {
      const types = [...new Set(feedInfo.pairs.map((p) => p.type))].join("/");
      bits.push(`补上 ${feedInfo.added} 个空口（${types}）`);
    }
    if (feedInfo?.rewired) bits.push(`改接 ${feedInfo.rewired} 条下游`);
    if (feedInfo?.spliced?.length) bits.push(`串进 ${feedInfo.spliced.length} 条已有的线`);




    const emptyLeft = [];
    (node.inputs ?? []).forEach((s, i) => {
      if (!isAutoPort(s) || !slotIsFree(s, true)) return;
      emptyLeft.push(`in [${i}] ${s.name} (${s.type})`);
    });
    (node.outputs ?? []).forEach((s, i) => {
      if (!isAutoPort(s) || !slotIsFree(s, false)) return;
      emptyLeft.push(`out[${i}] ${s.name} (${s.type})`);
    });

    const sec = [
      `插入：${nodeTag(origin)}.out[${link.origin_slot}] → ${nodeTag(target)}.in[${link.target_slot}]（${inType}）`,
      `新节点：${nodeTag(node)}　进 in[${inIdx}] ${slotLabel(node, inIdx, true)} · 出 out[${outIdx}] ${slotLabel(node, outIdx, false)}`,
      `结果：主线 1 · 顺路 ${extraInfo?.autoOk ?? 0} · 补空口 ${feedInfo?.added ?? 0}`
        + ` · 串进已连线 ${feedInfo?.spliced?.length ?? 0}`
        + ` · 改接下游 ${feedInfo?.rewired ?? 0} · 待确认 ${extraInfo?.ask?.length ?? 0}`
        + ` · 跳过 ${extraInfo?.skipped ?? 0}`,
      "",
    ];

    if (extraInfo?.autoList?.length) {
      sec.push("【顺路一起接上】");
      for (const it of extraInfo.autoList) {
        sec.push(`  ${it.type}（${it.kind}） ${it.from} → ${it.to}　走 [${it.inName}] → [${it.outName}]`);
      }
      sec.push("");
    }
    if (feedInfo?.pairs?.length) {
      sec.push("【往上找料补的空口】");
      for (const p of feedInfo.pairs) sec.push(`  ${p.type}  ${p.from} → [${p.to}]`);
      sec.push("");
    }
    if (feedInfo?.spliced?.length) {
      sec.push("【串进画布上已有的线】");
      for (const p of feedInfo.spliced) {
        sec.push(`  ${p.type}  ${p.from} → [${p.inName}] → [${p.outName}] → ${p.to}`);
      }
      sec.push("");
    }
    if (feedInfo?.rewirePairs?.length) {
      sec.push("【改接到新节点后面的下游】");
      for (const p of feedInfo.rewirePairs) sec.push(`  ${p.type}  → ${p.to}`);
      sec.push("");
    }
    if (feedInfo?.left?.length) {
      sec.push("【没能接出去】");
      for (const p of feedInfo.left) sec.push(`  ${p.type}  ${p.why}`);
      sec.push("");
    }
    if (emptyLeft.length) {
      sec.push("【新节点仍然空着的口】");
      for (const s of emptyLeft) sec.push(`  ${s}`);
      sec.push("");
    }
    if (extraInfo?.skippedList?.length) {
      sec.push("【跳过：新节点没有对应的空口】");
      for (const it of extraInfo.skippedList) sec.push(`  ${it.type}  ${it.from} → ${it.to}`);
      sec.push("");
    }
    if (extraInfo?.askList?.length) {
      sec.push("【等你确认的兄弟线】");
      for (const it of extraInfo.askList) sec.push(`  ${it.type}  ${it.from} → ${it.to}`);
      sec.push("");
    }



    const seenId = new Set([origin.id, node.id, target.id]);
    const around = [origin, node, target];
    for (const s of target.inputs ?? []) {
      const l = getLink(graph, s?.link);
      const n = l ? graph.getNodeById(l.origin_id) : null;
      if (n && !seenId.has(n.id)) {
        seenId.add(n.id);
        around.push(n);
      }
    }

    sec.push("【插入前】", beforeText, "");
    sec.push("【插入后】", dumpText(around, graph));



    if (!opts.silent) {
      const copied = publishReport(
        "插入",
        `${nodeName(node)} 插进 ${nodeName(origin)} → ${nodeName(target)} 之间`,
        sec,
      );
      toast(
        "success",
        `已插入 ${nodeName(node)}`,
        [
          `${nodeName(origin)} → ${nodeName(node)} → ${nodeName(target)}`,
          ...bits,
          copied ? "连线报告已复制到剪贴板" : "连线报告未能复制到剪贴板",
        ].join("　·　"),
        5200
      );
    }



    if (extraInfo?.ask?.length && !opts.silent && dryRunDepth === 0) {
      const waiting = extraInfo.ask;
      setTimeout(() => askConnectExtras(node, waiting), 80);
    }

    return true;
  } catch (err) {
    console.error(LOG, "插入过程中出错", err);
    toast("error", "插入失败", String(err?.message ?? err));
    return false;
  } finally {
    endChange();
    app.canvas?.setDirty?.(true, true);
  }
}




function linkParts(l) {
  if (Array.isArray(l)) {
    return {
      id: l[0],
      origin_id: l[1],
      origin_slot: l[2],
      target_id: l[3],
      target_slot: l[4],
      type: l[5],
      parentId: l[6] ?? null,
    };
  }
  return l ?? null;
}


function linkTypeOf(l) {
  const p = linkParts(l);
  const graph = app.graph;
  const o = graph?.getNodeById?.(p.origin_id);
  const t = graph?.getNodeById?.(p.target_id);

  const concrete = (v) => {
    if (v === null || v === undefined || v === "") return null;
    const ts = typeTokens(v);
    return ts.length && !ts.includes("*") ? v : null;
  };

  return (
    concrete(p.type) ??
    concrete(o?.outputs?.[p.origin_slot]?.type) ??
    concrete(t?.inputs?.[p.target_slot]?.type) ??
    p.type ??
    o?.outputs?.[p.origin_slot]?.type ??
    "*"
  );
}

function slotLabel(node, idx, isInput) {
  const s = (isInput ? node.inputs : node.outputs)?.[idx];
  return s?.name ?? (isInput ? "输入" : "输出");
}


function planExtraLinks(node, primaryLink, primaryOutIdx = -1, primaryInIdx = -1) {
  const graph = app.graph;
  const prim = linkParts(primaryLink);
  if (!graph || !prim) return { plan: [], skipped: [] };


  const usedIn = new Set();
  const usedOut = new Set();
  (node.inputs ?? []).forEach((s, i) => {
    if (!slotIsFree(s, true)) usedIn.add(i);
  });
  (node.outputs ?? []).forEach((s, i) => {
    if (!slotIsFree(s, false)) usedOut.add(i);
  });

  const plan = [];
  const skipped = [];
  const seen = new Set([prim.id]);


  const line = lineBelow(graph, graph.getNodeById(prim.target_id));

  eachLink(graph, (raw) => {
    const l = linkParts(raw);
    if (!l || l.id === undefined || l.id === null) return;
    if (seen.has(l.id)) return;
    if (l.origin_id === undefined || l.origin_id === null) return;
    if (l.target_id === undefined || l.target_id === null) return;

    if (l.origin_id === node.id || l.target_id === node.id) return;

    const sameOrigin = l.origin_id === prim.origin_id;
    const sameTarget = l.target_id === prim.target_id;
    if (!sameOrigin && !sameTarget) return;






    const sameOutSlot = sameOrigin && l.origin_slot === prim.origin_slot;




    if (!sameOutSlot && line.size && !line.has(l.target_id)) return;

    seen.add(l.id);

    const origin = graph.getNodeById(l.origin_id);
    const target = graph.getNodeById(l.target_id);
    if (!origin || !target) return;
    if (origin === node || target === node) return;

    const type = linkTypeOf(l);



    const reuseInput =
      l.origin_id === prim.origin_id && l.origin_slot === prim.origin_slot;

    const inIdx = reuseInput
      ? primaryInIdx
      : pickSlot(node, true, type, { used: usedIn, onlyFree: true });



    let outIdx = -1;
    if (
      primaryOutIdx >= 0 &&
      node.outputs?.[primaryOutIdx] &&
      compatible(type, node.outputs[primaryOutIdx].type)
    ) {
      outIdx = primaryOutIdx;
    } else {
      outIdx = pickSlot(node, false, type, { used: usedOut, onlyFree: true });
    }

    if (inIdx < 0 || outIdx < 0) {
      skipped.push({ link: l, type, origin, target });
      return;
    }

    usedIn.add(inIdx);
    usedOut.add(outIdx);
    plan.push({
      link: l,
      inIdx,
      outIdx,
      type,
      reuseInput,
      parallel: sameOrigin && sameTarget,



      intoTarget: sameTarget && !sameOrigin,

      sameFanout: sameOutSlot && !sameTarget,
      origin,
      target,

      from: `${nodeName(origin)}.${slotLabel(origin, l.origin_slot, false)}`,
      to: `${nodeName(target)}.${slotLabel(target, l.target_slot, true)}`,
      inName: slotLabel(node, inIdx, true),
      outName: slotLabel(node, outIdx, false),
    });
  });


  plan.sort((a, b) => Number(b.parallel) - Number(a.parallel));
  return { plan, skipped };
}


function rerouteThroughNode(node, item) {
  const graph = app.graph;
  const { link, inIdx, outIdx } = item;
  const origin = graph.getNodeById(link.origin_id);
  const target = graph.getNodeById(link.target_id);
  if (!origin || !target) return false;

  try {
    if (typeof graph.removeLink === "function") graph.removeLink(link.id);
    else target.disconnectInput(link.target_slot);
  } catch (err) {
    console.warn(LOG, "断开补线失败", err);
    try {
      target.disconnectInput(link.target_slot);
    } catch (err2) {
      return false;
    }
  }

  if (!item.reuseInput) {
    const l1 = safeConnect(origin, link.origin_slot, node, inIdx, link.parentId ?? null);
    if (!l1) {

      safeConnect(origin, link.origin_slot, target, link.target_slot, link.parentId ?? null);
      return false;
    }
  }
  const l2 = safeConnect(node, outIdx, target, link.target_slot, null);
  if (!l2) {



    if (!item.reuseInput) {
      try {
        node.disconnectInput(inIdx);
      } catch (err) {
              }
    }
    safeConnect(origin, link.origin_slot, target, link.target_slot, link.parentId ?? null);
    return false;
  }

  node.setDirtyCanvas?.(true, true);
  origin.setDirtyCanvas?.(true, true);
  target.setDirtyCanvas?.(true, true);
  return true;
}

function applyExtras(node, items) {
  if (!items?.length) return 0;
  let ok = 0;
  beginChange();
  try {
    for (const it of items) {
      try {
        if (rerouteThroughNode(node, it)) ok++;
      } catch (err) {
        console.warn(LOG, "补线出错", err);
      }
    }
  } finally {
    endChange();
  }
  app.graph?.setDirtyCanvas?.(true, true);
  app.canvas?.setDirty?.(true, true);
  return ok;
}




const AUTO_SKIP_TYPES = new Set(["COMBO"]);


function isAutoPort(slot) {
  if (!slot) return false;
  if (slot.widget) return false;
  const ts = typeTokens(slot.type);
  if (!ts.length || ts.includes("*")) return false;
  return ts.every((x) => !AUTO_SKIP_TYPES.has(String(x).toUpperCase()));
}


function isTraversable(slot) {
  if (!slot) return false;
  if (slot.widget) return false;
  const ts = typeTokens(slot.type);
  if (!ts.length) return false;
  return ts.every((x) => !AUTO_SKIP_TYPES.has(String(x).toUpperCase()));
}


function typeKeyOf(t) {
  return typeTokens(t)
    .map((x) => String(x).toUpperCase())
    .sort()
    .join("|");
}

function sameType(a, b) {
  const ka = typeKeyOf(a);
  const kb = typeKeyOf(b);
  return !!ka && ka !== "*" && ka === kb;
}


function upstreamSources(node, graph, maxDepth = 6) {
  const out = [];
  const seen = new Set([node.id]);
  let frontier = [node];

  for (let d = 0; d < maxDepth && frontier.length; d++) {
    const next = [];
    for (const n of frontier) {
      for (const s of n.inputs ?? []) {
        if (!s) continue;
        const l = getLink(graph, s.link);
        if (!l) continue;
        if (!isTraversable(s)) continue;
        const src = graph.getNodeById(l.origin_id);
        if (!src || seen.has(src.id)) continue;
        seen.add(src.id);
        out.push(src);
        next.push(src);
      }
    }
    frontier = next;
  }
  return out;
}


function lineBelow(graph, start, maxDepth = 6) {
  const ids = new Set();
  if (!graph || !start) return ids;
  ids.add(start.id);

  let frontier = [start];
  for (let d = 0; d < maxDepth && frontier.length; d++) {
    const next = [];
    for (const n of frontier) {
      for (const o of n.outputs ?? []) {
        if (!isTraversable(o)) continue;
        for (const id of o?.links ?? []) {
          const l = getLink(graph, id);
          if (!l) continue;
          const t = graph.getNodeById(l.target_id);
          if (!t || ids.has(t.id)) continue;
          ids.add(t.id);
          next.push(t);
        }
      }
    }
    frontier = next;
  }

  return ids;
}


function isDownstreamOf(graph, src, node, maxDepth = 6) {
  const seen = new Set([node.id]);
  let frontier = [node];

  for (let d = 0; d < maxDepth && frontier.length; d++) {
    const next = [];
    for (const n of frontier) {
      for (const o of n.outputs ?? []) {
        for (const id of o?.links ?? []) {
          const l = getLink(graph, id);
          if (!l) continue;
          if (l.target_id === src.id) return true;
          const t = graph.getNodeById(l.target_id);
          if (!t || seen.has(t.id)) continue;
          seen.add(t.id);
          next.push(t);
        }
      }
    }
    frontier = next;
  }
  return false;
}


function convergesInto(graph, start, line, maxDepth = 6) {
  if (!graph || !start || !line || !line.size) return false;
  const seen = new Set([start.id]);
  let frontier = [start];

  for (let d = 0; d < maxDepth && frontier.length; d++) {
    const next = [];
    for (const n of frontier) {
      for (const o of n.outputs ?? []) {
        for (const id of o?.links ?? []) {
          const l = getLink(graph, id);
          if (!l) continue;
          if (line.has(l.target_id)) return true;
          const t = graph.getNodeById(l.target_id);
          if (!t || seen.has(t.id)) continue;
          seen.add(t.id);
          next.push(t);
        }
      }
    }
    frontier = next;
  }
  return false;
}


function fanoutConverging(graph, src, oi, line, maxDepth = 6) {
  const out = [];
  if (!src || !line || !line.size) return out;
  const ids = src.outputs?.[oi]?.links ?? [];
  if (ids.length < 2) return out;
  for (const id of ids) {
    const l = getLink(graph, id);
    const t = l && graph.getNodeById(l.target_id);
    if (!t || line.has(t.id)) continue;
    if (convergesInto(graph, t, line, maxDepth)) out.push(t);
  }
  return out;
}


function downstreamCandidates(graph, node, preferred, src, oi, chain) {
  const out = [];
  const seen = new Set([node.id]);
  const line = chain ?? lineBelow(graph, preferred);
  const push = (n) => {
    if (!n || seen.has(n.id)) return;
    seen.add(n.id);
    out.push(n);
  };

  if (src) {
    for (const id of src.outputs?.[oi]?.links ?? []) {
      const l = getLink(graph, id);
      const t = l && graph.getNodeById(l.target_id);

      if (t && (line.has(t.id) || t.id === preferred?.id)) push(t);
    }
  }
  push(preferred);
  for (const o of node.outputs ?? []) {
    for (const id of o?.links ?? []) {
      const l = getLink(graph, id);
      if (l) push(graph.getNodeById(l.target_id));
    }
  }

  for (const t of fanoutConverging(graph, src, oi, line)) push(t);
  return out;
}


function fillDownstream(node, outIdx, type, graph, start, maxDepth = 6) {
  if (!start) return { ok: false, to: "" };

  const seen = new Set([node.id]);
  let frontier = [];
  if (!seen.has(start.id)) {
    seen.add(start.id);
    frontier.push(start);
  }

  for (let d = 0; d < maxDepth && frontier.length; d++) {
    const next = [];
    for (const n of frontier) {





      const idx = (n.inputs ?? []).findIndex(
        (s) => isAutoPort(s) && sameType(s.type, type) && slotIsFree(s, true),
      );
      if (idx >= 0) {
        const l = safeConnect(node, outIdx, n, idx, null);
        if (l) return { ok: true, to: `${nodeName(n)}.${slotLabel(n, idx, true)}` };
      }

      for (const o of n.outputs ?? []) {
        for (const id of o?.links ?? []) {
          const l = getLink(graph, id);
          if (!l) continue;
          const t = graph.getNodeById(l.target_id);
          if (!t || seen.has(t.id)) continue;
          seen.add(t.id);
          next.push(t);
        }
      }
    }
    frontier = next;
  }

  return { ok: false, to: "" };
}


function spliceIntoExistingLines(node, graph, res) {
  const done = [];
  const seen = new Set([node.id]);


  const downs = [];
  for (const o of node.outputs ?? []) {
    for (const id of o?.links ?? []) {
      const l = getLink(graph, id);
      const t = l && graph.getNodeById(l.target_id);
      if (t && !seen.has(t.id)) {
        seen.add(t.id);
        downs.push(t);
      }
    }
  }

  for (const d of downs) {
    for (let si = 0; si < (d.inputs ?? []).length; si++) {
      const slot = d.inputs[si];
      const l = getLink(graph, slot?.link);

      if (!l || l.origin_id === node.id) continue;
      const src = graph.getNodeById(l.origin_id);
      if (!src) continue;

      const type = linkTypeOf(l);



      let inIdx = (node.inputs ?? []).findIndex(
        (s) => isAutoPort(s) && sameType(s.type, type) && slotIsFree(s, true),
      );
      let dropAt = -1;
      if (inIdx < 0) {
        const k = (res.pairs ?? []).findIndex(
          (p) => p.inIdx != null && sameType(node.inputs?.[p.inIdx]?.type, type),
        );
        if (k >= 0) {
          inIdx = res.pairs[k].inIdx;
          dropAt = k;
        }
      }
      if (inIdx < 0) continue;

      const outIdx = (node.outputs ?? []).findIndex(
        (s) => isAutoPort(s) && sameType(s.type, type) && slotIsFree(s, false),
      );
      if (outIdx < 0) continue;

      const backtrack = () => {
        safeConnect(src, l.origin_slot, d, si, l.parentId ?? null);
      };



      let dropped = null;
      if (dropAt >= 0) {
        const p = res.pairs[dropAt];
        const ps = graph.getNodeById(p?.srcId);
        if (ps && typeof p?.oi === "number") dropped = { node: ps, slot: p.oi, inIdx: p.inIdx, i: dropAt };
      }
      const restoreDropped = () => {
        if (dropped && safeConnect(dropped.node, dropped.slot, node, dropped.inIdx, null)) {
          res.pairs.splice(dropped.i, 0, {
            type: String(type),
            from: `${nodeName(dropped.node)}.${slotLabel(dropped.node, dropped.slot, false)}`,
            to: slotLabel(node, dropped.inIdx, true),
            inIdx: dropped.inIdx,
            srcId: dropped.node.id,
            oi: dropped.slot,
          });
          res.added++;
        }
      };


      try {
        d.disconnectInput(si);
      } catch (err) {
              }
      if (dropAt >= 0) {
        try {
          node.disconnectInput(inIdx);
        } catch (err) {
                  }
        res.pairs.splice(dropAt, 1);
        res.added = Math.max(0, res.added - 1);
      }

      const a = safeConnect(src, l.origin_slot, node, inIdx, l.parentId ?? null);
      if (!a) {
        backtrack();
        restoreDropped();
        continue;
      }
      const b = safeConnect(node, outIdx, d, si, null);
      if (!b) {

        try {
          node.disconnectInput(inIdx);
        } catch (err) {
                  }
        backtrack();
        restoreDropped();
        continue;
      }

      done.push({
        type: String(type),
        from: `${nodeName(src)}.${slotLabel(src, l.origin_slot, false)}`,
        to: `${nodeName(d)}.${slotLabel(d, si, true)}`,
        inName: slotLabel(node, inIdx, true),
        outName: slotLabel(node, outIdx, false),
      });
    }
  }

  res.spliced = done;
  return done;
}


function feedEmptyInputs(node, graph, opts = {}) {
  const res = { added: 0, pairs: [], rewired: 0, rewirePairs: [], spliced: [], left: [] };
  if (!node || !graph) return res;

  const sources = upstreamSources(node, graph, 6);
  if (!sources.length) return res;

  const MAX_ADD = 8;

  for (const src of sources) {
    if (res.added >= MAX_ADD) break;
    if (src === node) continue;
    if (isDownstreamOf(graph, src, node)) continue;

    const outs = src.outputs ?? [];
    for (let oi = 0; oi < outs.length; oi++) {
      if (res.added >= MAX_ADD) break;
      const out = outs[oi];
      if (!isAutoPort(out)) continue;


      const inIdx = (node.inputs ?? []).findIndex(
        (s) => isAutoPort(s) && sameType(s.type, out.type) && slotIsFree(s, true),
      );
      if (inIdx < 0) continue;





      const outsAll = node.outputs ?? [];
      let outIdx = outsAll.findIndex(
        (s) => isAutoPort(s) && sameType(s.type, out.type) && slotIsFree(s, false),
      );
      if (outIdx < 0) {
        outIdx = outsAll.findIndex((s) => isAutoPort(s) && sameType(s.type, out.type));
      }


      const already = (out.links ?? []).some((id) => {
        const l = getLink(graph, id);
        return l && l.target_id === node.id;
      });
      if (already) continue;

      const l1 = safeConnect(src, oi, node, inIdx, null);
      if (!l1) continue;

      res.added++;
      res.pairs.push({
        type: String(out.type),
        from: `${nodeName(src)}.${slotLabel(src, oi, false)}`,
        to: slotLabel(node, inIdx, true),
        inIdx,
        srcId: src.id,
        oi,
      });







      let rewired = 0;
      const taken = new Set();


      if (outIdx < 0) {
        res.left.push({
          type: String(out.type),
          why: "输入补上了，但新节点没有这个类型的出口，数据进来出不去",
        });
        continue;
      }


      const chain = lineBelow(graph, opts.target);



      const filled = fillDownstream(node, outIdx, out.type, graph, opts.target);
      if (filled.ok) {
        rewired++;
        res.rewired++;
        res.rewirePairs.push({ type: String(out.type), to: filled.to });
      }






      for (const t of downstreamCandidates(graph, node, opts.target, src, oi, chain)) {
        const ti = (t.inputs ?? []).findIndex((s, si) => {
          if (taken.has(`${t.id}:${si}`)) return false;
          const l = getLink(graph, s?.link);
          return (
            l &&
            l.origin_id === src.id &&
            l.origin_slot === oi &&
            sameType(s.type, out.type)
          );
        });
        if (ti < 0) continue;

        const back = { node: t, slot: ti };
        try {
          t.disconnectInput(ti);
        } catch (err) {
                  }
        const l2 = safeConnect(node, outIdx, t, ti, null);
        if (l2) {
          rewired++;
          taken.add(`${t.id}:${ti}`);
          res.rewirePairs.push({
            type: String(out.type),
            to: `${nodeName(t)}.${slotLabel(t, ti, true)}`,
          });
        } else {

          safeConnect(src, oi, back.node, back.slot, null);
        }
      }
      res.rewired += rewired;

      if (!rewired) {
        res.left.push({
          type: String(out.type),
          why: "这条线往下没有能吃这个类型的口，数据到新节点就停在这里",
        });
      }
    }
  }




  try {
    spliceIntoExistingLines(node, graph, res);
  } catch (err) {
    console.warn(LOG, "串进已有连线时出错", err);
  }




  if (res.spliced?.length) {
    const filledTypes = new Set((res.spliced ?? []).map((p) => typeKeyOf(p.type)));
    res.left = (res.left ?? []).filter((p) => !filledTypes.has(typeKeyOf(p.type)));
  }

  return res;
}




function tryChainPass(nodes, type, state) {
  const { usedIn, usedOut } = state;
  const backup = new Map();
  const save = (m) => {
    for (const [k, v] of m) {
      if (!backup.has(m)) backup.set(m, new Map());
      backup.get(m).set(k, new Set(v));
    }
  };
  save(usedIn);
  save(usedOut);
  const restore = () => {
    for (const [m, snap] of backup) {
      m.clear();
      for (const [k, v] of snap) m.set(k, new Set(v));
    }
  };

  const steps = [];
  for (const nd of nodes) {
    const inIdx = pickSlot(nd, true, type, { used: getSet(usedIn, nd), onlyFree: true });
    if (inIdx < 0) {
      restore();
      return { ok: false, node: nd, why: "no-in" };
    }
    getSet(usedIn, nd).add(inIdx);

    const outIdx = pickSlot(nd, false, type, { used: getSet(usedOut, nd), onlyFree: true });
    if (outIdx < 0) {
      restore();
      return { ok: false, node: nd, why: "no-out" };
    }
    getSet(usedOut, nd).add(outIdx);
    steps.push({ node: nd, inIdx, outIdx });
  }
  return { ok: true, steps, exitOut: steps[steps.length - 1].outIdx };
}

function getSet(m, n) {
  if (!m.has(n.id)) m.set(n.id, new Set());
  return m.get(n.id);
}


function planChainExtras(chainNodes, primaryLink, exitLink, candidates) {
  const graph = app.graph;
  const nodes = (chainNodes ?? []).filter(Boolean);
  const items = [];
  const skipped = [];
  if (!graph || !nodes.length) return { items, skipped };

  const prim = linkParts(primaryLink);
  const exit = exitLink ? linkParts(exitLink) : null;
  const last = nodes[nodes.length - 1];
  if (!prim || !exit) return { items, skipped };


  const usedIn = new Map();
  const usedOut = new Map();
  const state = { usedIn, usedOut };
  for (const nd of nodes) {
    (nd.inputs ?? []).forEach((s, i) => {
      if (!slotIsFree(s, true)) getSet(usedIn, nd).add(i);
    });
    (nd.outputs ?? []).forEach((s, i) => {
      if (!slotIsFree(s, false)) getSet(usedOut, nd).add(i);
    });
  }


  const fedBy = new Map();
  fedBy.set(`${prim.origin_id}:${prim.origin_slot}`, exit.origin_slot);

  const seen = new Set([prim.id]);

  for (const raw of candidates ?? []) {
    const l = linkParts(raw);
    if (!l || l.id === undefined || l.id === null) continue;
    if (seen.has(l.id)) continue;
    seen.add(l.id);


    const live = getLink(graph, l.id);
    if (!live) continue;

    const origin = graph.getNodeById(l.origin_id);
    const target = graph.getNodeById(l.target_id);
    if (!origin || !target) continue;
    if (nodes.includes(target) || nodes.includes(origin)) continue;

    const type = linkTypeOf(l);
    const key = `${l.origin_id}:${l.origin_slot}`;
    const from = `${nodeName(origin)}.${slotLabel(origin, l.origin_slot, false)}`;
    const to = `${nodeName(target)}.${slotLabel(target, l.target_slot, true)}`;


    if (fedBy.has(key)) {
      items.push({
        kind: "reuse",
        link: l,
        outIdx: fedBy.get(key),
        last,
        type,
        from,
        to,
      });
      continue;
    }


    const pass = tryChainPass(nodes, type, state);
    if (pass.ok) {
      fedBy.set(key, pass.exitOut);
      items.push({ kind: "pass", link: l, steps: pass.steps, type, from, to });
    } else {
      skipped.push({ link: l, type, node: pass.node, why: pass.why, from, to });
    }
  }

  return { items, skipped };
}


function applyChainExtras(items) {
  const graph = app.graph;
  if (!items?.length) return 0;
  let ok = 0;

  beginChange();
  try {
    for (const it of items) {
      try {
        if (it.kind === "reuse") {
          const l = linkParts(it.link);
          const target = graph.getNodeById(l.target_id);
          const origin = graph.getNodeById(l.origin_id);
          if (!target || !it.last) continue;
          try {
            if (typeof graph.removeLink === "function") graph.removeLink(l.id);
            else target.disconnectInput(l.target_slot);
          } catch (err) {
                      }
          const nl = safeConnect(it.last, it.outIdx, target, l.target_slot, null);
          if (nl) ok++;
          else if (origin) safeConnect(origin, l.origin_slot, target, l.target_slot, null);
          continue;
        }


        let cur = linkParts(getLink(graph, it.link.id) ?? it.link);
        if (!cur) continue;
        let good = true;

        for (const st of it.steps) {
          if (!rerouteThroughNode(st.node, { link: cur, inIdx: st.inIdx, outIdx: st.outIdx })) {
            good = false;
            break;
          }
          const next = findOutLink(st.node, st.outIdx, cur.target_id, cur.target_slot);
          if (!next) {
            good = false;
            break;
          }
          cur = linkParts(next);
        }
        if (good) ok++;
      } catch (err) {
        console.warn(LOG, "串联补线出错", err);
      }
    }
  } finally {
    endChange();
  }

  graph?.setDirtyCanvas?.(true, true);
  app.canvas?.setDirty?.(true, true);
  return ok;
}


function findOutLink(node, outIdx, targetId, targetSlot) {
  const graph = app.graph;
  for (const id of node?.outputs?.[outIdx]?.links ?? []) {
    const l = linkParts(getLink(graph, id));
    if (l && l.target_id === targetId && l.target_slot === targetSlot) return l;
  }
  return null;
}



const ASK_ID = "nri-ask";
let askBar = null; 

function closeAsk() {
  if (!askBar) return;
  const { root, onKey, onOutside } = askBar;
  askBar = null;
  try {
    window.removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointerdown", onOutside, true);
  } catch (err) {
      }
  try {
    root?.remove();
  } catch (err) {
      }
}


function askConnectExtras(node, items, opts = {}) {
  if (!items?.length) return;
  closeAsk();
  ensureStyle();

  const apply = typeof opts.apply === "function" ? opts.apply : (its) => applyExtras(node, its);
  const avoidText = opts.avoidText ?? escapeHtml(nodeName(node));

  const rows = items
    .map(
      (it) => `
      <div class="nri-ask-row">
        <span class="nri-tag">${escapeHtml(it.type)}</span>
        <span class="nri-path">${escapeHtml(it.from)} <span class="nri-arrow">→</span> ${escapeHtml(it.to)}</span>
      </div>`
    )
    .join("");


  const head = tr(`还有 ${items.length} 条线可以顺路穿过去`);
  const sub = tr(`接上之后这几条线会多绕一道 ${avoidText}，原来的图不会断。`);
  const keyBtn = (label, key, act, cls = "") =>
    `<button type="button" class="nri-btn${cls}" data-act="${act}">${tr(label).replace(
      key,
      `<span class="nri-key">${key}</span>`
    )}</button>`;

  const root = document.createElement("div");
  root.id = ASK_ID;
  root.innerHTML = `
    <div class="nri-ask-head">${head}</div>
    <div class="nri-ask-sub">${sub}</div>
    <div class="nri-ask-list">${rows}</div>
    <div class="nri-ask-btns">
      ${keyBtn("不用（Esc）", "Esc", "no")}
      ${keyBtn("一起接上（Enter）", "Enter", "yes", " pri")}
    </div>
  `;
  document.body.appendChild(root);

  const done = (yes) => {
    closeAsk();
    if (!yes) return;
    const ok = apply(items);
    if (ok === items.length) {
      toast("success", `已一起接上 ${ok} 条线`, `${items.map((i) => i.from).join("、")}`, 5000);
    } else {
      toast(
        "warn",
        `接上了 ${ok} / ${items.length} 条`,
        "剩下那几条先按原样留着，需要的话手动补一下。",
        8000
      );
    }
  };

  const onKey = (ev) => {
    if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      done(false);
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      ev.stopPropagation();
      done(true);
    }
  };
  const onOutside = (ev) => {
    if (root.contains(ev.target)) return;
    done(false);
  };

  root.addEventListener("pointerdown", (ev) => ev.stopPropagation());
  root.addEventListener("click", (ev) => {
    const btn = ev.target?.closest?.("button[data-act]");
    if (!btn) return;
    done(btn.dataset.act === "yes");
  });

  window.addEventListener("keydown", onKey, true);
  document.addEventListener("pointerdown", onOutside, true);
  askBar = { root, onKey, onOutside };
}




function separateCore(node) {
  const graph = app.graph;
  const res = { ok: false, made: 0, failed: 0, total: 0, lines: [] };
  if (!graph || !node) return res;


  const inLinks = [];
  const outLinks = [];

  (node.inputs ?? []).forEach((s, i) => {
    const id = s?.link;
    if (id === null || id === undefined) return;
    const l = getLink(graph, id);
    if (l) inLinks.push({ slot: i, link: linkParts(l), type: linkTypeOf(l) });
  });
  (node.outputs ?? []).forEach((s, i) => {
    for (const id of s?.links ?? []) {
      const l = getLink(graph, id);
      if (l) outLinks.push({ slot: i, link: linkParts(l), type: linkTypeOf(l) });
    }
  });

  res.total = inLinks.length + outLinks.length;
  if (!res.total) {
    res.why = "empty";
    return res;
  }



  const used = [];
  const pairs = [];
  const unmatched = [];

  for (const out of outLinks) {
    const target = graph.getNodeById(out.link.target_id);
    if (!target) continue;


    const usable = (x) => compatible(out.type, x.type) && !!graph.getNodeById(x.link.origin_id);

    let src = inLinks.find((x) => !used.includes(x) && usable(x));
    if (!src) src = used.find((x) => usable(x));
    if (!src) {
      unmatched.push({ out, target });
      continue;
    }
    if (!used.includes(src)) used.push(src);
    pairs.push({ src, sink: out, target });
  }

  if (unmatched.length) {
    res.why = "unmatched";
    res.detail = unmatched
      .map((u) => `${slotLabel(node, u.out.slot, false)} → ${nodeName(u.target)}`)
      .join("、");
    return res;
  }


  const allLinks = [...inLinks.map((x) => x.link), ...outLinks.map((x) => x.link)];

  for (const l of allLinks) {
    try {
      if (typeof graph.removeLink === "function") graph.removeLink(l.id);
      else graph.getNodeById(l.target_id)?.disconnectInput(l.target_slot);
    } catch (err) {
      console.warn(LOG, "分离时断线失败", err);
    }
  }

  for (const p of pairs) {
    const origin = graph.getNodeById(p.src.link.origin_id);
    if (!origin) {
      res.failed++;
      continue;
    }

    const l = safeConnect(origin, p.src.link.origin_slot, p.target, p.sink.link.target_slot, null);
    if (l) {
      res.made++;
      res.lines.push(
        `${p.src.type}  ${nodeTag(origin)}.out[${p.src.link.origin_slot}] → ${nodeTag(p.target)}.in[${p.sink.link.target_slot}]`,
      );
    } else {
      res.failed++;
    }
  }




  node.setDirtyCanvas?.(true, true);
  graph.setDirtyCanvas?.(true, true);
  app.canvas?.setDirty?.(true, true);

  res.ok = true;
  return res;
}


function separateNode(node) {
  if (!node) return false;

  const around = aroundNodes(node, app.graph);
  const beforeText = dumpText(around, app.graph);

  const res = separateCore(node);
  if (!res.ok) {
    if (res.why === "empty") {
      toast("warn", `${nodeName(node)} 本来就是独立的`, "它身上没有任何连线。", 5000);
    } else if (res.why === "unmatched") {
      toast(
        "error",
        `${nodeName(node)} 没法干净地分离`,
        `${res.detail} 找不到同类型的上游接回去，拆掉会断线，所以这次没动。`,
        9000
      );
    }
    return false;
  }

  commitUndo();

  try {
    app.canvas?.selectNode?.(node, false);
  } catch (err) {
      }

  if (res.failed) {
    toast(
      "warn",
      `${nodeName(node)} 已分离，但有 ${res.failed} 条没接回去`,
      "那几条的下游现在是断的，麻烦手动补一下。",
      9000
    );
  } else if (res.made) {
    toast(
      "success",
      `已把 ${nodeName(node)} 从连线中分离`,
      `${res.made} 条线直连回去了，节点留在画布上`,
      4500
    );
  } else {
    toast("success", `已把 ${nodeName(node)} 摘下来`, `${res.total} 条线已断开，节点还在画布上。`, 4500);
  }


  const sec = [
    `分离：${nodeTag(node)}　断开 ${res.total} 条 · 直连回去 ${res.made} 条 · 失败 ${res.failed} 条`,
    "",
  ];
  if (res.lines.length) {
    sec.push("【直连回去的线】");
    for (const s of res.lines) sec.push(`  ${s}`);
    sec.push("");
  }
  sec.push("【分离前】", beforeText, "");
  sec.push("【分离后】", dumpText(around, app.graph));
  publishReport("分离", `${nodeName(node)} 从连线中摘出`, sec);

  return true;
}


function separateNodes(nodes) {
  const list = (nodes ?? []).filter(Boolean);
  if (!list.length) return false;
  if (list.length === 1) return separateNode(list[0]);

  const doneList = [];
  const skipped = [];

  beginChange();
  try {
    for (const n of list) {
      const res = separateCore(n);
      if (res.ok) doneList.push({ node: n, res });
      else skipped.push({ node: n, res });
    }
    app.graph?.setDirtyCanvas?.(true, true);
    app.canvas?.setDirty?.(true, true);
  } finally {
    endChange();
  }

  if (!doneList.length) {
    const first = skipped[0];
    if (first?.res.why === "unmatched") {
      toast("error", "一个都没分离", `${nodeName(first.node)} 的 ${first.res.detail} 找不到同类型上游。`, 9000);
    } else {
      toast("warn", "这些节点都没有连线", "选中的节点本来就是独立的。", 6000);
    }
    return false;
  }

  const bridged = doneList.reduce((a, x) => a + x.res.made, 0);
  const bad = doneList.reduce((a, x) => a + x.res.failed, 0);
  const bits = [`${doneList.length} 个节点已摘下`, `${bridged} 条线直连回去`];
  if (bad) bits.push(`${bad} 条没接回`);
  if (skipped.length) bits.push(`${skipped.length} 个跳过（${skipped[0].res.why === "empty" ? "本来就没线" : "接不回去"}）`);

  toast(bad || skipped.length ? "warn" : "success", `已分离 ${doneList.length} 个节点`, bits.join("　·　"), 6000);

  return true;
}



function setLinkHighlight(link) {
  setProbeMark(link);
}



const BAR_ID = "nri-armed-bar";
const STYLE_ID = "nri-style";

const CSS = `
#nri-armed-bar {
  position: fixed;
  top: 64px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 99999;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 14px;
  border-radius: 9px;
  border: 1px solid #22c55e;
  background: var(--comfy-menu-bg, #1f1f23);
  color: var(--input-text, #eaeaea);
  font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  font-size: 12.5px;
  box-shadow: 0 8px 26px rgba(0,0,0,0.45), 0 0 0 3px rgba(34,197,94,0.14);
  pointer-events: none;
  user-select: none;
  animation: nri-in 0.14s ease-out;
}
@keyframes nri-in {
  from { opacity: 0; transform: translateX(-50%) translateY(-6px); }
  to   { opacity: 1; transform: translateX(-50%) translateY(0); }
}
#nri-armed-bar .nri-dot {
  width: 8px; height: 8px; border-radius: 50%;
  background: #22c55e;
  box-shadow: 0 0 0 0 rgba(34,197,94,0.7);
  animation: nri-pulse 1.1s infinite;
  flex: none;
}
@keyframes nri-pulse {
  0%   { box-shadow: 0 0 0 0 rgba(34,197,94,0.65); }
  70%  { box-shadow: 0 0 0 7px rgba(34,197,94,0); }
  100% { box-shadow: 0 0 0 0 rgba(34,197,94,0); }
}
#nri-armed-bar .nri-msg { font-size: 13px; font-weight: 600; }
#nri-armed-bar .nri-body { display: flex; flex-direction: column; gap: 3px; }
#nri-armed-bar .nri-sub {
  font-size: 11px;
  opacity: 0.62;
  max-width: 56vw;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#nri-armed-bar .nri-key {
  display: inline-block;
  padding: 0 4px;
  margin: 0 1px;
  border: 1px solid rgba(140,140,140,0.45);
  border-radius: 3px;
  font-size: 10px;
  line-height: 14px;
}
#nri-armed-bar .nri-arm-chk {
  pointer-events: auto;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  margin-left: 4px;
  border-radius: 6px;
  border: 1px solid rgba(140,140,140,0.4);
  font-size: 11.5px;
  white-space: nowrap;
  user-select: none;
}
#nri-armed-bar .nri-arm-chk:hover { background: rgba(255,255,255,0.08); }
#nri-armed-bar .nri-arm-chk input { cursor: pointer; margin: 0; }


#nri-ask {
  position: fixed;
  left: 50%;
  bottom: 34px;
  transform: translateX(-50%);
  z-index: 100001;
  width: 400px;
  max-width: 88vw;
  border-radius: 10px;
  border: 1px solid rgba(34,197,94,0.55);
  background: var(--comfy-menu-bg, #202024);
  color: var(--input-text, #eaeaea);
  font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  font-size: 12.5px;
  box-shadow: 0 14px 38px rgba(0,0,0,0.5);
  overflow: hidden;
  animation: nri-in3 0.14s ease-out;
}
@keyframes nri-in3 {
  from { opacity: 0; transform: translateX(-50%) translateY(8px); }
  to   { opacity: 1; transform: translateX(-50%) translateY(0); }
}
#nri-ask .nri-ask-head {
  padding: 10px 13px 4px;
  font-size: 13px;
  font-weight: 600;
  color: #4ade80;
}
#nri-ask .nri-ask-sub {
  padding: 0 13px 8px;
  font-size: 11px;
  line-height: 1.5;
  opacity: 0.62;
}
#nri-ask .nri-ask-list {
  max-height: 26vh;
  overflow-y: auto;
  padding: 2px 13px 9px;
  border-top: 1px solid rgba(140,140,140,0.16);
}
#nri-ask .nri-ask-row {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 4px 0;
  font-size: 11.5px;
}
#nri-ask .nri-tag {
  flex: none;
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(34,197,94,0.16);
  border: 1px solid rgba(34,197,94,0.3);
  color: #4ade80;
  font-size: 10px;
  letter-spacing: 0.2px;
}
#nri-ask .nri-path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  opacity: 0.9;
}
#nri-ask .nri-arrow { opacity: 0.5; margin: 0 2px; }
#nri-ask .nri-ask-btns {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 9px 13px;
  border-top: 1px solid rgba(140,140,140,0.22);
}
#nri-ask .nri-btn {
  padding: 5px 11px;
  border-radius: 6px;
  border: 1px solid rgba(140,140,140,0.4);
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
}
#nri-ask .nri-btn:hover { background: rgba(255,255,255,0.08); }
#nri-ask .nri-btn.pri {
  border-color: transparent;
  background: #22c55e;
  color: #06240f;
  font-weight: 600;
}
#nri-ask .nri-btn.pri:hover { background: #34d86c; }
#nri-ask .nri-key {
  display: inline-block;
  padding: 0 3px;
  border: 1px solid currentColor;
  border-radius: 3px;
  font-size: 9.5px;
  line-height: 13px;
  opacity: 0.7;
}

#nri-preview {
  position: fixed;
  z-index: 100002;
  width: 460px;
  min-width: 320px;
  min-height: 150px;
  max-width: 96vw;
  max-height: 90vh;
  display: flex;
  flex-direction: column;
  resize: both;
  overflow: hidden;
  border-radius: 10px;
  border: 1px solid rgba(56,189,248,0.5);
  background: var(--comfy-menu-bg, #202024);
  color: var(--input-text, #eaeaea);
  font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  font-size: 12.5px;
  box-shadow: 0 14px 38px rgba(0,0,0,0.5);
}
#nri-preview .nri-pv-head,
#nri-preview .nri-pv-sub,
#nri-preview .nri-pv-seg,
#nri-preview .nri-pv-foot { flex: none; }
#nri-preview .nri-pv-head {
  padding: 9px 13px 2px;
  font-size: 13px;
  font-weight: 600;
  color: #7dd3fc;
  cursor: move;
  user-select: none;
  position: relative;
  padding-right: 26px;
}
#nri-preview .nri-pv-grip {
  position: absolute;
  right: 9px;
  top: 8px;
  font-size: 12px;
  line-height: 1;
  opacity: 0.45;
  letter-spacing: -1px;
}
#nri-preview .nri-pv-seg {
  display: flex;
  gap: 0;
  margin: 0 13px 8px;
  border: 1px solid rgba(140,140,140,0.34);
  border-radius: 6px;
  overflow: hidden;
}
#nri-preview .nri-pv-seg button {
  flex: 1;
  padding: 4px 6px;
  border: 0;
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: 11px;
  cursor: pointer;
  opacity: 0.62;
}
#nri-preview .nri-pv-seg button + button { border-left: 1px solid rgba(140,140,140,0.28); }
#nri-preview .nri-pv-seg button.on {
  background: rgba(56,189,248,0.18);
  color: #bae6fd;
  opacity: 1;
  font-weight: 600;
}
#nri-preview .nri-pv-sub {
  padding: 0 13px 8px;
  font-size: 11px;
  opacity: 0.65;
}
#nri-preview .nri-pv-list {
  flex: 1 1 auto;
  min-height: 40px;
  max-height: none;
  overflow-y: auto;
  padding: 4px 13px 8px;
  border-top: 1px solid rgba(140,140,140,0.16);
}
#nri-preview .nri-pv-row {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 2px 0;
  font-size: 11.5px;
}
#nri-preview .nri-pv-tag {
  flex: none;
  width: 14px;
  text-align: center;
  border-radius: 3px;
  font-weight: 700;
}
#nri-preview .nri-pv-tag.add { color: #7cfc9a; background: rgba(124,252,154,0.14); }
#nri-preview .nri-pv-tag.del { color: #ff6b6b; background: rgba(255,107,107,0.14); }
#nri-preview .nri-pv-ty {
  flex: none;
  min-width: 74px;
  opacity: 0.72;
  font-size: 10.5px;
}
#nri-preview .nri-pv-path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#nri-preview .nri-pv-more { font-size: 10.5px; opacity: 0.5; padding-top: 3px; }
#nri-preview .nri-pv-foot {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 13px;
  border-top: 1px solid rgba(140,140,140,0.22);
}
#nri-preview .nri-pv-chk {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  opacity: 0.75;
  cursor: pointer;
}
#nri-preview .nri-pv-sp { flex: 1; }
#nri-preview .nri-btn {
  padding: 5px 11px;
  border-radius: 6px;
  border: 1px solid rgba(140,140,140,0.4);
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
}
#nri-preview .nri-btn:hover { background: rgba(255,255,255,0.08); }
#nri-preview .nri-btn.pri {
  border-color: transparent;
  background: #22c55e;
  color: #06240f;
  font-weight: 600;
}
#nri-preview .nri-btn.pri:hover { background: #34d86c; }
#nri-preview .nri-key {
  display: inline-block;
  padding: 0 3px;
  border: 1px solid currentColor;
  border-radius: 3px;
  font-size: 9.5px;
  line-height: 13px;
  opacity: 0.65;
}
`;

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = CSS;
  document.head.appendChild(s);
}

function escapeHtml(str) {
  return String(str).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])
  );
}



let armed = null; 

function showArmedBar(nodes) {
  document.getElementById(BAR_ID)?.remove();
  ensureStyle();

  const list = nodes ?? [];
  const many = list.length > 1;
  const names = list.map((n) => nodeName(n)).join(" → ");

  const bar = document.createElement("div");
  bar.id = BAR_ID;
  bar.innerHTML = `
    <span class="nri-dot"></span>
    <div class="nri-body">
      <div class="nri-msg">${tr("左键点一下要插入的那条线")}</div>
      <div class="nri-sub">
        ${tr(many ? "串联插入：" : "插入：")}${escapeHtml(names)}${many ? tr("　·　兄弟线会整组一起串") : ""}　·　${tr("取消：")}<span class="nri-key">Esc</span> / ${tr("右键 / 点空白")}
      </div>
    </div>
    <label class="nri-arm-chk" title="${L("点线前先决定用不用预览", "Choose preview before clicking a link")}">
      <input type="checkbox" id="nri-arm-preview" ${previewSettingOn() ? "checked" : ""}> ${L("开启预览", "Preview")}
    </label>
  `;
  document.body.appendChild(bar);
  bar.querySelector("#nri-arm-preview")?.addEventListener("change", (e) => {
    setPreviewSetting(!!e.target.checked);
    e.stopPropagation();
  });
  bar.querySelector("#nri-arm-preview")?.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
  });
}

function disarm() {
  if (!armed) return;
  const { el, onDown, onMove, onKey } = armed;
  armed = null;

  try {
    window.removeEventListener("pointerdown", onDown, true);
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("keydown", onKey, true);
  } catch (err) {
      }
  try {
    if (el) el.style.cursor = "";
  } catch (err) {
      }

  setLinkHighlight(null);
  document.getElementById(BAR_ID)?.remove();
  app.canvas?.setDirty?.(true, true);
}

function arm(nodes) {
  disarm();

  const list = (nodes ?? []).filter(Boolean);
  if (!list.length) {
    toast("info", "先选中要插入的节点", "选中后再右键它。", 5000);
    return;
  }

  const el = canvasElement();
  if (!el) {
    toast("error", "找不到画布", "无法进入插入模式。");
    return;
  }

  const cnv = app.canvas;
  const tolOf = () => {
    const scale = cnv?.ds?.scale || 1;
    return Math.max(5, 13 / scale);
  };


  let raf = 0;
  const onMove = (e) => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!armed) return;
      const g = eventToGraph(e);
      if (!g) return;
      setLinkHighlight(findLinkAt(g.x, g.y, tolOf()));
    });
  };

  const onDown = (e) => {
    const g = eventToGraph(e);


    if (!g || (e.target !== g.el && !g.el.contains?.(e.target))) return;

    if (e.button === 2) {
      e.preventDefault();
      e.stopPropagation();
      disarm();
      return;
    }
    if (e.button !== 0) return;

    e.preventDefault();
    e.stopPropagation();

    const link = findLinkAt(g.x, g.y, tolOf());
    if (!link) {


      const hitNode = nodeAt(app.graph, g.x, g.y);
      const near = nearestLinkInfo(g.x, g.y);
      const hint = near
        ? `最近的线还差 ${near.dist}px（${near.link}）`
        : "画布上没有可插入的线";
      console.warn(LOG, "这次没点中线条", {
        点: [Math.round(g.x), Math.round(g.y)],
        容差: Math.round(tolOf() * 10) / 10,
        缩放: g.scale,
        鼠标下面是: hitNode ? nodeName(hitNode) : "空白",
        最近: near,
      });
      if (hitNode) {
        toast("info", "这里不是线", `${hint}。点在线上，或点下游节点的输入口。`, 4200);
        return;
      }
      toast("info", "已退出插入", hint, 3600);
      disarm();
      return;
    }

    const targets = armed?.nodes ?? [];
    disarm();
    if (!targets.length) return;
    runInsert(targets, link, g);

  };

  const onKey = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      disarm();
    }
  };

  window.addEventListener("pointerdown", onDown, true);
  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("keydown", onKey, true);
  try {
    el.style.cursor = "crosshair";
  } catch (err) {
      }

  armed = { nodes: list, el, onDown, onMove, onKey };
  showArmedBar(list);
}


function linkedChainOrder(nodes) {
  const graph = app.graph;
  const list = (nodes ?? []).filter(Boolean);
  const n = list.length;
  if (n < 2 || !graph) return null;
  const byId = new Map(list.map((x) => [String(x.id), x]));
  if (byId.size !== n) return null;
  const next = new Map();
  const prev = new Map();
  for (const x of list) {
    for (const s of x.inputs ?? []) {
      const l = getLink(graph, s?.link);
      if (!l) continue;
      const src = String(l.origin_id);
      const dst = String(l.target_id);
      if (!byId.has(src) || !byId.has(dst)) return null;
      if (byId.get(src) === byId.get(dst)) return null;
      if (prev.has(dst) && prev.get(dst) !== src) return null;
      if (next.has(src) && next.get(src) !== dst) return null;
      prev.set(dst, src);
      next.set(src, dst);
    }
    for (const s of x.outputs ?? []) {
      for (const id of Array.isArray(s?.links) ? s.links : []) {
        const l = getLink(graph, id);
        if (!l) continue;
        if (!byId.has(String(l.origin_id)) || !byId.has(String(l.target_id))) return null;
      }
    }
  }
  const heads = list.filter((x) => !prev.has(String(x.id)));
  if (heads.length !== 1) return null;
  const order = [];
  const seen = new Set();
  let cur = heads[0];
  while (cur) {
    if (seen.has(cur.id)) return null;
    seen.add(cur.id);
    order.push(cur);
    cur = next.has(String(cur.id)) ? byId.get(next.get(String(cur.id))) : null;
  }
  if (order.length !== n) return null;
  return order;
}

function copyChainRouteState(state) {
  const copy = (m) => new Map([...m].map(([k, v]) => [k, new Set(v)]));
  return {
    usedIn: copy(state.usedIn),
    usedOut: copy(state.usedOut),
    claimedLinks: new Set(state.claimedLinks),
  };
}

function restoreChainRouteState(state, snap) {
  state.usedIn = snap.usedIn;
  state.usedOut = snap.usedOut;
  state.claimedLinks = snap.claimedLinks;
}

function chainLinkValid(fromNode, fromSlot, toNode, toSlot) {
  const out = fromNode?.outputs?.[fromSlot];
  const inp = toNode?.inputs?.[toSlot];
  if (!out || !inp) return false;
  const L = LG();
  if (typeof L?.isValidConnection === "function") {
    try {
      return !!L.isValidConnection(out.type, inp.type);
    } catch (err) {
    }
  }
  return compatible(inp.type, out.type);
}

function tryLinkedChainRoute(nodes, dataType, state) {
  const snap = copyChainRouteState(state);
  const fail = (why, node) => {
    restoreChainRouteState(state, snap);
    return { ok: false, why, node };
  };
  const list = nodes ?? [];
  const n = list.length;
  if (n < 2) return fail("empty", null);
  const head = list[0];
  const tail = list[n - 1];
  const inIdx = pickSlot(head, true, dataType, { used: getSet(state.usedIn, head), onlyFree: true });
  if (inIdx < 0) return fail("no-in", head);
  getSet(state.usedIn, head).add(inIdx);
  const outIdx = pickSlot(tail, false, dataType, { used: getSet(state.usedOut, tail), onlyFree: true });
  if (outIdx < 0) return fail("no-out", tail);
  getSet(state.usedOut, tail).add(outIdx);
  const boundaries = [];
  let existing = 0;
  for (let i = 0; i < n - 1; i++) {
    const a = list[i];
    const b = list[i + 1];
    let chosen = null;
    for (const s of a.outputs ?? []) {
      for (const id of Array.isArray(s?.links) ? s.links : []) {
        const l = getLink(app.graph, id);
        if (!l || String(l.target_id) !== String(b.id)) continue;
        if (state.claimedLinks.has(String(l.id))) continue;
        if (getSet(state.usedOut, a).has(l.origin_slot)) continue;
        if (getSet(state.usedIn, b).has(l.target_slot)) continue;
        const outSlot = a.outputs?.[l.origin_slot];
        const inSlot = b.inputs?.[l.target_slot];
        if (!outSlot || !inSlot) continue;
        const lt = linkTypeOf(l);
        if (!compatible(dataType, lt) || !compatible(lt, dataType)) continue;
        if (!compatible(dataType, outSlot.type) || !compatible(inSlot.type, dataType)) continue;
        if (!chainLinkValid(a, l.origin_slot, b, l.target_slot)) continue;
        chosen = l;
        break;
      }
      if (chosen) break;
    }
    if (!chosen) return fail("no-link", b);
    state.claimedLinks.add(String(chosen.id));
    getSet(state.usedOut, a).add(chosen.origin_slot);
    getSet(state.usedIn, b).add(chosen.target_slot);
    boundaries.push({ from: a, to: b, link: chosen, outSlot: chosen.origin_slot, inSlot: chosen.target_slot });
    existing++;
  }
  return { ok: true, inIdx, outIdx, boundaries, existing };
}

function validateChainRoute(src, srcSlot, dst, dstSlot, nodes, route) {
  if (!route?.ok) return false;
  if (!chainLinkValid(src, srcSlot, nodes[0], route.inIdx)) return false;
  if (!chainLinkValid(nodes[nodes.length - 1], route.outIdx, dst, dstSlot)) return false;
  return true;
}

function removeLinkHard(graph, id) {
  const l = getLink(graph, id);
  if (!l) return false;
  let done = false;
  try {
    if (typeof graph.removeLink === "function") {
      graph.removeLink(id);
      done = true;
    }
  } catch (err) {
  }
  if (!done || getLink(graph, id)) {
    try {
      graph.getNodeById(l.target_id)?.disconnectInput?.(l.target_slot);
    } catch (err) {
    }
  }
  return !getLink(graph, id);
}

function rollbackChainInsert(graph, undo) {
  for (let i = undo.length - 1; i >= 0; i--) {
    const u = undo[i];
    try {
      if (u.kind === "new") {
        if (getLink(graph, u.id)) removeLinkHard(graph, u.id);
        continue;
      }
      const a = graph.getNodeById(u.originId);
      const b = graph.getNodeById(u.targetId);
      if (a && b) safeConnect(a, u.originSlot, b, u.targetSlot, u.parentId);
    } catch (err) {
      console.warn(LOG, "整串插入回滚失败", err);
    }
  }
}

function chainSkipWhy(s) {
  if (s.why === "no-in") return `${nodeName(s.node)} 没有空的输入口`;
  if (s.why === "no-out") return `${nodeName(s.node)} 没有空的输出口`;
  if (s.why === "no-link") return `这串节点没有用同类型的已有连线把 ${nodeName(s.node)} 接上`;
  if (s.why === "bad-type") return "端口类型对不上";
  if (s.why === "empty") return "没有可串的节点";
  return "找不到可以穿过去的空口";
}

function insertLinkedChain(order, link, g) {
  const graph = app.graph;
  if (!graph || !order?.length || !link) return false;
  const prim = linkParts(link);
  const origin = graph.getNodeById(prim.origin_id);
  const target = graph.getNodeById(prim.target_id);
  if (!origin || !target) {
    toast("error", "这条线接不到两端节点", "可能指向子图的输入 / 输出，或连线已经失效，暂不支持插入。", 7000);
    return false;
  }
  const inChain = new Set(order.map((n) => String(n.id)));
  if (inChain.has(String(origin.id)) || inChain.has(String(target.id))) {
    toast("warn", "不能把这串节点插进它自己的连线", "请点选区之外的一条线。", 6000);
    return false;
  }
  const dataType = linkTypeOf(link);
  const state = { usedIn: new Map(), usedOut: new Map(), claimedLinks: new Set() };
  const primary = tryLinkedChainRoute(order, dataType, state);
  if (!primary.ok || !validateChainRoute(origin, prim.origin_slot, target, prim.target_slot, order, primary)) {
    const why = primary.ok ? "类型对不上" : chainSkipWhy(primary);
    toast("error", "这串节点接不上这条线", `${why}。图没有改动。`, 8000);
    return false;
  }
  const head = order[0];
  const tail = order[order.length - 1];
  const line = lineBelow(graph, target);
  const extras = [];
  const skipped = [];
  eachLink(graph, (raw) => {
    const l = linkParts(raw);
    if (!l || l.id === undefined || l.id === null || l.id === prim.id) return;
    if (l.origin_id === undefined || l.origin_id === null || l.target_id === undefined || l.target_id === null) return;
    if (inChain.has(String(l.origin_id)) || inChain.has(String(l.target_id))) return;
    const sameOrigin = String(l.origin_id) === String(prim.origin_id);
    const sameTarget = String(l.target_id) === String(prim.target_id);
    if (!sameOrigin && !sameTarget) return;
    const sameOutSlot = sameOrigin && l.origin_slot === prim.origin_slot;
    if (!sameOutSlot && line.size && !line.has(l.target_id)) return;
    const parallel = sameOrigin && sameTarget;
    const intoTarget = sameTarget && !sameOrigin;
    const sameFanout = sameOutSlot && !sameTarget;
    if (!parallel && !intoTarget && !sameFanout) return;
    const src = graph.getNodeById(l.origin_id);
    const dst = graph.getNodeById(l.target_id);
    if (!src || !dst) return;
    const type = linkTypeOf(l);
    const from = `${nodeName(src)}.${slotLabel(src, l.origin_slot, false)}`;
    const to = `${nodeName(dst)}.${slotLabel(dst, l.target_slot, true)}`;
    const lp = { ...linkParts(l) };
    if (sameOutSlot) {
      if (!chainLinkValid(tail, primary.outIdx, dst, l.target_slot)) {
        skipped.push({ type, from, to, why: "bad-type", node: tail });
        return;
      }
      extras.push({ kind: "port", link: lp, src, dst, targetSlot: l.target_slot, tailIdx: primary.outIdx, type, from, to });
      return;
    }
    const snap = copyChainRouteState(state);
    const route = tryLinkedChainRoute(order, type, state);
    if (!route.ok || !validateChainRoute(src, l.origin_slot, dst, l.target_slot, order, route)) {
      const why = route.ok ? "bad-type" : route.why;
      if (route.ok) restoreChainRouteState(state, snap);
      skipped.push({ type, from, to, why, node: route.node });
      return;
    }
    extras.push({ kind: "pass", link: lp, src, dst, targetSlot: l.target_slot, route, type, from, to });
  });
  let originalInternal = 0;
  const internalIds = [];
  eachLink(graph, (raw) => {
    const l = linkParts(raw);
    if (l && inChain.has(String(l.origin_id)) && inChain.has(String(l.target_id))) {
      originalInternal++;
      internalIds.push(l.id);
    }
  });
  const beforeText = dumpText([origin, target, ...order], graph);
  const undo = [];
  let failure = null;
  beginChange();
  try {
    try {
      const add = (a, as, b, bs, parentId) => {
        const l = safeConnect(a, as, b, bs, parentId);
        if (l && l.id !== undefined && l.id !== null) undo.push({ kind: "new", id: l.id });
        return l;
      };
      const drop = (lp) => {
        if (!removeLinkHard(graph, lp.id)) throw new Error("断开原线失败");
        undo.push({
          kind: "old",
          id: lp.id,
          originId: lp.origin_id,
          originSlot: lp.origin_slot,
          targetId: lp.target_id,
          targetSlot: lp.target_slot,
          parentId: lp.parentId ?? null,
        });
      };
      drop(prim);
      if (!add(origin, prim.origin_slot, head, primary.inIdx, prim.parentId ?? null)) throw new Error("上游没接上");
      if (!add(tail, primary.outIdx, target, prim.target_slot, null)) throw new Error("下游没接上");
      let extraOk = 0;
      for (const ex of extras) {
        if (!removeLinkHard(graph, ex.link.id)) throw new Error("断开旁线失败");
        undo.push({
          kind: "old",
          id: ex.link.id,
          originId: ex.link.origin_id,
          originSlot: ex.link.origin_slot,
          targetId: ex.link.target_id,
          targetSlot: ex.link.target_slot,
          parentId: ex.link.parentId ?? null,
        });
        if (ex.kind === "port") {
          if (!add(tail, ex.tailIdx, ex.dst, ex.targetSlot, null)) throw new Error("同上游口的旁线没接上");
        } else {
          if (!add(ex.src, ex.link.origin_slot, head, ex.route.inIdx, ex.link.parentId ?? null)) throw new Error("旁线没接进链头");
          if (!add(tail, ex.route.outIdx, ex.dst, ex.targetSlot, null)) throw new Error("旁线没接回链尾");
        }
        extraOk++;
      }
      if (extraOk !== extras.length) throw new Error("旁线没全部接上");
    } catch (err) {
      failure = err;
      rollbackChainInsert(graph, undo);
    }
    if (!failure) {
      let prev = null;
      for (let i = 0; i < order.length; i++) {
        const n = order[i];
        const inIdx = i === 0 ? primary.inIdx : primary.boundaries[i - 1].inSlot;
        placeNode(n, origin, target, g?.x, g?.y, inIdx, prev);
        prev = n;
      }
    }
  } finally {
    endChange();
  }
  if (failure) {
    console.warn(LOG, "整串插入失败，已回滚", failure);
    toast("error", "整串插入失败", `${String(failure?.message ?? failure)}。图已经还原。`, 9000);
    return false;
  }
  graph.setDirtyCanvas?.(true, true);
  app.canvas?.setDirty?.(true, true);
  const bits = [`原有的内部连线保持不动`];
  if (extras.length) bits.push(`顺路接上 ${extras.length} 条线`);
  if (skipped.length) bits.push(`${skipped.length} 条旁线没动`);
  const sec = [
    `主线：${nodeTag(origin)}.out[${prim.origin_slot}] → ${nodeTag(target)}.in[${prim.target_slot}]（${dataType}）`,
    `整串：${order.map((n) => nodeTag(n)).join(" → ")}（按已有连线方向）`,
    `结果：串进 ${order.length} 个 · 原有内部线 ${originalInternal} 条全部保留 · 顺路 ${extras.length} 条 · 未动 ${skipped.length} 条`,
    "",
  ];
  if (extras.length) {
    sec.push("【整串一起穿过的旁线】");
    for (const ex of extras) sec.push(`  ${ex.type}  ${ex.from} → ${ex.to}`);
    sec.push("");
  }
  if (skipped.length) {
    sec.push("【旁线没动】");
    for (const s of skipped) sec.push(`  ${s.type ?? "?"}  ${s.from ?? "?"} → ${s.to ?? "?"}　${chainSkipWhy(s)}`);
    sec.push("");
  }
  sec.push("【插入前】", beforeText, "", "【插入后】", dumpText([origin, target, ...order], graph));
  const copied = publishReport(
    "串联插入",
    `${order.length} 个节点串进 ${nodeName(origin)} → ${nodeName(target)}`,
    sec,
  );
  toast(
    "success",
    `已串联插入 ${order.length} 个节点`,
    [
      bits.join("　·　"),
      copied ? "连线报告已复制到剪贴板" : "连线报告未能复制到剪贴板",
    ].join("　·　"),
    6000
  );
  return true;
}

function applyInsert(targets, link, g) {
  if (targets.length === 1) {
      insertNodeIntoLink(targets[0], link, { gx: g.x, gy: g.y });
      return;
    }
  const linkedChain = linkedChainOrder(targets);
  if (linkedChain) {
    insertLinkedChain(linkedChain, link, g);
    return;
  }



    const primSnap = { ...linkParts(link) };
    const primEnds = [
      app.graph.getNodeById(primSnap.origin_id),
      app.graph.getNodeById(primSnap.target_id),
    ];
    const beforeText = dumpText([...primEnds, ...targets], app.graph);
    const collected = [];
    const placed = [];
    let curLink = link;
    let exitLink = null;
    let done = 0;
    let autoSiblings = 0;
    let failedAt = null;


    beginChange();
    try {
      for (const n of targets) {
        lastInsertOutLinkId = null;
        lastInsertAutoCount = 0;
        const ok = insertNodeIntoLink(n, curLink, {
          gx: g.x,
          gy: g.y,
          silent: true,
          placeFrom: placed[placed.length - 1] ?? null,
          collect: collected,
        });
        if (!ok) {
          failedAt = n;
          break;
        }
        done++;
        placed.push(n);
        autoSiblings += lastInsertAutoCount;

        const next = lastInsertOutLinkId != null ? getLink(app.graph, lastInsertOutLinkId) : null;
        if (!next) break;
        curLink = next;
        exitLink = linkParts(next);
      }
    } finally {
      endChange();
    }

    if (!done) return;


    const plan = planChainExtras(placed, primSnap, exitLink, collected);

    const bits = [];
    if (autoSiblings) bits.push(`顺路接上 ${autoSiblings} 条线`);
    if (plan.items.length) bits.push(`另有 ${plan.items.length} 条兄弟线等你确认`);
    if (plan.skipped.length) bits.push(`${plan.skipped.length} 条没槽位 / 类型对不上，没接`);
    if (failedAt) bits.push(`${nodeName(failedAt)} 和后面那些留在原位`);

    const sec = [
      `主线：${nodeTag(primEnds[0])}.out[${primSnap.origin_slot}] → ${nodeTag(primEnds[1])}.in[${primSnap.target_slot}]`,
      `串联：${placed.map((n) => nodeTag(n)).join(" → ")}`,
      `结果：串进 ${done} / ${targets.length} · 顺路 ${autoSiblings} 条 · 待确认 ${plan.items.length} · 跳过 ${plan.skipped.length}`
        + (failedAt ? ` · 卡在 ${nodeTag(failedAt)}` : ""),
      "",
    ];
    if (plan.items.length) {
      sec.push("【等你确认的兄弟线】");
      for (const it of plan.items) sec.push(`  ${it.type}  ${it.from} → ${it.to}`);
      sec.push("");
    }
    if (plan.skipped.length) {
      sec.push("【跳过：新节点没有对应的空口】");
      for (const it of plan.skipped) {
        sec.push(`  ${it.type ?? "?"}  ${it.from ?? "?"} → ${it.to ?? "?"}`);
      }
      sec.push("");
    }
    sec.push("【插入前】", beforeText, "");
    sec.push("【插入后】", dumpText([...primEnds, ...placed], app.graph));
    const copied = publishReport(
      "串联插入",
      `${done} 个节点串进 ${nodeName(primEnds[0])} → ${nodeName(primEnds[1])}`,
      sec,
    );

    toast(
      failedAt ? "warn" : "success",
      failedAt ? `串联插入到 ${done} / ${targets.length} 个` : `已串联插入 ${done} 个节点`,
      [
        bits.join("　·　") || "已经串进这条线。",
        copied ? "连线报告已复制到剪贴板" : "连线报告未能复制到剪贴板",
      ].join("　·　"),
      failedAt ? 9000 : 6000
    );

    if (plan.items.length && dryRunDepth === 0) {
      const avoid = placed.map((n) => `「${nodeName(n)}」`).join(" → ");
      setTimeout(
        () =>
          askConnectExtras(placed[placed.length - 1], plan.items, {
            apply: applyChainExtras,
            avoidText: escapeHtml(avoid),
          }),
        80
      );
    }

}

const PREVIEW_SETTING = "NodeTools.PreviewBeforeApply";
const PLACEMENT_SETTING = "NodeTools.PreviewPlacement";
const PREVIEW_BAR_ID = "nri-preview";

let dryRunDepth = 0;
let previewGhost = null;
let previewHiddenIds = null;
let previewKeys = null;
let previewBarRect = null;

function L(zh, en) {
  return menuLang() === "zh" ? zh : en;
}

function previewSettingOn() {
  try {
    const v = app.ui?.settings?.getSettingValue?.(PREVIEW_SETTING);
    return v !== false;
  } catch (err) {
    return true;
  }
}

function setPreviewSetting(on) {
  try {
    app.ui?.settings?.setSettingValue?.(PREVIEW_SETTING, !!on);
  } catch (err) {
      }
  try {
    app.ui?.settings?.setSettingValue?.("NodeTools.PreviewBeforeApply", !!on);
  } catch (err) {
      }
}

function addPreviewSetting() {
  try {
    const s = app.ui?.settings;
    if (!s?.addSetting) return;
    s.addSetting({
      id: PREVIEW_SETTING,
      category: ["NodeTools", "预览", "插入前先预览连线"],
      name: "插入 / 替换前先预览连线",
      type: "boolean",
      defaultValue: true,
      tooltip: "点完插入/替换先只显示连线变化（半透明），点「确定」才真正改图。",
    });
  } catch (err) {
      }
}

function plainSlot(slot, forOutput) {
  const out = {};
  for (const k of Object.keys(slot ?? {})) out[k] = slot[k];
  out.name = slot?.name;
  out.type = slot?.type;
  out.dir = slot?.dir;
  out.shape = slot?.shape;
  if (forOutput) out.links = Array.isArray(slot?.links) ? slot.links.slice() : [];
  else out.link = slot?.link ?? null;
  return out;
}

function plainNode(real, graph) {
  const n = {
    id: real.id,
    type: real.type,
    title: real.title,
    pos: [real.pos[0], real.pos[1]],
    size: real.size ? [real.size[0], real.size[1]] : [200, 100],
    mode: real.mode ?? 0,
    selected: false,
    flags: {},
    graph,
    inputs: (real.inputs ?? []).map((x) => plainSlot(x, false)),
    outputs: (real.outputs ?? []).map((x) => plainSlot(x, true)),
  };
  n.getSlotPosition = function (i, isInput) {
    const idx = Number(i) || 0;
    const y = this.pos[1] + 30 + idx * 20;
    return isInput ? [this.pos[0], y] : [this.pos[0] + this.size[0], y];
  };
  n.getInputPos = function (i) {
    return this.getSlotPosition(i, true);
  };
  n.getOutputPos = function (i) {
    return this.getSlotPosition(i, false);
  };
  n.computeSize = function () {
    return [this.size[0], this.size[1]];
  };
  n.setSize = function (s2) {
    if (Array.isArray(s2)) this.size = [s2[0], s2[1]];
  };
  n.setDirtyCanvas = function () {};
  n.findInputSlot = function (name) {
    return (this.inputs ?? []).findIndex((x) => x.name === name);
  };
  n.findOutputSlot = function (name) {
    return (this.outputs ?? []).findIndex((x) => x.name === name);
  };
  n.connect = function (slot, target, targetSlot) {
    const out = this.outputs?.[slot];
    const inp = target?.inputs?.[targetSlot];
    if (!out || !inp || !target) return null;
    if (inp.link !== null && inp.link !== undefined) target.disconnectInput(targetSlot);
    const id = ++graph.state.lastLinkId;
    const link = {
      id,
      origin_id: this.id,
      origin_slot: slot,
      target_id: target.id,
      target_slot: targetSlot,
      type: inp.type || out.type,
      parentId: null,
    };
    graph.links.set(id, link);
    out.links = Array.isArray(out.links) ? out.links : [];
    out.links.push(id);
    inp.link = id;
    return link;
  };
  n.disconnectInput = function (slot) {
    const inp = this.inputs?.[slot];
    if (!inp || inp.link === null || inp.link === undefined) return;
    const id = inp.link;
    const link = graph.links.get(id);
    inp.link = null;
    if (!link) return;
    const src = graph.getNodeById(link.origin_id);
    const out = src?.outputs?.[link.origin_slot];
    if (out && Array.isArray(out.links)) out.links = out.links.filter((x) => x !== id);
    graph.links.delete(id);
  };
  n.disconnectOutput = function (slot) {
    const out = this.outputs?.[slot];
    if (!out) return;
    for (const id of [...(out.links ?? [])]) {
      const link = graph.links.get(id);
      if (!link) continue;
      const t = graph.getNodeById(link.target_id);
      if (t?.inputs?.[link.target_slot]) t.inputs[link.target_slot].link = null;
      graph.links.delete(id);
    }
    out.links = [];
  };
  n.clone = function () {
    const c = plainNode(this, graph);
    c.id = undefined;
    c.pos = [this.pos[0] + 30, this.pos[1] + 30];
    c.inputs = (this.inputs ?? []).map((x) => plainSlot(x, false));
    c.outputs = (this.outputs ?? []).map((x) => plainSlot(x, true));
    for (const inp of c.inputs) inp.link = null;
    for (const out of c.outputs) out.links = [];
    return c;
  };
  return n;
}

function buildShadowGraph(real) {
  if (!real || !real.links || !Array.isArray(real._nodes)) return null;
  let maxId = 0;
  for (const n of real._nodes) {
    const id = Number(n?.id);
    if (Number.isFinite(id) && id > maxId) maxId = id;
  }
  const graph = {
    id: "nri-preview-" + Math.random().toString(36).slice(2, 10),
    state: {
      lastLinkId: real.state?.lastLinkId ?? real.last_link_id ?? 0,
      lastNodeId: Math.max(maxId, Number(real.state?.lastNodeId) || 0, Number(real.last_node_id) || 0),
    },
    links: new Map(),
    reroutes: real.reroutes,
    _nodes: [],
    _nodesById: new Map(),
    config: real.config ?? {},
  };
  graph.rootGraph = graph;
  for (const n of real._nodes) {
    if (!n) continue;
    const c = plainNode(n, graph);
    graph._nodes.push(c);
    graph._nodesById.set(c.id, c);
  }
  eachLink(real, (l, key) => {
    if (!l) return;
    const id = key === undefined || key === null ? l.id : key;
    if (id === undefined || id === null) return;
    graph.links.set(id, {
      id: l.id,
      origin_id: l.origin_id,
      origin_slot: l.origin_slot,
      target_id: l.target_id,
      target_slot: l.target_slot,
      type: l.type,
      parentId: l.parentId ?? null,
    });
  });
  graph.getNodeById = function (id) {
    return id === null || id === undefined ? null : this._nodesById.get(id) ?? null;
  };
  graph.getLink = function (id) {
    return id === null || id === undefined ? null : this.links.get(id) ?? null;
  };
  graph.getNodeOnPos = function (x, y) {
    for (const n of this._nodes) {
      if (x >= n.pos[0] && x <= n.pos[0] + n.size[0] && y >= n.pos[1] && y <= n.pos[1] + n.size[1]) return n;
    }
    return null;
  };
  graph.add = function (n) {
    if (!n) return;
    let id = Number(n.id);
    if (!Number.isFinite(id) || id <= 0 || this._nodesById.has(n.id)) {
      this.state.lastNodeId++;
      while (this._nodesById.has(String(this.state.lastNodeId)) || this._nodesById.has(this.state.lastNodeId)) {
        this.state.lastNodeId++;
      }
      id = this.state.lastNodeId;
      n.id = String(id);
    }
    n.graph = this;
    this._nodes.push(n);
    this._nodesById.set(n.id, n);
    if (Number(id) > this.state.lastNodeId) this.state.lastNodeId = Number(id);
    return n;
  };
  graph.removeLink = function (id) {
    const link = this.links.get(id);
    if (!link) return;
    this.links.delete(id);
    const t = this.getNodeById(link.target_id);
    const inp = t?.inputs?.[link.target_slot];
    if (inp && inp.link === id) inp.link = null;
    const s2 = this.getNodeById(link.origin_id);
    const out = s2?.outputs?.[link.origin_slot];
    if (out && Array.isArray(out.links)) out.links = out.links.filter((x) => x !== id);
  };
  graph.setDirtyCanvas = function () {};
  graph.beforeChange = function () {};
  graph.afterChange = function () {};
  return graph;
}

function swapGraphPointer(shadow) {
  const prev = { canvasGraph: app.canvas?.graph ?? null, canvasOk: false };
  try {
    Object.defineProperty(app, "graph", { value: shadow, configurable: true, writable: true });
  } catch (err) {
    return null;
  }
  try {
    if (app.canvas) {
      app.canvas.graph = shadow;
      prev.canvasOk = true;
    }
  } catch (err) {
      }
  return prev;
}

function swapGraphPointerBack(prev) {
  if (!prev) return;
  try {
    delete app.graph;
  } catch (err) {
      }
  try {
    if (app.canvas && prev.canvasOk) app.canvas.graph = prev.canvasGraph;
  } catch (err) {
      }
}

function linkMapOf(graph) {
  const out = new Map();
  eachLink(graph, (l) => {
    if (l && l.id !== null && l.id !== undefined) out.set(l.id, l);
  });
  return out;
}

function ghostOfLink(link) {
  return {
    id: link.id,
    origin: link.origin_id,
    originSlot: link.origin_slot,
    target: link.target_id,
    targetSlot: link.target_slot,
    type: String(link.type ?? "*"),
  };
}

function dryRunWithGraph(fn) {
  const real = app.graph;
  const shadow = buildShadowGraph(real);
  if (!shadow) return null;
  const before = linkMapOf(shadow);
  const prev = swapGraphPointer(shadow);
  if (!prev) return null;
  dryRunDepth++;
  let ok = false;
  try {
    fn(shadow);
    ok = true;
  } catch (err) {
    console.warn(LOG, "预览：试跑出错，这次直接执行", err);
  } finally {
    dryRunDepth--;
    swapGraphPointerBack(prev);
  }
  if (!ok) return null;

  const after = linkMapOf(shadow);
  const add = [];
  const del = [];
  for (const [id, l] of after) if (!before.has(id)) add.push(ghostOfLink(l));
  for (const [id, l] of before) if (!after.has(id)) del.push(ghostOfLink(l));
  return { add, del };
}

function dryRunInsert(targets, link, g) {
  return dryRunWithGraph((sh) => {
    const cTargets = targets.map((n) => sh.getNodeById(n.id)).filter(Boolean);
    const cLink = getLink(sh, link.id);
    if (!cLink || cTargets.length !== targets.length) return;
    applyInsert(cTargets, cLink, g === undefined ? { x: 0, y: 0 } : g);
  });
}

function ghostLabel(gh) {
  const g = app.graph;
  const a = g?.getNodeById?.(gh.origin) ?? previewGhost?.ghostNodes?.[gh.origin];
  const b = g?.getNodeById?.(gh.target) ?? previewGhost?.ghostNodes?.[gh.target];
  return `${nodeName(a)} → ${nodeName(b)}`;
}

function placePreviewBarInitially(bar) {
    const w = bar.offsetWidth || 460;
  const h = bar.offsetHeight || 200;
  let left;
  let top;
  if (previewBarRect) {
    left = previewBarRect.left;
    top = previewBarRect.top;
  } else {
    left = Math.max(8, Math.round((window.innerWidth - w) / 2));
    top = Math.max(8, Math.round(window.innerHeight - h - 34));
  }
  bar.style.left = `${left}px`;
  bar.style.top = `${top}px`;
  bar.style.bottom = "auto";
  bar.style.transform = "none";
  previewBarRect = { left, top };
}

function makePreviewBarDraggable(bar) {
  const head = bar.querySelector("#nri-pv-drag");
  if (!head) return;
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let baseLeft = 0;
  let baseTop = 0;

  const onMove = (e) => {
    if (!dragging) return;
    const nx = baseLeft + (e.clientX - startX);
    const ny = baseTop + (e.clientY - startY);
    bar.style.left = `${Math.max(4, Math.min(window.innerWidth - 80, nx))}px`;
    bar.style.top = `${Math.max(4, Math.min(window.innerHeight - 60, ny))}px`;
    bar.style.bottom = "auto";
    bar.style.transform = "none";
    e.preventDefault();
  };
  const onUp = () => {
    if (!dragging) return;
    dragging = false;
    bar.classList.add("nri-pv-dragged");
    previewBarRect = {
      left: parseFloat(bar.style.left) || 0,
      top: parseFloat(bar.style.top) || 0,
    };
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
  };

  head.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (e.target.closest("button, input")) return;
    const r = bar.getBoundingClientRect();
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    baseLeft = r.left;
    baseTop = r.top;
    bar.style.left = `${r.left}px`;
    bar.style.top = `${r.top}px`;
    bar.style.bottom = "auto";
    bar.style.transform = "none";
    bar.classList.add("nri-pv-dragged");
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    e.preventDefault();
    e.stopPropagation();
  });
}

function placementMode() {
  try {
    const v = app.ui?.settings?.getSettingValue?.(PLACEMENT_SETTING);
    if (v === "preview" || v === "default") return v;
  } catch (err) {
      }
  return "default";
}

function setPlacementMode(mode) {
  const v = mode === "preview" ? "preview" : "default";
  try {
    app.ui?.settings?.setSettingValue?.(PLACEMENT_SETTING, v);
  } catch (err) {
      }
  return v;
}

function addPlacementSetting() {
  try {
    const s = app.ui?.settings;
    if (!s?.addSetting) return;
    s.addSetting({
      id: PLACEMENT_SETTING,
      category: ["NodeTools", "预览", "确定后的节点位置"],
      name: "确定后，新节点的位置由谁决定",
      type: "combo",
      options: [
        { text: "默认位置（插件算）", value: "default" },
        { text: "预览图位置（用我拖的）", value: "preview" },
      ],
      defaultValue: "default",
      tooltip: "默认位置：确定后插件把节点摆到它算好的地方；预览图位置：保留你在预览时拖到的位置。",
    });
  } catch (err) {
      }
}

function showPreviewBar(plan, apply) {
  closePreviewBar();
  ensureStyle();
        previewGhost = { add: plan.add, del: plan.del, gapRefId: plan.gapRefId ?? null, ghostNodes: plan.ghostNodes ?? null };
  previewHiddenIds = new Set(plan.del.map((gh) => gh.id));
  for (const gh of plan.del) gh.color = originalLinkColor(gh);

  const added = plan.add.length;
  const removed = plan.del.length;
  const rows = [];
  for (const gh of plan.add) rows.push(`<div class="nri-pv-row"><span class="nri-pv-tag add">+</span><span class="nri-pv-ty">${escapeHtml(gh.type)}</span><span class="nri-pv-path">${escapeHtml(ghostLabel(gh))}</span></div>`);
  for (const gh of plan.del) rows.push(`<div class="nri-pv-row"><span class="nri-pv-tag del">−</span><span class="nri-pv-ty">${escapeHtml(gh.type)}</span><span class="nri-pv-path">${escapeHtml(ghostLabel(gh))}</span></div>`);
  const shown = rows.slice(0, 8);
  const more = rows.length - shown.length;

  const bar = document.createElement("div");
  bar.id = PREVIEW_BAR_ID;
  bar.innerHTML = `
    <div class="nri-pv-head" id="nri-pv-drag">${L("预览：连线变化", "Preview: link changes")}<span class="nri-pv-grip">⣿</span></div>
    <div class="nri-pv-sub">${L(`新增 ${added} 条　·　断开 ${removed} 条　·　节点位置还没动`, `${added} new · ${removed} removed · node positions unchanged`)}</div>
    <div class="nri-pv-seg" id="nri-pv-seg">
      <button type="button" data-place="default" class="${placementMode() === "default" ? "on" : ""}">${L("默认位置", "Auto place")}</button>
      <button type="button" data-place="preview" class="${placementMode() === "preview" ? "on" : ""}">${L("预览图位置", "Keep my position")}</button>
    </div>
    <div class="nri-pv-list">${shown.join("")}${more > 0 ? `<div class="nri-pv-more">${L(`还有 ${more} 条`, `${more} more`)}</div>` : ""}</div>
    <div class="nri-pv-foot">
      <span class="nri-pv-sp"></span>
      <button class="nri-btn" id="nri-pv-cancel">${L("取消", "Cancel")} <span class="nri-key">Esc</span></button>
      <button class="nri-btn pri" id="nri-pv-ok">${L("确定", "Apply")} <span class="nri-key">Enter</span></button>
    </div>
  `;
  document.body.appendChild(bar);
  placePreviewBarInitially(bar);
  makePreviewBarDraggable(bar);

  bar.querySelectorAll("#nri-pv-seg button").forEach((btn) => {
    btn.addEventListener("click", () => {
      setPlacementMode(btn.dataset.place);
      bar.querySelectorAll("#nri-pv-seg button").forEach((b2) => {
        b2.classList.toggle("on", b2.dataset.place === btn.dataset.place);
      });
    });
  });

  const done = (run) => {
    const runIt = run;
    closePreviewBar();
    if (runIt) runIt();
  };

  bar.querySelector("#nri-pv-ok").addEventListener("click", () => {
    done(() => apply());
  });
  bar.querySelector("#nri-pv-cancel").addEventListener("click", () => {
    done(null);
    toast("info", L("已取消，图没有改动", "Cancelled — nothing changed"), null, 2000);
  });

  const onKey = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      done(null);
    } else if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      done(() => apply());
    }
  };
  previewKeys = onKey;
  window.addEventListener("keydown", onKey, true);
  app.canvas?.setDirty?.(true, true);
}

function originalLinkColor(gh) {
  const canvas = app.canvas;
  const link = getLink(app.graph, gh.id);
  const byType = canvas?.constructor?.link_type_colors;
  const tryType = (t) => (byType && (byType[t] || byType[String(t).toLowerCase()])) || null;
  return (
    (link && link.color) ||
    tryType(gh.type) ||
    (link && tryType(link.type)) ||
    canvas?.default_link_color ||
    "#999999"
  );
}

function withHiddenPreviewLinks(graph, fn) {
  const real = app.graph === graph ? graph?.links : null;
  if (!previewHiddenIds || !previewHiddenIds.size || !real || typeof real.get !== "function") return fn();
  const hidden = previewHiddenIds;
  let hiddenCount = 0;
  for (const id of hidden) if (real.get(id) !== undefined) hiddenCount++;
  if (!hiddenCount) return fn();
  const keep = (k) => !hidden.has(k) && !hidden.has(Number(k));
  const filterIter = (it) => {
    const arr = [];
    for (const entry of it) {
      const k = Array.isArray(entry) ? entry[0] : entry;
      if (keep(k)) arr.push(entry);
    }
    return arr[Symbol.iterator]();
  };
  const view = new Proxy(real, {
    get(target, p) {
      switch (p) {
        case "get":
          return (k) => (keep(k) ? target.get(k) : undefined);
        case "has":
          return (k) => keep(k) && target.has(k);
        case "size":
          return target.size - hiddenCount;
        case "keys":
        case "values":
        case "entries":
        case Symbol.iterator:
          return () => filterIter(target[p]());
        case "forEach":
          return (cb, thisArg) => {
            for (const [k, v] of target) if (keep(k)) cb.call(thisArg, v, k, view);
          };
        default: {
          const v = target[p];
          return typeof v === "function" ? v.bind(target) : v;
        }
      }
    },
    ownKeys(target) {
            return Reflect.ownKeys(target).filter((k) => {
        if (typeof k !== "string" || keep(k)) return true;
        const d = Reflect.getOwnPropertyDescriptor(target, k);
        return !d || d.configurable === false;
      });
    },
    getOwnPropertyDescriptor(target, k) {
      const d = Reflect.getOwnPropertyDescriptor(target, k);
      if (d && d.configurable && typeof k === "string" && !keep(k)) d.enumerable = false;
      return d;
    },
  });
  graph.links = view;
  try {
    return fn();
  } finally {
    graph.links = real;
  }
}

function closePreviewBar() {
  if (previewKeys) {
    try {
      window.removeEventListener("keydown", previewKeys, true);
    } catch (err) {
          }
    previewKeys = null;
  }
  document.getElementById(PREVIEW_BAR_ID)?.remove();
  previewHiddenIds = null;
  previewGhost = null;
  app.canvas?.setDirty?.(true, true);
}

function runInsert(targets, link, g) {
  if (!previewSettingOn()) {
    applyInsert(targets, link, g);
    return;
  }
  const plan = dryRunInsert(targets, link, g);
  if (!plan || (!plan.add.length && !plan.del.length)) {
    applyInsert(targets, link, g);
    return;
  }
  plan.linkId = link.id;
  plan.targetIds = (targets ?? []).map((n) => n.id);
  showPreviewBar(plan, () => {
    if (!getLink(app.graph, link.id)) {
      toast("warn", "这条线已经不在了", "预览作废，没有改动。", 4000);
      return;
    }
    const kept = captureKeptPositions(plan);
    applyInsert(targets, link, g);
    restoreKeptPositions(kept);
  });
}

function captureKeptPositions(plan) {
  if (placementMode() !== "preview") return null;
  const g = app.graph;
  const out = [];
  for (const id of plan?.targetIds ?? []) {
    const n = g?.getNodeById?.(id);
    if (!n?.pos) continue;
    out.push({ id, pos: [n.pos[0], n.pos[1]] });
  }
  return out.length ? out : null;
}

function restoreKeptPositions(list) {
  if (!list || !list.length) return;
  const g = app.graph;
  for (const rec of list) {
    const n = g?.getNodeById?.(rec.id);
    if (!n?.pos) continue;
    n.pos[0] = rec.pos[0];
    n.pos[1] = rec.pos[1];
    n.setDirtyCanvas?.(true, true);
  }
  g?.setDirtyCanvas?.(true, true);
  app.canvas?.setDirty?.(true, true);
}

function resolveCollidingEndpoints(items, scale) {
  const COLLIDE_SCREEN_PX = 6; 
  const NUDGE_SCREEN_PX = 5; 
  const collideDist = COLLIDE_SCREEN_PX / scale;
  const nudgeDist = NUDGE_SCREEN_PX / scale;
  const groups = new Map();
  for (const it of items) {
    const key = `${it.which}:${it.nodeId}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(it);
  }
  for (const list of groups.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        if (a.slot === b.slot) continue; 
        const dx = a.point[0] - b.point[0];
        const dy = a.point[1] - b.point[1];
        if (Math.hypot(dx, dy) >= collideDist) continue;
        a.point[1] -= nudgeDist / 2;
        b.point[1] += nudgeDist / 2;
      }
    }
  }
}

function drawPreviewGhosts(canvas, ctx) {
  if (!previewGhost || !ctx) return;
  const graph = canvas?.graph;
  if (!graph) return;
  const scale = markScaleOf(canvas);
  const gapRef = previewGhost.gapRefId != null ? graph.getNodeById?.(previewGhost.gapRefId) : null;

      const entries = [];
  const allGhosts = [
    ...previewGhost.del.map((gh) => ({ gh, isAdd: false })),
    ...previewGhost.add.map((gh) => ({ gh, isAdd: true })),
  ];
  for (const { gh, isAdd } of allGhosts) {
    const a = graph.getNodeById?.(gh.origin) ?? previewGhost?.ghostNodes?.[gh.origin];
    const b = graph.getNodeById?.(gh.target) ?? previewGhost?.ghostNodes?.[gh.target];
    if (!a || !b) continue;
            const s = gh.originSlot >= 0 ? estimateSlotPos(a, gh.originSlot, false, gapRef) : null;
    const t = gh.targetSlot >= 0 ? estimateSlotPos(b, gh.targetSlot, true, gapRef) : null;
    if (!s || !t) continue;
    entries.push({ gh, isAdd, s, t });
  }

  const originPoints = entries.map((e) => ({ which: "origin", nodeId: e.gh.origin, slot: e.gh.originSlot, point: e.s }));
  const targetPoints = entries.map((e) => ({ which: "target", nodeId: e.gh.target, slot: e.gh.targetSlot, point: e.t }));
  resolveCollidingEndpoints([...originPoints, ...targetPoints], scale);

  ctx.save();
  try {
    applyMarkTransform(canvas, ctx);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
        for (const e of entries) {
      const { s, t, isAdd, gh } = e;
      const dist = Math.hypot(t[0] - s[0], t[1] - s[1]);
      const off = Math.max(30, dist * 0.25);
      ctx.beginPath();
      ctx.moveTo(s[0], s[1]);
      ctx.bezierCurveTo(s[0] + off, s[1], t[0] - off, t[1], t[0], t[1]);
      if (isAdd) {
        ctx.setLineDash([]);
        ctx.strokeStyle = "rgba(124,252,154,0.62)";
        ctx.lineWidth = 3 / scale;
        ctx.stroke();
        continue;
      }
            ctx.setLineDash([7 / scale, 6 / scale]);
      ctx.strokeStyle = gh.color || "rgba(255,120,120,0.85)";
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 1.8 / scale;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
  } finally {
    ctx.restore();
  }
}
let newMenuApiUsed = false;


const MENU_I18N = {
  zh: { insert: "插入到连线", sep: "从连线中分离", cut: "断开连线", mark: "高亮这条线", unmark: "取消高亮", clear: "清除全部高亮", markPort: "高亮这个端口的所有连线", unmarkPort: "取消这个端口的所有高亮", markAllIn: "高亮所有输入端连线", unmarkAllIn: "取消所有输入端高亮", markAllOut: "高亮所有输出端连线", unmarkAllOut: "取消所有输出端高亮", chainTrace: "追踪这条线", chainUntrace: "取消追踪", chainClear: "清除追踪链路" },
  en: { insert: "Insert into link", sep: "Detach from link", cut: "Disconnect link", mark: "Highlight this link", unmark: "Remove highlight", clear: "Clear all highlights", markPort: "Highlight all links on this port", unmarkPort: "Remove highlight from this port's links", markAllIn: "Highlight all input links", unmarkAllIn: "Remove highlight from all input links", markAllOut: "Highlight all output links", unmarkAllOut: "Remove highlight from all output links", chainTrace: "Trace this link's chain", chainUntrace: "Remove from traced chain", chainClear: "Clear traced chain" },
};

function menuLang() {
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

function menuText() {
  return MENU_I18N[menuLang()].insert;
}

function sepText() {
  return MENU_I18N[menuLang()].sep;
}

function cutText() {
  return MENU_I18N[menuLang()].cut;
}

function markText() {
  return MENU_I18N[menuLang()].mark;
}

function unmarkText() {
  return MENU_I18N[menuLang()].unmark;
}

function clearMarkText() {
  return MENU_I18N[menuLang()].clear;
}

function chainTraceText() {
  return MENU_I18N[menuLang()].chainTrace;
}

function chainUntraceText() {
  return MENU_I18N[menuLang()].chainUntrace;
}

function chainClearText() {
  return MENU_I18N[menuLang()].chainClear;
}

function markPortText(n) {
  return `${MENU_I18N[menuLang()].markPort}（${n}）`;
}

function unmarkPortText(n) {
  return `${MENU_I18N[menuLang()].unmarkPort}（${n}）`;
}

function markAllInText(n) {
  return `${MENU_I18N[menuLang()].markAllIn}（${n}）`;
}

function unmarkAllInText(n) {
  return `${MENU_I18N[menuLang()].unmarkAllIn}（${n}）`;
}

function markAllOutText(n) {
  return `${MENU_I18N[menuLang()].markAllOut}（${n}）`;
}

function unmarkAllOutText(n) {
  return `${MENU_I18N[menuLang()].unmarkAllOut}（${n}）`;
}


const EN_TEXT = {

  "左键点一下要插入的那条线": "Left-click the link to insert into",
  "左键点另一个节点，立即替换": "Left-click another node to replace it",
  "插入：": "Insert: ",
  "串联插入：": "Chained insert: ",
  "已选：": "Selected: ",
  "取消：": "Cancel: ",
  "右键 / 点空白": "right-click / click empty canvas",
  "　·　兄弟线会整组一起串": "　·　sibling links are chained as a group",
  "　·　多个节点将按从左到右串成一条链": "　·　multiple nodes are chained left to right",


  "选中后再右键它。": "Select it, then right-click.",
  "连线报告已复制到剪贴板": "Wiring report copied to clipboard",
  "连线报告未能复制到剪贴板": "Wiring report could not be copied to clipboard",
  "连线情况未能复制到剪贴板": "Wiring status could not be copied to clipboard",
  "找不到画布": "Canvas not found",
  "图没有改动。": "Graph unchanged.",


  "这条线已经不在了": "This link no longer exists",
  "断开连线失败": "Disconnect failed",
  "详情见控制台（F12）。": "See the console (F12) for details.",
  "断开连线": "Disconnect link",


  "先选中要插入的节点": "Select the node to insert first",
  "无法进入插入模式。": "Cannot enter insert mode.",
  "这条线接不到两端节点": "This link does not reach both of its nodes",
  "可能指向子图的输入 / 输出，或连线已经失效，暂不支持插入。":
    "It may point at a subgraph port, or the link is stale. Inserting is not supported here.",
  "不能插在自己所在的那条线上": "Cannot insert into a link that touches this node",
  "换一个节点或者换一条线。": "Pick another node, or another link.",
  "不能把这串节点插进它自己的连线": "Cannot insert this chain into its own link",
  "请点选区之外的一条线。": "Pick a link outside the selection.",
  "这串节点接不上这条线": "This chain cannot be inserted into this link",
  "整串插入失败": "Chain insert failed",
  "整串一起穿过的旁线": "Sibling links routed through the whole chain",
  "旁线没动": "Sibling links left unchanged",
  "上游没接上，已还原原来的连线": "Upstream failed — the original link was restored",
  "这条线的类型可能不被这个节点接受。": "This node may not accept this link type.",
  "下游没接上": "Downstream not connected",
  "为了不破坏别的连线，这次没有插入。": "Nothing was inserted, to keep other links intact.",
  "插入失败": "Insert failed",
  "这里不是线": "This is not a link",
  "点在线上，或点下游节点的输入口。": "Click a link, or a downstream node's input.",
  "已退出插入": "Insert cancelled",
  "已经串进这条线。": "Chained into this link.",
  "剩下那几条先按原样留着，需要的话手动补一下。":
    "The rest were left as they were — patch them by hand if needed.",


  "先选中要分离的节点": "Select the node to detach first",
  "它身上没有任何连线。": "It has no links at all.",
  "这些节点都没有连线": "None of these nodes has links",
  "选中的节点本来就是独立的。": "The selected nodes are already standalone.",
  "一个都没分离": "Nothing was detached",
  "那几条的下游现在是断的，麻烦手动补一下。":
    "Their downstream is disconnected now — please patch them by hand.",


  "先选中要被替换的节点": "Select the node to be replaced first",
  "无法进入替换模式。": "Cannot enter replace mode.",
  "不能自己替换自己": "A node cannot replace itself",
  "请选中另外两个节点。": "Select two different nodes.",
  "不能自己换自己": "A node cannot be swapped with itself",
  "请选两个不同的节点。": "Pick two different nodes.",
  "只互换了位置": "Only the positions were swapped",
  "替换完成，但部分连线没接上": "Replaced, but some links were not connected",
  "替换失败": "Replace failed",
  "串联完成，但部分连线没接上": "Chained, but some links were not connected",
  "串联替换失败": "Chain replace failed",
  "这批节点都没连线": "None of these nodes has links",
  "没有线可以接管。要么点一个有连线的节点让它串成链，要么先框选要换掉的那批（它们得是有连线的）。":
    "There are no links to take over. Click a node that has links so the chain forms there, or select the nodes to replace first (they must have links).",
  "没有线可以接管": "No links to take over",
  "这批节点没有对外的连线": "These nodes have no links to the outside",
  "它们只和彼此连着，合并后没有线可接。图没有改动。":
    "They only connect to each other, so there is nothing to reconnect after merging. Graph unchanged.",
  "合并完成，但部分连线没接上": "Merged, but some links were not connected",
  "合并替换失败": "Merge replace failed",
  "这两个节点不是一前一后": "These two nodes are not in a single chain",
  "这两个节点都没有连线": "Neither node has links",
  "没有上下游可以对调，只换了位置也没什么意义。图没有改动。":
    "There is nothing upstream or downstream to swap — moving them would achieve nothing. Graph unchanged.",
  "口子对不上，没有可以对调的线": "Ports do not match — nothing to swap",
  "顺序换了，但有线没接上": "Order swapped, but some links were not connected",
  "顺序已对调": "Order swapped",
  "交换顺序失败": "Swap failed",
  "批量替换未全部成功": "Batch replace did not fully succeed",
  "其余为克隆副本，参数与原型一致": "The rest are clones with identical settings",


  "【插入前】": "【Before insert】",
  "【插入后】": "【After insert】",
  "【分离前】": "【Before detach】",
  "【分离后】": "【After detach】",
  "【替换前】": "【Before replace】",
  "【替换后】": "【After replace】",
  "【交换前】": "【Before swap】",
  "【交换后】": "【After swap】",
  "【顺路一起接上】": "【Also connected】",
  "【往上找料补的空口】": "【Empty ports filled from upstream】",
  "【改接到新节点后面的下游】": "【Downstream rerouted to the new node】",
  "【没能接出去】": "【Could not be connected】",
  "【新节点仍然空着的口】": "【Ports still empty on the new node】",
  "【跳过：新节点没有对应的空口】": "【Skipped: no matching port on the new node】",
  "【等你确认的兄弟线】": "【Sibling links awaiting confirmation】",
  "【整串一起穿过的旁线】": "【Sibling links routed through the whole chain】",
  "【旁线没动】": "【Sibling links left unchanged】",
  "【直连回去的线】": "【Links reconnected directly】",


  "插入": "Insert",
  "串联插入": "Chained insert",
  "分离": "Detach",
  "替换": "Replace",
  "合并替换": "Merge replace",
  "交换顺序": "Swap order",
  "无": "none",
  "(节点不存在)": "(node not found)",


  "不用（Esc）": "No (Esc)",
  "一起接上（Enter）": "Connect them (Enter)",
  "第一项": "first option",
  "取消": "cancel",
  "两个节点都有连线，往哪边接？": "Both nodes have links — which way?",
  "用「{B}」替换「{A}」": "Replace 「{A}」 with 「{B}」",
  "用「{A}」替换「{B}」": "Replace 「{B}」 with 「{A}」",
  "{A}（{NA} 根线）全交给 {B}（{NB} 根线），{A} 留在画布上":
    "{A} ({NA} links) hands everything to {B} ({NB} links); {A} stays on the canvas",
  "{B}（{NB} 根线）全交给 {A}（{NA} 根线），{B} 留在画布上":
    "{B} ({NB} links) hands everything to {A} ({NA} links); {B} stays on the canvas",
  "选中的 {N} 个节点，怎么换？": "Selected {N} nodes — how to replace them?",
  "合并成一个 · 用「{X}」顶掉这 {N} 个": "Merge into one · 「{X}」 replaces all {N}",
  "分别替换 · 每个都换成同款": "Replace separately · each becomes its own copy",
};

const EN_RULES = [

  [/^已插入 (.+)$/, "Inserted $1"],
  [/^已断开 (.+)$/, "Disconnected $1"],
  [/^已清除 (\d+) 处高亮$/, "Cleared $1 highlights"],
  [/^已一起接上 1 条线$/, "Connected 1 link"],
  [/^已一起接上 (\d+) 条线$/, "Connected $1 links"],
  [/^接上了 (\d+) \/ (\d+) 条$/, "Connected $1 / $2 links"],
  [/^已串联插入 (\d+) 个节点$/, "Inserted $1 nodes as a chain"],
  [/^串联插入到 (\d+) \/ (\d+) 个$/, "Chained $1 / $2 nodes"],
  [/^(.+) 没有空的输入口$/, "$1 has no free input port"],
  [/^(.+) 没有空的输出口$/, "$1 has no free output port"],
  [/^这串节点没有用同类型的已有连线把 (.+) 接上$/, "This chain has no existing link of the same type connected to $1"],
  [/^(.+)。图没有改动。$/, "$1. Graph unchanged."],
  [/^(.+)。图已经还原。$/, "$1. Graph restored."],
  [/^原有的内部连线保持不动$/, "Existing links inside the chain were left untouched"],
  [/^(\d+) 条旁线没动$/, "$1 sibling links left unchanged"],
  [/^(.+) 接不上这条线的上游$/, "$1 has no port for the upstream side"],
  [/^(.+) 接不上这条线的下游$/, "$1 has no port for the downstream side"],
  [/^(.+) 的类型对不上这条线$/, "$1 has no matching port type for this link"],
  [/^(.+) 的 (.+) 位已经被占用$/, "Port $2 of $1 is already in use"],
  [/^它没有能接收 (.+) 类型的输入位。$/, "It has no input port that accepts $1."],
  [/^它没有能输出 (.+) 类型的输出位。$/, "It has no output port that provides $1."],
  [/^已把 (.+) 接到 (.+)，剩下的请手动补一根线。$/, "Connected $1 to $2 — wire the rest by hand."],


  [/^已把 (.+) 从连线中分离$/, "Detached $1"],
  [/^已把 (.+) 摘下来$/, "Detached $1"],
  [/^已分离 (\d+) 个节点$/, "Detached $1 nodes"],
  [/^(\d+) 个节点已摘下$/, "$1 nodes detached"],
  [/^(\d+) 条线直连回去$/, "$1 links reconnected"],
  [/^(\d+) 条没接回$/, "$1 not reconnected"],
  [/^(\d+) 个跳过（本来就没线）$/, "$1 skipped (no links)"],
  [/^(\d+) 个跳过（接不回去）$/, "$1 skipped (cannot reconnect)"],
  [/^(.+) 本来就是独立的$/, "$1 is already standalone"],
  [/^(.+) 已分离，但有 (\d+) 条没接回去$/, "$1 detached, but $2 links were not reconnected"],
  [/^(.+) 没法干净地分离$/, "$1 cannot be detached cleanly"],
  [/^(.+) 找不到同类型的上游接回去，拆掉会断线，所以这次没动。$/,
    "No matching upstream for $1 — detaching would break the chain, so nothing was changed."],
  [/^(\d+) 条线直连回去了，节点留在画布上$/, "$1 links reconnected directly; the node stays on the canvas"],
  [/^(\d+) 条线已断开，节点还在画布上。$/, "$1 links removed; the node stays on the canvas."],
  [/^(.+) 的 (.+) 找不到同类型上游。$/, "No matching upstream for $2 of $1."],


  [/^已用 (.+) 替换$/, "Replaced with $1"],
  [/^已替换 (\d+) 个节点$/, "Replaced $1 nodes"],
  [/^已用 1 个节点合并顶替 (\d+) 个$/, "Merged $1 nodes into one"],
  [/^已把 (\d+) 个节点串成一条链，顶替 (.+)$/, "Chained $1 nodes, replacing $2"],
  [/^已串成 (\d+) 个节点的链，但有 (\d+) 类线没接$/, "Chained $1 nodes, but $2 link types were left unconnected"],
  [/^没接上 (\d+) 条$/, "$1 not connected"],
  [/^补连 (\d+) 条空口（(.+)）$/, "Filled $1 empty ports ($2)"],
  [/^断开(?:了)? (\d+) 条没下游的悬空线（(.+)）$/, "Removed $1 dangling links ($2)"],
  [/^(\d+) 处为近似匹配，请复核$/, "$1 approximate matches — please double-check"],
  [/^整类留在旧节点：(.+)$/, "Left on the old node: $1"],
  [/^跨过：(.+)$/, "Bypassed: $1"],
  [/^成功 (\d+) 个，失败 (\d+) 个$/, "$1 succeeded, $2 failed"],
  [/^(.+) 和 (.+) 之间没有上下游通路，交换顺序没有意义。图没有改动。$/,
    "$1 and $2 have no path between them; swapping would mean nothing. Graph unchanged."],
  [/^(.+) 身上没有连线。$/, "$1 has no links."],


  [/^覆盖了替换者原有 (\d+) 条输入线$/, "Overwrote $1 input links of the replacement"],
  [/^(.+) 改成了上游直连下游（旧节点不在这条线上了）$/,
    "$1 now runs straight from upstream to downstream (the old node is off this link)"],
  [/^没动的：(.+)$/, "Left untouched: $1"],
  [/^下游补连 (\d+) 条（(.+)）$/, "Filled $1 downstream ports ($2)"],
  [/^改接 (\d+) 条到新节点（(.+)，原先直接绕过它的）$/,
    "Rerouted $1 links to the new node ($2, they used to bypass it)"],
  [/^(.+) 出口还没接下游，要手动接$/, "$1 outputs have no downstream — connect them by hand"],
  [/^旧节点已保留，位置互换完成$/, "Old node kept, positions swapped"],
  [/^两边都没有连线，只互换了位置$/, "Neither had links — only the positions were swapped"],
  [/^补连 (\d+) 条（(.+)）$/, "Filled $1 ports ($2)"],
  [/^留在原节点：(.+)$/, "Left on the old node: $1"],
  [/^没能摆正：(.+)$/, "Not rearranged: $1"],
  [/^对调 (\d+) 类（(.+)）：上游 (\d+) 条$/, "Swapped $1 link types ($2): $3 upstream"],
  [/^下游 (\d+) 条$/, "$1 downstream"],
  [/^顺路接上 (\d+) 条线$/, "Also connected $1 links along the way"],
  [/^另有 (\d+) 条兄弟线等你确认$/, "$1 sibling links waiting for your confirmation"],
  [/^另有 (\d+) 条等你确认$/, "$1 more waiting for your confirmation"],
  [/^(\d+) 条接不上$/, "$1 could not be connected"],
  [/^补上 (\d+) 个空口（(.+)）$/, "Filled $1 empty ports ($2)"],
  [/^改接 (\d+) 条下游$/, "Rerouted $1 downstream links"],
  [/^(\d+) 条没槽位 \/ 类型对不上，没接$/, "$1 had no port or a wrong type — not connected"],
  [/^(.+) 和后面那些留在原位$/, "$1 and the ones after it stayed in place"],


  [/^没动的类型：无$/, "Types left untouched: none"],
  [/^断开的悬空线：无$/, "Dangling links removed: none"],
  [/^摆正的跳过类型：无$/, "Skipped types that were rearranged: none"],
  [/^分离：(.+)　断开 (\d+) 条$/, "Detach: $1 — $2 links removed"],
  [/^直连回去 (\d+) 条$/, "$1 reconnected directly"],
  [/^失败 (\d+) 条$/, "$1 failed"],
  [/^(.+) 插进 (.+) → (.+) 之间$/, "$1 inserted between $2 → $3"],
  [/^(\d+) 个节点串进 (.+) → (.+)$/, "$1 nodes chained into $2 → $3"],
  [/^(.+)　（原来 (.+) 在前）$/, "$1　(originally $2 came first)"],
  [/^对调的类型：(.+)$/, "Swapped types: $1"],
  [/^结果：上游 (\d+) 条$/, "Result: $1 upstream"],
  [/^没动的类型：(.+)$/, "Types left untouched: $1"],
  [/^摆正的跳过类型：(.+)$/, "Skipped types that were rearranged: $1"],
  [/^摆正了跳过类型：(.+)$/, "Rearranged skipped types: $1"],
  [/^断开的悬空线：(.+)$/, "Dangling links removed: $1"],
  [/^(  out .+) 已失效$/, "$1 (stale)"],


  [/^还有 1 条线可以顺路穿过去$/, "1 more link could be routed through"],
  [/^还有 (\d+) 条线可以顺路穿过去$/, "There are $1 more links that could be routed through"],
  [
    /^接上之后这几条线会多绕一道 (.+)，原来的图不会断。$/,
    "If connected, these links would detour through $1 — nothing else in the graph breaks.",
  ],
  [/^接上了 (\d+) \/ (\d+) 条$/, "Connected $1 of $2"],
];


function trBlock(text) {
  if (menuLang() === "zh") return text;
  return String(text ?? "")
    .split("\n")
    .map((line) => tr(line))
    .join("\n");
}

function tr(text) {
  if (menuLang() === "zh") return text;

  const s = String(text ?? "");
  if (!s) return s;

  if (Object.prototype.hasOwnProperty.call(EN_TEXT, s)) return EN_TEXT[s];


  if (s.includes("·")) {
    const segs = s.split(/\s*·\s*/);
    if (segs.length > 1) return segs.map((x) => tr(x)).join(" · ");
  }

  for (const [re, to] of EN_RULES) {

    if (re.test(s)) return s.replace(re, to).replace(/、/g, ", ");
  }
  return s;
}

const ANCHOR_RE = /刷新节点|重新加载节点|Reload\s*Node|Refresh\s*Node/i;

const MARK_ALL_RE = [
  /高亮所有输入端连线/,
  /取消所有输入端高亮/,
  /高亮所有输出端连线/,
  /取消所有输出端高亮/,
  /Highlight all input links/i,
  /Remove highlight from all input links/i,
  /Highlight all output links/i,
  /Remove highlight from all output links/i,
];

function entryText(el) {
  return (el?.textContent ?? "").replace(/\s+/g, " ").trim();
}


function currentMenuRoot(text) {
  const roots = [...document.querySelectorAll(".litecontextmenu")];
  let hit = null;
  for (const root of roots) {
    const entries = [...root.querySelectorAll(".litemenu-entry")];
    if (entries.some((el) => entryText(el).includes(text))) hit = root;
  }
  return hit;
}


function moveNearAnchor() {
  const label = menuText();
  const sepLabel = sepText();
  const root = currentMenuRoot(label);
  if (!root) return false;

  const entries = [...root.querySelectorAll(".litemenu-entry")];
  const ours = entries.find((el) => entryText(el).includes(label));
  if (!ours) return true;

  const parent = ours.parentElement;
  if (!parent) return true;

  const sep = entries.find(
    (el) => el !== ours && entryText(el).includes(sepLabel) && el.parentElement === parent
  );

  const anchor = [...parent.children].find(
    (el) =>
      el !== ours &&
      el !== sep &&
      !el.classList.contains("separator") &&
      ANCHOR_RE.test(entryText(el))
  );

    const isMarkAllEntry = (el) => {
    const t = entryText(el);
    return MARK_ALL_RE.some((re) => re.test(t));
  };
  const markEntries = entries.filter((el) => el !== ours && el !== sep && isMarkAllEntry(el));

  try {
    if (anchor) {
      parent.insertBefore(ours, anchor.nextElementSibling);
      if (sep) parent.insertBefore(sep, ours.nextElementSibling);
    } else {
      parent.insertBefore(ours, parent.firstElementChild);
      if (sep) parent.insertBefore(sep, ours.nextElementSibling);
    }

        if (markEntries.length) {
      let cursor = sep && sep.parentElement === parent ? sep : ours;
      for (const el of markEntries) {
        parent.insertBefore(el, cursor.nextElementSibling);
        cursor = el;
      }
    }
  } catch (err) {
    console.warn(LOG, "调整菜单项位置失败", err);
  }
  return true;
}

function scheduleMenuReposition() {
  let tries = 0;
  const tick = () => {
    if (moveNearAnchor() || ++tries > 120) return;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}


function contextNodesOf(contextNode) {
  const sel = selectedNodes();
  const selIds = new Set(sel.map((n) => n.id));

  if (contextNode && !selIds.has(contextNode.id)) return [contextNode];

  const list = sel.length ? sel : contextNode ? [contextNode] : [];
  return list
    .slice()
    .sort((a, b) => (a?.pos?.[0] ?? 0) - (b?.pos?.[0] ?? 0));
}

function buildMenuItem(contextNode) {
  const nodes = contextNodesOf(contextNode);
  const many = nodes.length > 1;

  let content = `➕ ${menuText()}…`;
  if (many) {
    content +=
      menuLang() === "zh" ? `（${nodes.length} 个串联）` : ` (${nodes.length} in a chain)`;
  }

  return {
    content,
    callback: () => {
      if (!nodes.length) {
        toast("info", "先选中要插入的节点", "选中后再右键它。", 5000);
        return;
      }
      arm(nodes);
    },
  };
}

function buildSeparateItem(contextNode) {
  const nodes = contextNodesOf(contextNode);
  const many = nodes.length > 1;

  let content = `✂ ${sepText()}`;
  if (many) {
    content += menuLang() === "zh" ? `（${nodes.length} 个）` : ` (${nodes.length} nodes)`;
  }

  return {
    content,
    callback: () => {
      if (!nodes.length) {
        toast("info", "先选中要分离的节点", "选中后再右键它。", 5000);
        return;
      }
      separateNodes(nodes);
    },
  };
}


function allLinkIdsOfNode(node, isInput) {
  const slots = (isInput ? node?.inputs : node?.outputs) ?? [];
  const seen = new Set();
  const ids = [];
  for (let i = 0; i < slots.length; i++) {
    for (const id of linkIdsOfSlot(node, isInput, i)) {
      if (seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

function buildMarkAllPortsItem(contextNode, isInput) {
  if (!contextNode) return null;
  const graph = app.canvas?.graph ?? app.graph;
  const ids = allLinkIdsOfNode(contextNode, isInput);
  const links = ids.map((id) => getLink(graph, id)).filter(Boolean);
  if (!links.length) return null;

  const allOn = links.every((l) => isLinkMarked(graph, l));
  const text = allOn
    ? isInput
      ? unmarkAllInText(links.length)
      : unmarkAllOutText(links.length)
    : isInput
      ? markAllInText(links.length)
      : markAllOutText(links.length);

  return {
    content: `🖇️ ${text}`,
        type: allOn ? "ltMarkAllIn_on" : "ltMarkAllIn_off",
    callback: () => {
      for (const l of links) setLinkMark(graph, l.id, !allOn);
    },
  };
}



function copyWiringDump() {
  const g = app.graph;
  const nodes = (g?._nodes ?? []).slice().sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  if (!nodes.length) {
    toast("info", "画布上还没有节点", null, 3200);
    return "";
  }

  const header = [
    `ComfyUI-NodeInserter v${VERSION} — 连线情况`,
    `${nodes.length} 个节点`,
  ];


  const muted = nodes.filter((n) => (n.mode ?? 0) !== 0);
  if (muted.length) {
    header.push(
      `含 ${muted.length} 个非正常节点：`
        + muted.map((n) => `${nodeTag(n)}${nodeModeTag(n)}`).join(" · "),
    );
  }
  header.push("");

  const text = [...header, dumpText(nodes, g)].join("\n");
  lastReport = text;

  let copied = false;
  try {
    const nav = globalThis.navigator;
    if (nav?.clipboard?.writeText) {
      nav.clipboard.writeText(text).then(() => {}, () => {});
      copied = true;
    }
  } catch (err) {

  }

  toast(
    "success",
    copied ? "连线情况已复制到剪贴板" : "连线情况未能复制到剪贴板",
    `${nodes.length} 个节点`,
    3600,
  );
  return text;
}


function patchLegacyMenu() {
  let proto = null;
  try {
    proto = app.canvas?.constructor?.prototype ?? LG()?.LGraphCanvas?.prototype ?? null;
  } catch (err) {
    proto = null;
  }
  if (!proto || typeof proto.getNodeMenuOptions !== "function") return false;
  if (proto.__nriPatched) return true;

  const original = proto.getNodeMenuOptions;
  proto.getNodeMenuOptions = function (node) {
    const options = original.apply(this, arguments) || [];
    if (!newMenuApiUsed && node) {
      options.push(null);
      options.push(buildMenuItem(node));
      options.push(buildSeparateItem(node));
      scheduleMenuReposition();
    }
    return options;
  };
  proto.__nriPatched = true;
  return true;
}



function liveLG() {
  try {
    return globalThis.__COMFY_LITEGRAPH_INSTANCE__ || LG();
  } catch (err) {
    return LG();
  }
}

function presentationStore() {
  try {
    return piniaOf()?._s?.get?.("linkPresentation") ?? null;
  } catch (err) {
    return null;
  }
}

function linkIsHidden(graph, link) {
  const store = presentationStore();
  if (!store?.getPresentation || !graph || !link) return false;
  try {
    const scope = {
      rootGraphId: graph.rootGraph?.id ?? graph.id,
      owningGraphId: graph.id,
    };
    return store.getPresentation(scope, link.id)?.hidden === true;
  } catch (err) {
    return false;
  }
}

function rerouteNear(graph, x, y, r) {
  const store = graph?.reroutes;
  if (!store) return false;
  const list = typeof store.values === "function" ? [...store.values()] : Object.values(store);
  return list.some((rr) => rr?.pos && Math.hypot(x - rr.pos[0], y - rr.pos[1]) <= r);
}

function linkUnderPointer(canvas, e) {
  const graph = canvas?.graph;
  if (!graph || !e) return null;
  const x = e.canvasX;
  const y = e.canvasY;
  if (!isFinite(x) || !isFinite(y)) return null;

  const L = liveLG();
  if (canvas.links_render_mode === (L?.HIDDEN_LINK ?? -1)) return null;

  const scale = canvas.ds?.scale || 1;
  if (rerouteNear(graph, x, y, 12 / scale)) return null;

  const link = findLinkAt(x, y, Math.max(5, 13 / scale), graph);
  if (!link || linkIsHidden(graph, link)) return null;
  return link;
}

function menuLinkOf(graph, segment, presentationLink) {
  if (!graph) return null;
  if (segment && segment.id != null && getLink(graph, segment.id) === segment) return segment;
  if (presentationLink && presentationLink.id != null) return getLink(graph, presentationLink.id);
  const ids = segment?.linkIds;
  if (ids && typeof ids.values === "function" && ids.size === 1) {
    return getLink(graph, ids.values().next().value);
  }
  return null;
}

function disconnectLink(graph, linkId) {
  const g = graph ?? app.canvas?.graph ?? app.graph;
  const link = getLink(g, linkId);
  if (!g || !link) {
    toast("warn", "这条线已经不在了", null, 3000);
    return false;
  }

  const a = g.getNodeById?.(link.origin_id);
  const b = g.getNodeById?.(link.target_id);
  const from = `${nodeTag(a)}.out[${link.origin_slot}]`;
  const to = `${nodeTag(b)}.in[${link.target_slot}]`;
  const type = String(link.type ?? "*");

  let ok = false;
  beginChange();
  try {
    if (typeof g.removeLink === "function") g.removeLink(link.id);
    else b?.disconnectInput?.(link.target_slot);
    ok = !getLink(g, link.id);
  } catch (err) {
    console.error(LOG, "断开连线出错", err);
  } finally {
    endChange();
  }

  g.setDirtyCanvas?.(true, true);
  app.canvas?.setDirty?.(true, true);

  if (!ok) {
    toast("error", "断开连线失败", "详情见控制台（F12）。", 6000);
    return false;
  }

  dropMarksForLink(g, link.id);

  lastReport = `ComfyUI-NodeInserter v${VERSION} — ${tr("断开连线")}\n${from} → ${to}  (${type})`;
  toast("success", `已断开 ${nodeName(a)} → ${nodeName(b)}`, null, 2600);
  return true;
}

function buildCutItem(graph, link) {
  const id = link.id;
  return {
    content: `✂ ${cutText()}`,
    callback: () => {
      disconnectLink(graph, id);
    },
  };
}

const MARK_LIMIT = 60;
const MARK_COLOR = "rgba(34,224,255,";

function markHueOf(seq) {
  return ((Number(seq) || 0) * 137.508) % 360;
}

function markColorOf(seq, alpha) {
  const a = alpha === undefined || alpha === null ? 1 : alpha;
  return `hsla(${markHueOf(seq).toFixed(1)}, 88%, 62%, ${a})`;
}

const marks = [];
let markSeq = 0;
let markProbe = null;
let warnedMarkDraw = false;

const chainLinks = new Set();
let chainScopeKey = "";

let chainDashInterval = null;
let chainDashPhase = 0;

function startChainDashLoop() {
  if (chainDashInterval) return;
  chainDashInterval = setInterval(() => {
    if (!chainLinks.size) {
      clearInterval(chainDashInterval);
      chainDashInterval = null;
      return;
    }
    chainDashPhase = (chainDashPhase + 1.1) % 10000;
    app.canvas?.setDirty?.(true, true);
  }, 50);
}

function clearChain() {
    const n = chainLinks.size;
    chainLinks.clear();
    chainScopeKey = "";
  app.canvas?.setDirty?.(true, true);
  if (n > 0) toast("success", `已清除 ${n} 条追踪链路`, null, 2200);
  return n;
}

function chainScopeOf(graph) {
    const sc = graphScopeOfGraph(graph);
    return `${sc.rootId}\u0001${sc.graphId}`;
}

function isLinkChained(link, graph) {
    if (!link) return false;
    try {
        const g = graph ?? app.canvas?.graph ?? app.graph;
        if (chainScopeOf(g) !== chainScopeKey) return false;
    } catch (err) {
        void 0;
    }
    return chainLinks.has(link.id);
}

function chainTypeMatches(a, b) {
    return compatible(a ?? "*", b ?? "*");
}

function linkTraceType(graph, link) {
    if (!link) return "*";
    const raw = String(link.type ?? "");
    if (raw && raw !== "*") return raw;
    for (const end of [
        [link.origin_id, link.origin_slot, false],
        [link.target_id, link.target_slot, true],
    ]) {
        try {
            const node = graph?.getNodeById?.(end[0]);
            const slot = end[2] ? node?.inputs?.[end[1]] : node?.outputs?.[end[1]];
            const type = String(slot?.type ?? "");
            if (type && type !== "*") return type;
        } catch (err) {
            void 0;
        }
    }
    return raw || "*";
}

function chainLaneKey(slot) {
    if (!slot) return "";
    const names = [slot.name, slot.localized_name, slot.label].filter((x) => typeof x === "string" && x.trim());
    if (!names.length) return "";
    for (const n of names) {
        const t = n.toLowerCase();
        if (/(^|[^a-z])(positive|pos)([^a-z]|$)/.test(t) || t.includes("正面") || t.includes("正向")) return "positive";
        if (/(^|[^a-z])(negative|neg)([^a-z]|$)/.test(t) || t.includes("负面") || t.includes("反向")) return "negative";
    }
    let s = names[0].toLowerCase().trim();
    s = s.replace(/^(upstream|downstream|prev|next)_/, "");
    s = s.replace(/_/g, " ").trim();
    return s;
}

function computeChainFrom(graph, startLink) {
    if (!graph || !startLink) return [];
    const byId = new Map();
    try {
        if (graph.links && typeof graph.links.values === "function") {
            for (const link of graph.links.values()) {
                if (!link) continue;
                if (link.id === undefined || link.id === null) continue;
                byId.set(link.id, link);
            }
        }
    } catch (err) {
        void 0;
    }
    if (!byId.has(startLink.id)) byId.set(startLink.id, startLink);
    const readLink = (id) => {
        const cached = byId.get(id);
        if (cached) return cached;
        const found = getLink(graph, id);
        if (found) byId.set(id, found);
        return found;
    };
    const selected = new Set([startLink.id]);
    const type = linkTraceType(graph, startLink);
    const walk = (up) => {
        const seen = new Set([startLink.id]);
        const queue = [startLink];
        while (queue.length) {
            const current = queue.shift();
            const node = graph?.getNodeById?.(up ? current.origin_id : current.target_id);
            if (!node) continue;
            const anchorSlot = up
                ? node.outputs?.[current.origin_slot]
                : node.inputs?.[current.target_slot];
            const lane = chainLaneKey(anchorSlot);
            const slots = (up ? node.inputs : node.outputs) || [];
            const found = [];
            for (let i = 0; i < slots.length; i++) {
                for (const id of linkIdsOfSlot(node, up, i)) {
                    if (id === null || id === undefined || seen.has(id)) continue;
                    const candidate = readLink(id);
                    if (!candidate) continue;
                    const candidateType = linkTraceType(graph, candidate);
                    if (!chainTypeMatches(type, candidateType)) continue;
                    if (up && String(candidate.target_id) !== String(node.id)) continue;
                    if (!up && String(candidate.origin_id) !== String(node.id)) continue;
                    found.push({ id, candidate, lane: chainLaneKey(slots[i]) });
                }
            }
            let picked = found;
            if (lane) {
                const same = found.filter((x) => x.lane === lane);
                if (same.length) picked = same;
            }
            for (const { id, candidate } of picked) {
                if (seen.has(id)) continue;
                seen.add(id);
                selected.add(id);
                queue.push(candidate);
            }
        }
    };
    walk(true);
    walk(false);
    return [...selected];
}

function setChainFrom(graph, startLink) {
    const ids = computeChainFrom(graph, startLink);
    chainLinks.clear();
    for (const id of ids) chainLinks.add(id);
    try {
        chainScopeKey = chainScopeOf(graph);
    } catch (err) {
        chainScopeKey = "";
    }
    app.canvas?.setDirty?.(true, true);
    if (ids.length) startChainDashLoop();
    return ids.length;
}

function graphScopeOfGraph(graph) {
  const root = graph?.rootGraph ?? graph;
  return {
    rootId: String(root?.id ?? ""),
    graphId: String(graph?.id ?? ""),
  };
}

function linkSignature(link) {
  return `${link?.origin_id},${link?.origin_slot},${link?.target_id},${link?.target_slot}`;
}

function markKeyOf(graph, linkId) {
  const sc = graphScopeOfGraph(graph);
  return `${sc.rootId}\u0001${sc.graphId}\u0001${linkId}`;
}

function markIndexOf(graph, linkId) {
  const key = markKeyOf(graph, linkId);
  return marks.findIndex((m) => m.key === key);
}

function isLinkMarked(graph, link) {
  if (!graph || !link) return false;
  const i = markIndexOf(graph, link.id);
  if (i < 0) return false;
  return marks[i].sig === linkSignature(link);
}

function markEntriesFor(graph) {
  if (!graph || !marks.length) return [];
  const sc = graphScopeOfGraph(graph);
  const out = [];
  for (let i = marks.length - 1; i >= 0; i--) {
    const m = marks[i];
    if (m.rootId !== sc.rootId || m.graphId !== sc.graphId) continue;
    const link = getLink(graph, m.id);
    if (!link || linkSignature(link) !== m.sig) {
      marks.splice(i, 1);
      continue;
    }
    out.push({ link, mark: m });
  }
  out.reverse();
  return out;
}

function markCount() {
  return marks.length;
}

function setLinkMark(graph, linkId, on) {
  const g = graph ?? app.canvas?.graph ?? app.graph;
  const link = getLink(g, linkId);
  if (!g || !link) {
    toast("warn", "这条线已经不在了", null, 3000);
    return false;
  }
  const key = markKeyOf(g, link.id);
  const i = marks.findIndex((m) => m.key === key);
  const want = on !== false;
  if (want) {
    if (i < 0) {
      const sc = graphScopeOfGraph(g);
      marks.push({
        key,
        rootId: sc.rootId,
        graphId: sc.graphId,
        id: link.id,
        sig: linkSignature(link),
        seq: ++markSeq,
      });
      if (marks.length > MARK_LIMIT) {
                                const sc2 = graphScopeOfGraph(g);
        const sameScopeIdx = marks.findIndex((m) => m.rootId === sc2.rootId && m.graphId === sc2.graphId);
        if (sameScopeIdx >= 0) marks.splice(sameScopeIdx, 1);
        else marks.shift();
      }
    }
  } else if (i >= 0) {
    marks.splice(i, 1);
  }
  app.canvas?.setDirty?.(true, true);
  return true;
}

function toggleLinkMark(graph, link) {
  if (!link) return false;
  return setLinkMark(graph, link.id, !isLinkMarked(graph, link));
}

function dropMarksForLink(graph, linkId) {
  const sc = graphScopeOfGraph(graph);
  for (let i = marks.length - 1; i >= 0; i--) {
    const m = marks[i];
    if (m.id === linkId && m.rootId === sc.rootId && m.graphId === sc.graphId) {
      marks.splice(i, 1);
    }
  }
  if (markProbe && markProbe.id === linkId) markProbe = null;
}

function clearMarks() {
  const n = marks.length;
  marks.length = 0;
  markProbe = null;
  app.canvas?.setDirty?.(true, true);
  if (n > 0) toast("success", `已清除 ${n} 处高亮`, null, 2200);
  return n;
}

function setProbeMark(link) {
  const cnv = app.canvas;
  if (!cnv) return;
  const g = cnv.graph ?? app.graph;
  const key = link && g ? markKeyOf(g, link.id) : null;
  if ((markProbe?.key ?? null) === key) return;
  markProbe = null;
  if (link && g) {
    const sc = graphScopeOfGraph(g);
    markProbe = {
      key,
      rootId: sc.rootId,
      graphId: sc.graphId,
      id: link.id,
      sig: linkSignature(link),
    };
  }
  try {
    cnv.setDirty?.(true, true);
  } catch (err) {
      }
}

function probeLinkFor(graph) {
  const m = markProbe;
  if (!m || !graph) return null;
  const sc = graphScopeOfGraph(graph);
  if (m.rootId !== sc.rootId || m.graphId !== sc.graphId) return null;
  const link = getLink(graph, m.id);
  if (!link || linkSignature(link) !== m.sig) {
    markProbe = null;
    return null;
  }
  return link;
}

function markScaleOf(canvas) {
  const s = canvas?.ds?.scale;
  return s && isFinite(s) && s > 0 ? s : 1;
}

function applyMarkTransform(canvas, ctx) {
  if (typeof canvas?.ds?.toCanvasContext === "function") {
    canvas.ds.toCanvasContext(ctx);
    return;
  }
  const s = markScaleOf(canvas);
  const dpr = canvas?.dpr || 1;
  const off = canvas?.ds?.offset || [0, 0];
  ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * off[0] * s, dpr * off[1] * s);
}

function markPolylineOf(graph, link) {
  const variants = linkVariants(graph, link);
  if (!variants.length) return null;
  const classic = variants.find((v) => v.kind === "splineClassic");
  const pts = (classic || variants[0]).pts;
  return pts && pts.length >= 2 ? pts : null;
}

function polylineMidpoint(pts) {
  if (!pts || pts.length < 2) return null;
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  if (!(total > 0)) return null;
  let left = total / 2;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (left <= d) {
      const t = d > 0 ? left / d : 0;
      return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
    }
    left -= d;
  }
  return pts[pts.length - 1];
}

function strokeMarkRings(ctx, graph, link, scale, alpha, color) {
  const a = graph.getNodeById?.(link.origin_id);
  const b = graph.getNodeById?.(link.target_id);
  if (!a || !b) return;
  const anchors = [];
  if (link.origin_slot >= 0) anchors.push(slotPos(a, link.origin_slot, false));
  if (link.target_slot >= 0) anchors.push(slotPos(b, link.target_slot, true));
  for (const p of anchors) {
    if (!p || !isFinite(p[0]) || !isFinite(p[1])) continue;
    ctx.beginPath();
    ctx.arc(p[0], p[1], 9 / scale, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(2,16,22,${0.45 * alpha})`;
    ctx.lineWidth = 4.6 / scale;
    ctx.stroke();
    ctx.strokeStyle = color || `${MARK_COLOR}${0.95 * alpha})`;
    ctx.lineWidth = 2.2 / scale;
    ctx.stroke();
  }
}

function bezierAtDistance(curve, wantDist) {
  const SEG = 96;
  let prev = bezierPointAt(curve, 0);
  let acc = 0;
  for (let i = 1; i <= SEG; i++) {
    const u = i / SEG;
    const cur = bezierPointAt(curve, u);
    const d = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
    if (acc + d >= wantDist) {
      const need = wantDist - acc;
      const k = d > 0 ? need / d : 0;
      const px = prev[0] + (cur[0] - prev[0]) * k;
      const py = prev[1] + (cur[1] - prev[1]) * k;
      return { point: [px, py], dir: [cur[0] - prev[0], cur[1] - prev[1]] };
    }
    acc += d;
    prev = cur;
  }
    const a = bezierPointAt(curve, 0);
  const b = bezierPointAt(curve, 1);
  return { point: a, dir: [b[0] - a[0], b[1] - a[1]] };
}

function circumcircle(a, b, c) {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (!(Math.abs(d) > 1e-9)) return null;
  const a2 = a[0] * a[0] + a[1] * a[1];
  const b2 = b[0] * b[0] + b[1] * b[1];
  const c2 = c[0] * c[0] + c[1] * c[1];
  const ux = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d;
  const uy = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d;
  return { c: [ux, uy], r: Math.hypot(a[0] - ux, a[1] - uy) };
}

function strokeMarkArrow(canvas, ctx, graph, link, scale, alpha, color) {
  const curve = markCurveOf(canvas, graph, link);
  if (!curve) return;

  const len = Math.hypot(curve[3][0] - curve[0][0], curve[3][1] - curve[0][1]);
  const shown = Math.max(6 / scale, Math.min(len * 0.22, 26 / scale));
  const at = bezierAtDistance(curve, shown);
  if (!at) return;
  let dx = at.dir[0];
  let dy = at.dir[1];
  let l = Math.hypot(dx, dy);
  if (!(l > 0)) return;
  dx /= l;
  dy /= l;

  const tipLen = 10 / scale;
  const halfW = 6.4 / scale;
  const tip = [at.point[0] + dx * tipLen * 0.55, at.point[1] + dy * tipLen * 0.55];
  const base = [at.point[0] - dx * tipLen * 0.45, at.point[1] - dy * tipLen * 0.45];
  const nx = -dy;
  const ny = dx;
  const wingA = [base[0] + nx * halfW, base[1] + ny * halfW];
  const wingB = [base[0] - nx * halfW, base[1] - ny * halfW];

  const fill = color || `${MARK_COLOR}${0.95 * alpha})`;

    const drawArc = (p0, pm, p1) => {
    const cc = circumcircle(p0, pm, p1);
    if (!cc || !isFinite(cc.r) || cc.r <= 0) return;
    const a0 = Math.atan2(p0[1] - cc.c[1], p0[0] - cc.c[0]);
    const am = Math.atan2(pm[1] - cc.c[1], pm[0] - cc.c[0]);
    const a1 = Math.atan2(p1[1] - cc.c[1], p1[0] - cc.c[0]);
        const norm = (x) => {
      while (x < 0) x += Math.PI * 2;
      while (x >= Math.PI * 2) x -= Math.PI * 2;
      return x;
    };
    const cw = norm(a1 - a0);
    const passesCw = norm(am - a0) <= cw + 1e-6;
    ctx.beginPath();
    ctx.arc(cc.c[0], cc.c[1], cc.r, a0, a1, !passesCw);
    ctx.strokeStyle = fill;
    ctx.lineWidth = 2.4 / scale;
    ctx.stroke();
  };

    drawArc(wingA, tip, base);
  drawArc(base, tip, wingB);
}

function hasCustomLinkRenderer(canvas) {
  try {
    return !!canvas && Object.prototype.hasOwnProperty.call(canvas, "drawConnections");
  } catch (err) {
    return false;
  }
}

function markCurveOf(canvas, graph, link) {
  if (!hasCustomLinkRenderer(canvas)) return null;
  const a = graph?.getNodeById?.(link?.origin_id);
  const b = graph?.getNodeById?.(link?.target_id);
  if (!a || !b) return null;
  const s = link.origin_slot >= 0 ? slotPos(a, link.origin_slot, false) : null;
  const t = link.target_slot >= 0 ? slotPos(b, link.target_slot, true) : null;
  if (!s || !t || !isFinite(s[0]) || !isFinite(s[1]) || !isFinite(t[0]) || !isFinite(t[1])) {
    return null;
  }
  const dist = Math.hypot(t[0] - s[0], t[1] - s[1]);
  const off = Math.max(30, dist * 0.25);
  return [s, [s[0] + off, s[1]], [t[0] - off, t[1]], t];
}

function bezierPointAt(p, u) {
  const v = 1 - u;
  const a = v * v * v;
  const b = 3 * v * v * u;
  const c = 3 * v * u * u;
  const d = u * u * u;
  return [
    a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0],
    a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1],
  ];
}


const TRACE_ID = "__ntLinkTrace";

function traceStore(canvas) {
  if (!canvas) return null;
  let store = canvas[TRACE_ID];
  if (!store) {
    store = { map: new Map(), recording: false, hooked: false, keySig: "", stamp: 0 };
    try {
      Object.defineProperty(canvas, TRACE_ID, { value: store, configurable: true });
    } catch (err) {
      return null;
    }
  }
  return store;
}

function traceKeyOf(x, y) {
  return `${Math.round(x / 4)},${Math.round(y / 4)}`;
}

function traceTargetsOf(canvas, graph) {
  const list = markEntriesFor(graph);
  const probe = probeLinkFor(graph);
  const wanted = [];
  for (const item of list) wanted.push({ link: item.link, mark: item.mark });
  if (probe) wanted.push({ link: probe, mark: null });
  if (!wanted.length) return null;

    const starts = [];
  const pairs = [];
  for (const w of wanted) {
    const l = w.link;
    const a = graph.getNodeById?.(l.origin_id);
    const b = graph.getNodeById?.(l.target_id);
    if (!a || !b) continue;
    const s = l.origin_slot >= 0 ? slotPos(a, l.origin_slot, false) : null;
    const t = l.target_slot >= 0 ? slotPos(b, l.target_slot, true) : null;
    if (!s || !t) continue;
    starts.push(s);
    pairs.push({ link: l, ks: traceKeyOf(s[0], s[1]), kt: traceKeyOf(t[0], t[1]), start: s, end: t });
  }
  if (!pairs.length) return null;
  return { starts, pairs, wanted };
}

function traceMatchOf(trace, hit) {
  let best = null;
  let bestD = Infinity;
  for (const p of trace) {
    const ds = Math.hypot(hit.sx - p.start[0], hit.sy - p.start[1]);
    const de = Math.hypot(hit.ex - p.end[0], hit.ey - p.end[1]);
    const d = ds + de;
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
    if (best && bestD <= 24) return best;
  return null;
}

function nearAnyOutlet(store, x, y) {
  const starts = store?.targets?.starts;
  if (!starts || !starts.length) return false;
  for (let i = 0; i < starts.length; i++) {
    const p = starts[i];
    const dx = x - p[0];
    const dy = y - p[1];
    if (dx * dx + dy * dy <= 256) return true; 
  }
  return false;
}

function installTraceHook(canvas) {
  const store = traceStore(canvas);
  if (!store || store.hooked) return store;
  const ctxs = [canvas.ctx, canvas.bgctx].filter((c) => c && typeof c.beginPath === "function");
  if (!ctxs.length) return null;

  for (const ctx of ctxs) {
    const oBegin = ctx.beginPath;
    const oMove = ctx.moveTo;
    const oLine = ctx.lineTo;
    const oBez = ctx.bezierCurveTo;
    const oQuad = ctx.quadraticCurveTo;
    const oStroke = ctx.stroke;

                        const state = { on: false, want: false, ops: null, sx: 0, sy: 0 };

    ctx.beginPath = function () {
      if (state.on) {
        state.ops = null;
        state.want = false;
        state.hasStart = false;
      }
      return oBegin.apply(ctx, arguments);
    };
    ctx.moveTo = function (x, y) {
      if (state.on) {
        state.sx = x;
        state.sy = y;
        state.hasStart = true;
        state.want = nearAnyOutlet(store, x, y);
        state.ops = state.want ? [[1, x, y]] : null;
      }
      return oMove.apply(ctx, arguments);
    };
    ctx.lineTo = function (x, y) {
      if (state.on && state.want && state.ops) state.ops.push([2, x, y]);
      return oLine.apply(ctx, arguments);
    };
    ctx.bezierCurveTo = function (a, b, c, d, e, f) {
      if (state.on && state.want && state.ops) state.ops.push([3, a, b, c, d, e, f]);
      return oBez.apply(ctx, arguments);
    };
    ctx.quadraticCurveTo = function (a, b, c, d) {
      if (state.on && state.want && state.ops) state.ops.push([4, a, b, c, d]);
      return oQuad.apply(ctx, arguments);
    };
    ctx.stroke = function () {
      if (state.on && state.want && state.ops && state.ops.length >= 2) {
        try {
          const hit = {
            ops: state.ops,
            sx: state.sx,
            sy: state.sy,
            ex: lastPointOf(state.ops)[0],
            ey: lastPointOf(state.ops)[1],
          };
          if (store.onStroke) store.onStroke(hit);
        } catch (err) {
                  }
      }
      if (state.on) {
        state.ops = null;
        state.want = false;
      }
      return oStroke.apply(ctx, arguments);
    };

    store.ctxStates = store.ctxStates || [];
    store.ctxStates.push(state);
  }

  store.hooked = true;
  return store;
}

function lastPointOf(ops) {
  for (let i = ops.length - 1; i >= 0; i--) {
    const o = ops[i];
    if (o[0] === 1 || o[0] === 2) return [o[1], o[2]];
    if (o[0] === 3) return [o[5], o[6]];
    if (o[0] === 4) return [o[3], o[4]];
  }
  return [0, 0];
}

function withTrace(canvas, fn) {
    const store0 = traceStore(canvas);
  const t0 = store0?.targets;
  if (!t0 || !t0.pairs || !t0.pairs.length) return fn();

  const store = installTraceHook(canvas);
  if (!store) return fn();
  const states = store.ctxStates || [];
  if (!states.length) return fn();

  const targets = store.targets;
  for (const st of states) {
    st.on = true;
    st.ops = null;
  }

  const collected = new Map();
  store.onStroke = (hit) => {
    if (!targets) return;
        if (!nearAnyOutlet(store, hit.sx, hit.sy)) return;
    const p = traceMatchOf(targets.pairs, hit);
    if (!p) return;
        const prev = collected.get(p.link.id);
    if (!prev || hit.ops.length > prev.length) collected.set(p.link.id, hit.ops);
  };

  try {
    return fn();
  } finally {
    for (const st of states) {
      st.on = false;
      st.ops = null;
    }
    store.onStroke = null;
                        if (collected.size > 0) {
      store.map = collected;
      store.stamp = (store.stamp || 0) + 1;
    } else if (!store.map) {
      store.map = collected;
    }
  }
}

function tracedPathOf(canvas, link) {
  const store = canvas?.[TRACE_ID];
  if (!store || !store.map) return null;
  return store.map.get(link.id) || null;
}

function replayTraced(ctx, ops) {
  if (!ops || ops.length < 2) return false;
  ctx.beginPath();
  for (const o of ops) {
    if (o[0] === 1) ctx.moveTo(o[1], o[2]);
    else if (o[0] === 2) ctx.lineTo(o[1], o[2]);
    else if (o[0] === 3) ctx.bezierCurveTo(o[1], o[2], o[3], o[4], o[5], o[6]);
    else if (o[0] === 4) ctx.quadraticCurveTo(o[1], o[2], o[3], o[4]);
  }
  return true;
}

function markMidpointOf(canvas, graph, link) {
  const curve = markCurveOf(canvas, graph, link);
  if (curve) return bezierPointAt(curve, 0.5);
  return polylineMidpoint(markPolylineOf(graph, link));
}

function strokeMarkBand(canvas, ctx, graph, link, scale, alpha, color) {
    const traced = tracedPathOf(canvas, link);
  if (traced && replayTraced(ctx, traced)) {
      } else {
    const curve = markCurveOf(canvas, graph, link);
    ctx.beginPath();
    if (curve) {
      ctx.moveTo(curve[0][0], curve[0][1]);
      ctx.bezierCurveTo(curve[1][0], curve[1][1], curve[2][0], curve[2][1], curve[3][0], curve[3][1]);
    } else {
      const pts = markPolylineOf(graph, link);
      if (!pts) return;
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    }
  }
    const main = color || `${MARK_COLOR}${0.5 * alpha})`;
  ctx.strokeStyle = `rgba(3,20,26,${0.34 * alpha})`;
  ctx.lineWidth = 10 / scale;
  ctx.stroke();
  ctx.strokeStyle = main;
  ctx.lineWidth = 6.6 / scale;
  ctx.stroke();
  ctx.strokeStyle = `rgba(235,252,255,${0.72 * alpha})`;
  ctx.lineWidth = 1.6 / scale;
  ctx.stroke();
  strokeMarkRings(ctx, graph, link, scale, alpha, color);
        }

function drawMarkLayer(canvas, ctx) {
  const graph = canvas?.graph;
  if (!graph || !ctx) return;
  const list = markEntriesFor(graph);
  const probe = probeLinkFor(graph);
  if (!list.length && !probe) return;
  const scale = markScaleOf(canvas);
  ctx.save();
  try {
    applyMarkTransform(canvas, ctx);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const item of list) {
      strokeMarkBand(canvas, ctx, graph, item.link, scale, 1, markColorOf(item.mark?.seq, 0.5));
    }
        if (probe) strokeMarkBand(canvas, ctx, graph, probe, scale, 0.75);
  } finally {
    ctx.restore();
  }
}

const CHAIN_COLOR = "#FF8A1E";

function drawChainLayer(canvas, ctx) {
  const graph = canvas?.graph;
  if (!graph || !ctx || !chainLinks.size) return;
  if (chainScopeOf(graph) !== chainScopeKey) return;
  const scale = markScaleOf(canvas);
  ctx.save();
  try {
    applyMarkTransform(canvas, ctx);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const linkId of chainLinks) {
      const link = getLink(graph, linkId);
      if (!link) continue;
      strokeMarkBand(canvas, ctx, graph, link, scale, 1, CHAIN_COLOR);
      const curve = markCurveOf(canvas, graph, link) || null;
      const pts = curve ? null : markPolylineOf(graph, link);
      ctx.beginPath();
      if (curve) {
        ctx.moveTo(curve[0][0], curve[0][1]);
        ctx.bezierCurveTo(curve[1][0], curve[1][1], curve[2][0], curve[2][1], curve[3][0], curve[3][1]);
      } else if (pts && pts.length >= 2) {
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      } else {
        continue;
      }
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.lineWidth = 2.2 / scale;
      ctx.setLineDash([10 / scale, 8 / scale]);
      ctx.lineDashOffset = -chainDashPhase;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  } finally {
    ctx.restore();
  }
}

function drawMarkChips(canvas, ctx) {
  const graph = canvas?.graph;
  if (!graph || !ctx) return;
  const list = markEntriesFor(graph);
  if (!list.length) return;
  const scale = markScaleOf(canvas);
  ctx.save();
  try {
    applyMarkTransform(canvas, ctx);
    for (let i = 0; i < list.length; i++) {
      const mid = markMidpointOf(canvas, graph, list[i].link);
      if (!mid) continue;
      const seq = list[i].mark?.seq;
      ctx.beginPath();
      ctx.arc(mid[0], mid[1], 10 / scale, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(5,28,36,0.94)";
      ctx.fill();
      ctx.strokeStyle = markColorOf(seq, 0.95);
      ctx.lineWidth = 2 / scale;
      ctx.stroke();
      if (scale >= 0.3) {
        ctx.fillStyle = markColorOf(seq, 0.98);
        ctx.font = `700 ${11 / scale}px system-ui, "Microsoft YaHei", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(i + 1), mid[0], mid[1]);
      }
    }
  } finally {
    ctx.restore();
  }
}

function warnMarkDraw(err) {
  if (warnedMarkDraw) return;
  warnedMarkDraw = true;
  console.warn(LOG, "高亮标注绘制出错（不影响插件其它功能）", err);
}

function patchMarkRender() {
  let proto = null;
  try {
    proto = app.canvas?.constructor?.prototype ?? LG()?.LGraphCanvas?.prototype ?? null;
  } catch (err) {
    proto = null;
  }
  if (!proto) return false;
  if (typeof proto.drawBackCanvas !== "function") {
    console.warn(LOG, "这个前端版本没有 drawBackCanvas，右键高亮标注不可用");
    return false;
  }
  if (proto.__nriMarkRenderPatched) return true;

  const origBack = proto.drawBackCanvas;
  proto.drawBackCanvas = function () {
        const hasMark = (marks.length > 0 || !!markProbe) && hasCustomLinkRenderer(this);
    const store = traceStore(this);
    if (store) store.targets = hasMark ? traceTargetsOf(this, this.graph) : null;
    const ret = withTrace(this, () => withHiddenPreviewLinks(this.graph, () => origBack.apply(this, arguments)));
    try {
      if (!this.graph?.config?.links_ontop) drawMarkLayer(this, this.bgctx);
      if (!this.graph?.config?.links_ontop) drawChainLayer(this, this.bgctx);
    } catch (err) {
      warnMarkDraw(err);
    }
    return ret;
  };

  if (typeof proto.drawFrontCanvas === "function") {
    const origFront = proto.drawFrontCanvas;
    proto.drawFrontCanvas = function () {
            const hasMark2 = (marks.length > 0 || !!markProbe) && hasCustomLinkRenderer(this);
      const store = traceStore(this);
      if (store) store.targets = hasMark2 ? traceTargetsOf(this, this.graph) : null;
      const ret = withTrace(this, () => withHiddenPreviewLinks(this.graph, () => origFront.apply(this, arguments)));
      try {
        if (this.graph?.config?.links_ontop) drawMarkLayer(this, this.ctx);
        if (this.graph?.config?.links_ontop) drawChainLayer(this, this.ctx);
        drawMarkChips(this, this.ctx);
        drawPreviewGhosts(this, this.ctx);
      } catch (err) {
        warnMarkDraw(err);
      }
      return ret;
    };
  }

  proto.__nriMarkRenderPatched = true;
  return true;
}

function linkIdsOfSlot(node, isInput, index) {
  const slot = (isInput ? node?.inputs : node?.outputs)?.[index];
  if (!slot) return [];
  if (isInput) return slot.link !== null && slot.link !== undefined ? [slot.link] : [];
  return Array.isArray(slot.links) ? slot.links.filter((id) => id !== null && id !== undefined) : [];
}

function slotUnderPointer(node, x, y) {
  if (!node || typeof node.getSlotInPosition !== "function" || !isFinite(x) || !isFinite(y)) return null;
  let hit = null;
  try {
    hit = node.getSlotInPosition(x, y);
  } catch (err) {
    return null;
  }
  if (!hit) return null;
  if (hit.input) {
    const idx = hit.slot ?? node.inputs?.indexOf(hit.input);
    return idx !== null && idx !== undefined && idx >= 0 ? { isInput: true, index: idx } : null;
  }
  if (hit.output) {
    const idx = hit.slot ?? node.outputs?.indexOf(hit.output);
    return idx !== null && idx !== undefined && idx >= 0 ? { isInput: false, index: idx } : null;
  }
  return null;
}

function buildMarkPortItem(graph, node, isInput, index) {
  const ids = linkIdsOfSlot(node, isInput, index);
  const links = ids.map((id) => getLink(graph, id)).filter(Boolean);
  if (!links.length) return null;
  const allOn = links.every((l) => isLinkMarked(graph, l));
  return {
    content: `🖇️ ${allOn ? unmarkPortText(links.length) : markPortText(links.length)}`,
    callback: () => {
      for (const l of links) setLinkMark(graph, l.id, !allOn);
    },
  };
}

function buildMarkItem(graph, link) {
  const on = isLinkMarked(graph, link);
  return {
    content: `🖍 ${on ? unmarkText() : markText()}`,
    callback: () => {
      setLinkMark(graph, link.id, !on);
    },
  };
}

function buildChainItem(graph, link) {
  const on = isLinkChained(link, graph);
  return {
    content: `\u26d3\ufe0f ${on ? chainUntraceText() : chainTraceText()}`,
    callback: () => {
      if (on) clearChain();
      else setChainFrom(graph, link);
    },
  };
}

let warnedLinkMenu = false;
let linkMenuHookInstalled = false;
let linkMenuCtx = null;

async function installLinkMenuHook() {
  if (linkMenuHookInstalled) return;
  let ns = null;
  try {
    const urls = performance.getEntriesByType("resource").map((x) => x.name).filter((n) => /litegraph-.*\.js($|\?)/.test(n));
    if (!urls.length) return;
    ns = await import(urls[0]);
  } catch (err) {
    return;
  }
  let hook = null;
  if (ns && typeof ns === "object") {
    for (const k of Object.keys(ns)) {
      const v = ns[k];
      if (v && typeof v === "object" && typeof v.showMenu === "function" && ("nodeMenuItems" in v || "prepareMenu" in v || "canvasMenuItems" in v)) {
        hook = v;
        break;
      }
    }
  }
  if (!hook) return;
  const origShowMenu = hook.showMenu;
  hook.showMenu = function (values, options) {
    try {
      if (Array.isArray(values) && linkMenuCtx && Date.now() - linkMenuCtx.at < 1500) {
        let ctx = linkMenuCtx;
        linkMenuCtx = null;
        const graph = ctx.graph;
        const link = ctx.link;
        if (graph && link && getLink(graph, link.id) === link) {
          const seen = new Set();
          const extra = [buildCutItem(graph, link), buildMarkItem(graph, link), buildChainItem(graph, link)];
          for (const v of values) {
            if (v && typeof v === "object" && typeof v.content === "string") seen.add(v.content);
            if (typeof v === "string") seen.add(v);
          }
          const fresh = extra.filter((it) => !seen.has(it.content));
          if (fresh.length) values = [...fresh, null, ...values];
        }
      }
    } catch (err) {
    }
    return origShowMenu.apply(this, arguments.length >= 2 ? [values, options] : [values]);
  };
  linkMenuHookInstalled = true;
}

function patchLinkMenu() {
  let proto = null;
  try {
    proto = app.canvas?.constructor?.prototype ?? LG()?.LGraphCanvas?.prototype ?? null;
  } catch (err) {
    proto = null;
  }
  if (!proto) return false;
  if (typeof proto.showLinkMenu !== "function" || typeof proto.processContextMenu !== "function") {
    console.warn(LOG, "这个前端版本没有 showLinkMenu / processContextMenu，右键断开连线不可用");
    return false;
  }
  if (proto.__nriLinkMenuPatched) return true;

  const origShow = proto.showLinkMenu;
  proto.showLinkMenu = function (segment, e, presentationLink) {
    const graph = this.graph ?? app.graph;
    let link = null;
    try {
      link = menuLinkOf(graph, segment, presentationLink);
    } catch (err) {
      link = null;
    }
    let prevCtx = null;
    if (link && graph) {
      prevCtx = linkMenuCtx;
      linkMenuCtx = { graph, link, at: Date.now() };
    }

    const L = liveLG();
    const Base = L?.ContextMenu;
    if (!link || this.read_only || typeof Base !== "function") {
      try {
        return origShow.apply(this, arguments);
      } finally {
        linkMenuCtx = prevCtx;
      }
    }

    const cutItem = buildCutItem(graph, link);
    const markItem = buildMarkItem(graph, link);
    const chainItem = buildChainItem(graph, link);
    let injected = false;
    class WithCut extends Base {
      constructor(values, options) {
        if (!injected && Array.isArray(values)) {
          injected = true;
          values = [cutItem, markItem, chainItem, null, ...values];
        }
        super(values, options);
      }
    }

    L.ContextMenu = WithCut;
    try {
      return origShow.apply(this, arguments);
    } finally {
      L.ContextMenu = Base;
      linkMenuCtx = prevCtx;
      if (!injected && !warnedLinkMenu && !linkMenuHookInstalled) {
        warnedLinkMenu = true;
        console.warn(LOG, "连线菜单没走 LiteGraph.ContextMenu，「断开连线」没加上（前端可能改了实现）");
      }
    }
  };

  const origCtx = proto.processContextMenu;
  let warnedPortMenu = false;
  proto.processContextMenu = function (node, event) {
    if (!node && event && !this.read_only) {
      let link = null;
      try {
        link = linkUnderPointer(this, event);
      } catch (err) {
        link = null;
      }
      if (link) {
        this.showLinkMenu(link, event, link);
        return;
      }
    }
                        if (node && event && !this.read_only) {
      let slotHit = null;
      try {
        slotHit = slotUnderPointer(node, event.canvasX, event.canvasY);
      } catch (err) {
        slotHit = null;
      }
      if (slotHit) {
        const graph = this.graph ?? app.graph;
        const portItem = buildMarkPortItem(graph, node, slotHit.isInput, slotHit.index);
        const L = liveLG();
        const Base = L?.ContextMenu;
        if (portItem && typeof Base === "function") {
          let injected = false;
          class WithPortMark extends Base {
            constructor(values, options) {
              if (!injected && Array.isArray(values)) {
                injected = true;
                values = [portItem, null, ...values];
              }
              super(values, options);
            }
          }
          L.ContextMenu = WithPortMark;
          try {
            return origCtx.apply(this, arguments);
          } finally {
            L.ContextMenu = Base;
            if (!injected && !warnedPortMenu) {
              warnedPortMenu = true;
              console.warn(LOG, "端口菜单没走 LiteGraph.ContextMenu，「高亮这个端口的所有连线」没加上（前端可能改了实现）");
            }
          }
        }
      }
    }
    return origCtx.apply(this, arguments);
  };

  proto.__nriLinkMenuPatched = true;
  return true;
}

app.registerExtension({
  name: EXT_NAME,

  async setup() {
    patchLegacyMenu();
    patchLinkMenu();
    installLinkMenuHook();
    patchMarkRender();
    addPreviewSetting();
    addPlacementSetting();
    globalThis.__ntPreview = {
      on: previewSettingOn,
      isDryRun: () => dryRunDepth > 0,
      dryRun: dryRunWithGraph,
      show: (plan, apply) => showPreviewBar(plan, apply),
      placement: () => placementMode(),
      setPlacement: (m) => setPlacementMode(m),
      captureKept: (ids) => captureKeptPositions({ targetIds: ids }),
      restoreKept: (l) => restoreKeptPositions(l),
    };



  },


  getNodeMenuItems(node) {
    newMenuApiUsed = true;
    if (!node) return [];
    scheduleMenuReposition();
        const items = [buildMenuItem(node), buildSeparateItem(node)];
    const markIn = buildMarkAllPortsItem(node, true);
    const markOut = buildMarkAllPortsItem(node, false);
    if (markIn || markOut) {
            if (markIn) items.push(markIn);
      if (markOut) items.push(markOut);
    }
    return items;
  },


  getCanvasMenuItems() {
    const items = [];
    if (selectedNodes().length) items.push(buildMenuItem(null));
    items.push({
      content: menuLang() === "zh" ? "📋 复制连线情况（NodeTools排查用）" : "📋 Copy wiring (NodeTools debug)",
      callback: () => copyWiringDump(),
    });
    const n = markCount();
    if (n > 0) {
      items.push({
        content: `🧹 ${clearMarkText()}（${n}）`,
        callback: () => clearMarks(),
      });
    }
    if (chainLinks.size > 0) {
      items.push({
        content: `⛓️ ${chainClearText()}（${chainLinks.size}）`,
        callback: () => clearChain(),
      });
    }
    return items;
  },
});
