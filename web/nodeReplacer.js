

import { app } from "../../scripts/app.js";

const EXT_NAME = "ComfyUI.NodeReplacer";
const VERSION = "1.2.10";
const LOG = "[NodeReplacer]";


const MARK_COLOR = "#ff7a45";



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


function normName(n) {
  return String(n ?? "")
    .toLowerCase()
    .replace(/[\s_\-.]/g, "")
    .replace(/\d+$/, "");
}


function getLink(graph, id) {
  if (!graph || id === null || id === undefined) return null;
  const links = graph.links ?? graph._links;
  if (!links) return null;
  if (typeof links.get === "function") return links.get(id) ?? null;
  return links[id] ?? null;
}

function ntPreview() {
  return globalThis.__ntPreview || null;
}

const PREVIEW_SETTING = "NodeTools.PreviewBeforeApply";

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
    /* ignore */
  }
}

function previewDryRun() {
  const P = ntPreview();
  return !!(P && P.isDryRun && P.isDryRun());
}

function toast(severity, summary, detail, life = 6000) {
  if (previewDryRun()) return;
  try {
    const t = app.extensionManager?.toast;
    if (t?.add) {
      t.add({ severity, summary: tr(summary), detail: tr(detail), life });
      return;
    }
  } catch (err) {
    /* ignore */
  }
  const fn = severity === "error" ? console.error : console.log;
  fn(LOG, summary, detail ?? "");
}

function beginChange() {
  if (previewDryRun()) return;
  try {
    app.canvas?.emitBeforeChange?.();
  } catch (err) {
    /* ignore */
  }
}

function endChange() {
  if (previewDryRun()) return;
  try {
    app.canvas?.emitAfterChange?.();
  } catch (err) {
    /* ignore */
  }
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


function linkCountOf(node) {
  if (!node) return 0;
  let n = 0;
  for (const slot of node.inputs ?? []) {
    if (slot?.link !== null && slot?.link !== undefined) n++;
  }
  for (const slot of node.outputs ?? []) {
    n += Array.isArray(slot?.links) ? slot.links.length : 0;
  }
  return n;
}


function displayName(node) {
  return node?.title || node?.type || "节点";
}



let lastReport = null;

function dumpNodeLines(node, graph) {
  if (!node) return ["(节点不存在)"];
  const label = (n) => (n ? `${displayName(n)}#${n.id}` : "?");
  const rows = [];

  rows.push(
    `── ${label(node)}  [type=${node.type}]  `
      + `pos ${Math.round(node.pos?.[0] ?? 0)},${Math.round(node.pos?.[1] ?? 0)}`,
  );

  (node.inputs ?? []).forEach((s, i) => {
    const l = getLink(graph, s?.link);
    rows.push(
      l
        ? `  in  [${i}] ${s.name} (${s.type})  ←  ${label(graph.getNodeById(l.origin_id))}.out[${l.origin_slot}]  link.type=${l.type}`
        : `  in  [${i}] ${s.name} (${s.type})  ←  —`,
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
      rows.push(
        l
          ? `  out [${i}] ${s.name} (${s.type})  →  ${label(graph.getNodeById(l.target_id))}.in[${l.target_slot}]  link.type=${l.type}`
          : `  out [${i}] ${s.name} (${s.type})  →  link#${id} 已失效`,
      );
    }
  });

  return rows;
}

function dumpText(nodes, graph) {
  const g = graph ?? app.graph;
  return nodes.filter(Boolean).flatMap((n) => [...dumpNodeLines(n, g), ""]).join("\n");
}


function publishReport(kind, headline, sections) {
  if (previewDryRun()) return false;
  const text = trBlock(
    [`ComfyUI-NodeReplacer v${VERSION} — ${tr(kind)}`, headline, "", ...sections].join("\n"),
  );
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

  console.log(`${LOG} ${kind}报告\n${text}`);
  return copied;
}




function matchSlots(source, target, isInput, graph) {
  const srcSlots = (isInput ? source.inputs : source.outputs) ?? [];
  const dstSlots = (isInput ? target.inputs : target.outputs) ?? [];

  const usedDst = new Set();
  const doneSrc = new Set();
  const pairs = [];
  const fuzzy = [];
  const unmatched = [];

  const hasLink = (slot) =>
    isInput
      ? slot?.link !== null && slot?.link !== undefined
      : (slot?.links?.length ?? 0) > 0;

  const pending = [];
  srcSlots.forEach((s, i) => {
    if (hasLink(s)) pending.push(i);
  });
  if (!pending.length) return { pairs, fuzzy, unmatched };

  const isEmptySlot = (j) =>
    isInput
      ? dstSlots[j]?.link === null || dstSlots[j]?.link === undefined
      : (dstSlots[j]?.links?.length ?? 0) === 0;

  const srcTypeOf = (i) => {
    const s = srcSlots[i];
    if (s?.type) return s.type;
    if (isInput) {
      const l = getLink(graph, s?.link);
      return l?.type ?? "*";
    }
    const first = s?.links?.[0];
    const l = first !== undefined ? getLink(graph, first) : null;
    return l?.type ?? "*";
  };

  const run = (pred, isFuzzy) => {
    for (const i of pending) {
      if (doneSrc.has(i)) continue;
      const want = srcTypeOf(i);

      let hit = -1;
      for (let j = 0; j < dstSlots.length; j++) {
        if (usedDst.has(j)) continue;
        if (!compatible(dstSlots[j]?.type, want)) continue;
        if (!pred(dstSlots[j], j, i)) continue;
        hit = j;
        break;
      }

      if (hit >= 0) {
        usedDst.add(hit);
        doneSrc.add(i);
        pairs.push({ from: i, to: hit });
        if (isFuzzy) {
          fuzzy.push({
            from: i,
            to: hit,
            srcName: srcSlots[i]?.name,
            dstName: dstSlots[hit]?.name,
          });
        }
      }
    }
  };

  run((n, _j, i) => n?.name === srcSlots[i]?.name, false);
  run((n, _j, i) => normName(n?.name) === normName(srcSlots[i]?.name), false);
  run((_n, j, i) => j === i, true);
  run((_n, j) => isEmptySlot(j), true);
  run(() => true, false);

  for (const i of pending) {
    if (!doneSrc.has(i)) unmatched.push(i);
  }

  return { pairs, fuzzy, unmatched };
}




function slotTypeOf(node, idx, isInput, graph) {
  const slot = (isInput ? node.inputs : node.outputs)?.[idx];
  if (slot?.type) return slot.type;
  if (isInput) {
    const l = getLink(graph, slot?.link);
    return l?.type ?? "*";
  }
  const first = slot?.links?.[0];
  const l = first !== undefined ? getLink(graph, first) : null;
  return l?.type ?? "*";
}

function typeKeyOf(t) {
  return typeTokens(t).sort().join(",");
}


function danglingInputs(node, graph, onlyKeys) {
  const g = graph ?? app.graph;
  const outs = node?.outputs ?? [];
  if (!outs.length) return [];

  const outLive = new Map();
  outs.forEach((s, i) => {
    const key = typeKeyOf(slotTypeOf(node, i, false, g));
    outLive.set(key, (outLive.get(key) ?? 0) + (Array.isArray(s?.links) ? s.links.length : 0));
  });

  const out = [];
  (node.inputs ?? []).forEach((s, i) => {
    if (s?.link === null || s?.link === undefined) return;
    const type = slotTypeOf(node, i, true, g);
    const key = typeKeyOf(type);
    if (!outLive.has(key)) return;
    if (outLive.get(key) > 0) return;
    if (onlyKeys && !onlyKeys.has(key)) return;
    out.push({ slot: i, key, type: String(type) });
  });
  return out;
}


function cutDanglingInputs(node, graph, onlyKeys) {
  const list = danglingInputs(node, graph, onlyKeys);
  const cut = [];
  for (const c of list) {
    try {
      node.disconnectInput(c.slot);
      cut.push(c);
    } catch (err) {
      console.warn(LOG, "断开悬空输入失败", c.slot, err);
    }
  }
  return cut;
}


function cutLabel(cut) {
  const uniq = [];
  for (const c of cut) if (!uniq.includes(c.type)) uniq.push(c.type);
  return uniq.join("、");
}


function slotHasLine(node, idx, isInput, graph) {
  const slot = (isInput ? node?.inputs : node?.outputs)?.[idx];
  if (!slot) return false;
  if (isInput) return getLink(graph, slot.link) !== null;
  const ids = Array.isArray(slot.links) ? slot.links : [];
  return ids.some((id) => getLink(graph, id));
}


function planTransfer(oldNode, newNode, graph, switchSides) {
  const inMatch = matchSlots(oldNode, newNode, true, graph);
  const outMatch = matchSlots(oldNode, newNode, false, graph);

  // 2026-12-02：如果某一侧已经判定走切换类专用逻辑（inSwitch/outSwitch），这一侧的
  // "没配上"就不该往下面这个 stuck 表里报——stuck 表是按"类型字符串"整表共用的，不分
  // 输入输出两侧；真实场景里切换类节点往往两侧用的是同一种数据类型（比如全是 IMAGE），
  // 这一侧专用逻辑那边本来就有的"没配上"记录，会把另一侧完全正常、本该配对成功的同类型
  // 配对也一起误判成"卡住"而跳过——这是本次真机复测在"反向切换+固定下游"场景里实测到的
  // 真实 bug，不是假设。
  const skipIn = !!switchSides?.inSwitch;
  const skipOut = !!switchSides?.outSwitch;

  const stuck = new Map();
  const markStuck = (idx, isInput) => {

    if (!slotHasLine(oldNode, idx, isInput, graph)) return;
    const type = slotTypeOf(oldNode, idx, isInput, graph);
    const key = typeKeyOf(type);
    const e = stuck.get(key)
      ?? { key, type: String(type), sides: new Set(), inSlots: [], outSlots: [] };
    e.sides.add(isInput ? "in" : "out");
    (isInput ? e.inSlots : e.outSlots).push(idx);
    stuck.set(key, e);
  };
  if (!skipIn) for (const i of inMatch.unmatched) markStuck(i, true);
  if (!skipOut) for (const i of outMatch.unmatched) markStuck(i, false);

  const keyOf = (idx, isInput) => typeKeyOf(slotTypeOf(oldNode, idx, isInput, graph));
  const inPairs = inMatch.pairs.filter((p) => !stuck.has(keyOf(p.from, true)));
  const outPairs = outMatch.pairs.filter((p) => !stuck.has(keyOf(p.from, false)));


  const dead = [];
  for (const [key, e] of [...stuck]) {
    const onlyIn = e.sides.size === 1 && e.sides.has("in");
    if (!onlyIn) continue;
    const dangling = danglingInputs(oldNode, graph, new Set([key]));
    if (!dangling.length) continue;
    dead.push({ ...e, slots: dangling });
    stuck.delete(key);
  }

  return { inMatch, outMatch, inPairs, outPairs, stuck: [...stuck.values()], dead };
}


function snapshotLinks(oldNode, graph) {
  const ins = [];
  (oldNode.inputs ?? []).forEach((slot, i) => {
    const l = getLink(graph, slot?.link);
    if (!l) return;
    ins.push({ index: i, originId: l.origin_id, originSlot: l.origin_slot });
  });

  const outs = [];
  (oldNode.outputs ?? []).forEach((slot, i) => {
    for (const id of Array.isArray(slot?.links) ? [...slot.links] : []) {
      const l = getLink(graph, id);
      if (!l) continue;
      outs.push({ index: i, targetId: l.target_id, targetSlot: l.target_slot });
    }
  });

  return { ins, outs };
}


// ====== 切换类节点（无限端口）专用转移逻辑 — 2026-12-02 新增 ======
//
// 判据（主人定的行为判据，不是看长相）：非控件输入口（排除 select/sel_mode）命名是连续数字
// xxx1/xxx2/xxx3...，除最后一个外全部已连线，最后一个永远空着。输出口对称：xxx1/xxx2/xxx3...，
// 除最后一个外全部有下游，最后一个永远没有下游。命中就走下面这套专门逻辑，不碰原来的
// matchSlots/planTransfer/spliceStuck 那条路——那条路是按"类型 key 分组"配对的，对这类节点
// 不适用（Bug 3 的根因就是类型 key 分组在这种场景下会配错）。

function dynamicInputSlots(node) {
  return (node?.inputs ?? []).filter((s) => s?.name !== "select" && s?.name !== "sel_mode");
}

function isSwitchLikeInputNode(node) {
  const slots = dynamicInputSlots(node);
  if (slots.length < 2) return false;
  for (let i = 0; i < slots.length; i++) {
    const m = /^(.*?)(\d+)$/.exec(String(slots[i]?.name ?? ""));
    if (!m || Number(m[2]) !== i + 1) return false;
  }
  for (let i = 0; i < slots.length - 1; i++) {
    if (slots[i]?.link === null || slots[i]?.link === undefined) return false;
  }
  const last = slots[slots.length - 1];
  return last?.link === null || last?.link === undefined;
}

function isSwitchLikeOutputNode(node) {
  const slots = node?.outputs ?? [];
  if (slots.length < 2) return false;
  for (let i = 0; i < slots.length; i++) {
    const m = /^(.*?)(\d+)$/.exec(String(slots[i]?.name ?? ""));
    if (!m || Number(m[2]) !== i + 1) return false;
  }
  for (let i = 0; i < slots.length - 1; i++) {
    if (!((slots[i]?.links?.length ?? 0) > 0)) return false;
  }
  const last = slots[slots.length - 1];
  return (last?.links?.length ?? 0) === 0;
}

// 现场核对/纠正一个"记录下来的槡位号码"是否仍然有效，无效就重新扫一遍找真实位置。
// node 身上要找的槡位：isNodeInput=true 时在 node.inputs 里找（核对"这个槡位现在的
// 链接是不是来自 peerId 的 peerSlot"）；isNodeInput=false 时在 node.outputs 里找
// （核对"这个槡位现在有没有一条链接去往 peerId 的 peerSlot"）。
// 用途：某个节点身上记好的槡位号码，可能因为中途别的操作触发它自己重新编号而过期——
// 不管是上游喂数据的节点自己收缩重排，还是下游接收数据的节点自己收缩重排，都用这个
// 统一核对一遍，不盲目信任快照里记下来的数字。找不到返回 -1。
function resolveLiveSlot(node, isNodeInput, recordedSlot, peerId, peerSlot, graph) {
  const slots = (isNodeInput ? node?.inputs : node?.outputs) ?? [];
  const matches = (s) => {
    if (!s) return false;
    if (isNodeInput) {
      const l = getLink(graph, s?.link);
      return !!l && l.origin_id === peerId && l.origin_slot === peerSlot;
    }
    const ids = Array.isArray(s?.links) ? s.links : [];
    return ids.some((id) => {
      const l = getLink(graph, id);
      return l && l.target_id === peerId && l.target_slot === peerSlot;
    });
  };
  if (matches(slots[recordedSlot])) return recordedSlot;
  return slots.findIndex(matches);
}

// 2026-12-03 新增：预览空跑时，替换走的是一份内存里临时复制出来的"影子图纸"，影子节点
// 没有真实节点那套"接一条线就自动长出下一个空槡位"的机制——真机验证过，这会让预览框漏显示
// 后面接不上槡位的线（旧节点明明有 4 条数据线，预览只显示出前 1 条）。这里只在确认是预览
// 空跑（previewDryRun()）时，补一下这个缺口：真实找不到空槡位，就模拟"接线后自动长出下一个
// 槡位"这个动作，往末尾加一个新槡位，再接着用。真实执行路径完全不会走到这两个函数。
function growDynamicInputSlot(node) {
  const dyn = dynamicInputSlots(node);
  const last = dyn[dyn.length - 1];
  const m = /^(.*?)(\d+)$/.exec(String(last?.name ?? ""));
  const prefix = m ? m[1] : "input";
  const nextNum = dyn.length + 1;
  const type = last?.type ?? "*";
  node.inputs = node.inputs ?? [];
  node.inputs.push({ name: `${prefix}${nextNum}`, type, link: null, widget: false });
  return node.inputs.length - 1;
}

function growDynamicOutputSlot(node) {
  const outs = node.outputs ?? [];
  const last = outs[outs.length - 1];
  const m = /^(.*?)(\d+)$/.exec(String(last?.name ?? ""));
  const prefix = m ? m[1] : "output";
  const nextNum = outs.length + 1;
  const type = last?.type ?? "*";
  node.outputs = node.outputs ?? [];
  node.outputs.push({ name: `${prefix}${nextNum}`, type, links: [] });
  return node.outputs.length - 1;
}

// 现场找一个节点当前"第一个空着、类型兼容"的动态输入槡位（排除 select/sel_mode）。
// 不管节点现在有几个槡位、叫什么名字，都当场看当场定——这是"先看、再接"原则的基本单元。
function findFreeDynamicInputSlot(node, srcType) {
  const slots = node?.inputs ?? [];
  for (let j = 0; j < slots.length; j++) {
    const slot = slots[j];
    if (slot?.link !== null && slot?.link !== undefined) continue;
    if (slot?.name === "select" || slot?.name === "sel_mode") continue;
    if (!isDataPort(slot)) continue;
    if (!compatible(slot?.type, srcType)) continue;
    return j;
  }
  return -1;
}

// 拍一张"这个节点现在动态输入槡位的原始顺序"快照——排除 select/sel_mode，只记有线的槡位，
// 按当前下标顺序。每条记的是"身份"（上游节点+槡位），不是单纯数字，供后面断光重连时用。
function snapshotDynamicInputOrder(node, graph) {
  const out = [];
  (node?.inputs ?? []).forEach((slot, i) => {
    if (slot?.name === "select" || slot?.name === "sel_mode") return;
    const l = getLink(graph, slot?.link);
    if (!l) return;
    out.push({ slotIndex: i, originId: l.origin_id, originSlot: l.origin_slot, type: slot?.type });
  });
  return out;
}

// 2026-12-02 晚新增（单一下游场景）：如果旧节点的输出只喂给一个"输入侧动态"的切换类下游
// 节点，这个下游自己身上也会被我们的替换动作触发一次"删空槡位+重新编号"，编号完它给槡位
// 重新贴的名字是按"现在排第几"贴的，不是按"原来是谁"贴的——于是原来 input1/input2 的名字
// 可能会互换。主人要求的效果：下游节点自己的输入顺序，替换前后保持一致。做法是把"先连后断"
// 原则原样套用到下游节点自己身上：先拍一张原始顺序快照，把下游所有动态输入整批断光（反正
// 马上全部要重新接，断的顺序无所谓，断完它自己的编号也无所谓，因为下一步会按原始顺序重新
// 喂给它），再严格按快照原始顺序一条条接回去——原来是旧节点喂的那一条，换成替换者喂；其余
// 原样接回。按原始顺序喂回去，下游自己重新贴的名字顺序就会和原来一致。
function resequenceSwitchLikeDownstream(downstreamNode, oldNode, newNode, outSlotMap, graph) {
  const res = { done: 0, fail: 0 };
  const order = snapshotDynamicInputOrder(downstreamNode, graph);
  if (!order.length) return res;

  const descSlots = [...order].map((e) => e.slotIndex).sort((a, b) => b - a);
  for (const slotIndex of descSlots) {
    try {
      downstreamNode.disconnectInput(slotIndex);
    } catch (err) {
      /* ignore */
    }
  }

  for (const entry of order) {
    let srcNode = null;
    let srcSlot = -1;
    if (entry.originId === oldNode.id) {
      const to = outSlotMap.get(entry.originSlot);
      if (to === undefined) {
        res.fail++;
        continue;
      }
      srcNode = newNode;
      srcSlot = to;
    } else {
      srcNode = graph.getNodeById(entry.originId);
      srcSlot = entry.originSlot;
    }
    if (!srcNode) {
      res.fail++;
      continue;
    }
    const srcType = srcNode.outputs?.[srcSlot]?.type ?? entry.type ?? "*";
    const to2 = findFreeDynamicInputSlot(downstreamNode, srcType);
    if (to2 < 0) {
      res.fail++;
      continue;
    }
    try {
      srcNode.connect(srcSlot, downstreamNode, to2);
      res.done++;
    } catch (err) {
      console.warn(LOG, "下游重排：接线失败", entry, err);
      res.fail++;
    }
  }
  return res;
}

// 2026-12-02 晚：按主人要求改成和人工操作一致的顺序——先把所有该连的线都连完，旧节点
// 一条都不碰；全部连完之后才统一断开旧节点身上的线（见 executeReplace 里的"最终清理"）。
// 这样旧节点自己的槡位顺序在整个连线过程中保持稳定，不会被半路的断开动作提前搞乱。
// 这个函数只负责"连"，返回 transferredIdx（成功转移的、稍后要在旧节点身上断开的槡位号）。
function transferSwitchLikeInputs(oldNode, newNode, snap, graph) {
  const res = { done: 0, skipped: 0, fail: 0, transferredIdx: [] };
  for (const rec of snap?.ins ?? []) {
    // select/sel_mode 这两个槡位自己要是也接了外部线（比如用别的节点动态决定选第几个），
    // 不走这条"动态数据槡位"的查找逻辑——它们不是按数字命名的动态槡位，类型通常也对不上
    // （INT/BOOLEAN vs 图片），硬塞进来只会白白被跳过。交给下面 transferControlOverrides
    // 专门按名字处理。
    const oldSlotName = oldNode.inputs?.[rec.index]?.name;
    if (oldSlotName === "select" || oldSlotName === "sel_mode") continue;
    if (rec.originId === newNode.id) continue;
    const srcNode = graph.getNodeById(rec.originId);
    if (!srcNode) {
      res.fail++;
      continue;
    }
    const srcType = srcNode.outputs?.[rec.originSlot]?.type ?? "*";

    let to = -1;
    for (let j = 0; j < (newNode.inputs?.length ?? 0); j++) {
      const slot = newNode.inputs[j];
      if (slot?.link !== null && slot?.link !== undefined) continue;
      if (slot?.name === "select" || slot?.name === "sel_mode") continue;
      if (!isDataPort(slot)) continue;
      if (!compatible(slot?.type, srcType)) continue;
      to = j;
      break;
    }

    // 预览空跑时，影子节点不会自动长槡位，这里补一下——真实执行路径（previewDryRun()
    // 为 false）完全不走这条，行为和之前一样，不会多出任何动作。
    if (to < 0 && previewDryRun()) to = growDynamicInputSlot(newNode);

    if (to < 0) {
      res.skipped++;
      continue;
    }

    try {
      srcNode.connect(rec.originSlot, newNode, to);
    } catch (err) {
      console.warn(LOG, "切换类输入转移失败", rec.originId, rec.originSlot, "→", to, err);
      res.fail++;
      continue;
    }

    // 不在这里断旧节点——旧节点的输入侧在"连"这个阶段全程不碰，等 executeReplace
    // 最后统一断。这里只记下这条线原来在旧节点的第几号位，供最后断开时用。
    res.transferredIdx.push(rec.index);
    res.done++;
  }
  return res;
}

// 2026-12-03 新增：select/sel_mode 这两个槡位，如果旧节点身上接了外部线（比如用"整数"
// 节点动态决定选第几个），按名字直接找新节点同名槡位接上去——不走动态数据槡位那套"现场找
// 空位"逻辑，因为这两个槡位名字固定、不是按数字命名的动态口，直接按名字一对一找就够了。
// 返回处理过的 rec.index（旧节点这几条线稍后交给统一的"最终清理"断开）。
function transferControlOverrides(oldNode, newNode, snap, graph) {
  const res = { done: 0, fail: 0, transferredIdx: [] };
  for (const rec of snap?.ins ?? []) {
    const name = oldNode.inputs?.[rec.index]?.name;
    if (name !== "select" && name !== "sel_mode") continue;
    if (rec.originId === newNode.id) continue;
    const srcNode = graph.getNodeById(rec.originId);
    if (!srcNode) { res.fail++; continue; }
    const to = (newNode.inputs ?? []).findIndex((s) => s?.name === name);
    if (to < 0) { res.fail++; continue; }
    try {
      srcNode.connect(rec.originSlot, newNode, to);
      res.transferredIdx.push(rec.index);
      res.done++;
    } catch (err) {
      console.warn(LOG, "select/sel_mode 外部线转移失败", rec.originId, rec.originSlot, "→", to, err);
      res.fail++;
    }
  }
  return res;
}

// 输出侧：和输入侧一样"先连"，但这里有个天然的特殊之处——往下游一个槡位接新线，
// LiteGraph 会自动顶掉那个槡位上原有的旧链接（槡位天生只能挂一条线），这个顶替本身
// 就等于"断开了旧节点这条线"，不需要我们再额外调一次 disconnectOutput。
// 旧节点一个输出口原本可能同时拖着好几条线（下游一拖多），这几条线按原始输出口分组，
// 当成一整包一起搬，不拆散。另外，接线用的"目标槡位号"现场核对一遍身份再用——如果
// 旧节点的输出同时喂给好几个下游、其中一个下游恰好是动态输入节点，顶替第一条线时
// 这个下游会自己重新编号，后面同一批里如果还有线也落在这个下游身上，记好的槡位号
// 可能已经过期，这里现场重新核实、必要时重新找。
// excludeTargetIds（可选）：这些目标节点身上的线不在这里连——它们被判定为"单一下游重排"
// 场景里的那个下游，交给 resequenceSwitchLikeDownstream 全权处理，这里只负责算出
// oldToNewMap（旧节点第几号输出口 → 新节点第几号输出口）供那边使用，不实际去接。
function transferSwitchLikeOutputs(oldNode, newNode, snap, graph, excludeTargetIds) {
  const res = { done: 0, skipped: 0, fail: 0, oldToNewMap: new Map() };
  const exclude = excludeTargetIds ?? new Set();
  const byIndex = new Map();
  for (const rec of snap?.outs ?? []) {
    if (!byIndex.has(rec.index)) byIndex.set(rec.index, []);
    byIndex.get(rec.index).push(rec);
  }

  for (const [idx, recs] of byIndex) {
    if (!recs.length) continue;
    const outType = oldNode.outputs?.[idx]?.type ?? recs[0]?.type ?? "*";

    let to = -1;
    for (let j = 0; j < (newNode.outputs?.length ?? 0); j++) {
      const slot = newNode.outputs[j];
      if ((slot?.links?.length ?? 0) > 0) continue;
      if (!compatible(outType, slot?.type)) continue;
      to = j;
      break;
    }

    // 预览空跑时同样补一下自动长槡位——和输入侧对称，真实执行路径不受影响。
    if (to < 0 && previewDryRun()) to = growDynamicOutputSlot(newNode);

    if (to < 0) {
      res.skipped += recs.length;
      continue;
    }
    res.oldToNewMap.set(idx, to);

    for (const rec of recs) {
      if (rec.targetId === newNode.id) continue;
      if (exclude.has(rec.targetId)) continue;
      const tgtNode = graph.getNodeById(rec.targetId);
      if (!tgtNode) {
        res.fail++;
        continue;
      }
      const liveSlot = resolveLiveSlot(tgtNode, true, rec.targetSlot, oldNode.id, idx, graph);
      if (liveSlot < 0) {
        console.warn(LOG, "切换类输出转移：目标槡位现场找不到了", idx, "→", rec.targetId);
        res.fail++;
        continue;
      }
      try {
        newNode.connect(to, tgtNode, liveSlot);
        res.done++;
      } catch (err) {
        console.warn(LOG, "切换类输出转移失败", idx, "→", to, err);
        res.fail++;
      }
    }
    // 这个输出口不需要再手动断——每一条成功转移的线，connect() 顶替目标槡位旧链接
    // 的那一刻，旧节点这条线已经自动被摘掉了。
  }
  return res;
}


function spliceStuck(oldNode, newNode, snap, plan, graph) {
  const res = { spliced: 0, pairs: [], left: [] };
  const keyAt = (idx, isInput) => typeKeyOf(slotTypeOf(oldNode, idx, isInput, graph));

  for (const e of plan.stuck ?? []) {
    const srcRecs = (snap.ins ?? []).filter((r) => keyAt(r.index, true) === e.key);
    const outRecs = snap.outs ?? [];
    const dstRecs = outRecs.filter((r) => keyAt(r.index, false) === e.key);

    if (srcRecs.length > 1) {
      res.left.push({ type: e.type, why: `这类输入有 ${srcRecs.length} 条，不知道用哪条` });
      continue;
    }
    if (!srcRecs.length) {
      res.left.push({ type: e.type, why: "上游没有这类线，数据是它自己产出的" });
      continue;
    }
    if (!dstRecs.length) {
      res.left.push({ type: e.type, why: "下游没有这类线" });
      continue;
    }

    const src = srcRecs[0];
    if (src.originId === newNode.id) {
      res.left.push({ type: e.type, why: "上游就是替换者自己" });
      continue;
    }
    const srcNode = graph.getNodeById(src.originId);
    if (!srcNode) {
      res.left.push({ type: e.type, why: "上游节点找不到了" });
      continue;
    }

    let ok = 0;
    let bad = 0;
    for (const rec of dstRecs) {
      if (rec.targetId === newNode.id) continue;
      const tgt = graph.getNodeById(rec.targetId);
      if (!tgt) {
        bad++;
        continue;
      }
      try {
        srcNode.connect(src.originSlot, tgt, rec.targetSlot);
        ok++;
        res.pairs.push({
          type: String(e.type),
          from: `${displayName(srcNode)}#${srcNode.id}.out[${src.originSlot}]`,
          to: `${displayName(tgt)}#${tgt.id}.${tgt.inputs?.[rec.targetSlot]?.name ?? "in"}`,
        });
      } catch (err) {
        console.warn(LOG, "旁路直连失败", e.type, src.originSlot, "→", rec.targetId, rec.targetSlot, err);
        bad++;
      }
    }

    if (!ok) {
      res.left.push({ type: e.type, why: "上游接不到下游" });
      continue;
    }
    res.spliced += ok;


    for (const rec of srcRecs) {
      try {
        oldNode.disconnectInput(rec.index);
      } catch (err) {
        /* ignore */
      }
    }
    if (!bad) {
      for (const rec of dstRecs) {
        try {
          oldNode.disconnectOutput(rec.index);
        } catch (err) {
          /* ignore */
        }
      }
    }
  }

  return res;
}


function replaceWithNode(oldNode, newNode, note) {
  const graph = app.graph;
  if (!graph || !oldNode || !newNode) return false;

  if (oldNode === newNode || oldNode.id === newNode.id) {
    toast("warn", "不能自己替换自己", "请选中另外两个节点。", 3500);
    return false;
  }

  closeChoice();

  const snap = snapshotLinks(oldNode, graph);
  const switchSides = {
    inSwitch: isSwitchLikeInputNode(oldNode),
    outSwitch: isSwitchLikeOutputNode(oldNode),
  };
  const plan = planTransfer(oldNode, newNode, graph, switchSides);


  return executeReplace(oldNode, newNode, snap, plan, note);
}


function previewReplace(oldNode, newNode, note) {
  const P = ntPreview();
  if (!P || !P.on || !P.on()) return replaceWithNode(oldNode, newNode, note);
  let plan = null;
  try {
    plan = P.dryRun((clone) => {
      const a = clone.getNodeById(oldNode.id);
      const b = clone.getNodeById(newNode.id);
      if (!a || !b) return;
      replaceWithNode(a, b, note);
    });
  } catch (err) {
    console.warn(LOG, "预览：空跑出错，这次直接执行", err);
    plan = null;
  }
  if (!plan || (!plan.add.length && !plan.del.length)) {
    return replaceWithNode(oldNode, newNode, note);
  }
  // 预览图位置：新旧两个节点都按你在预览里拖到的位置保留。
  // 默认位置：captureKept 返回 null（非 preview 策略），于是维持 executeReplace 里的位置互换。
  plan.targetIds = [newNode.id, oldNode.id];
  // 槡位序号超出新节点真实数组长度时（切换类节点刚创建槡位不够），画线要估算位置；
  // 这里把旧节点记为"参照节点"——它本来就有足够的数字编号槡位，量得出真实行高。
  plan.gapRefId = oldNode.id;
  P.show(plan, () => {
    const kept = P.captureKept ? P.captureKept(plan.targetIds) : null;
    replaceWithNode(oldNode, newNode, note);
    if (kept && P.restoreKept) P.restoreKept(kept);
  });
  return true;
}


function executeReplace(oldNode, newNode, snap, plan, note) {
  const graph = app.graph;
  if (!graph) return false;

  const { ins: inputSnap, outs: outputSnap } = snap;
  const oldPos = [oldNode.pos[0], oldNode.pos[1]];
  const newPos = [newNode.pos[0], newNode.pos[1]];


  const beforeText = dumpText([oldNode, newNode], graph);

  beginChange();

  try {

    newNode.pos = [oldPos[0], oldPos[1]];
    oldNode.pos = [newPos[0], newPos[1]];


    // 是不是切换类节点（无限端口），两侧分别判断——真实节点一般只有一侧是动态的。
    // 是的话走上面那套"先看、再断、接不上就跳过"的专门逻辑，完全不碰 matchSlots/planTransfer
    // 算出来的 inPairs/outPairs（那是按类型 key 分组配对的，对这类节点不适用）。
    const inSwitch = isSwitchLikeInputNode(oldNode);
    const outSwitch = isSwitchLikeOutputNode(oldNode);

    // 2026-12-02 晚新增（下游重排，含一拖多）：旧节点的输出如果喂给一个或多个"输入侧动态"
    // 的切换类下游节点，每一个这种下游都会在接新线时被我们触发一次重新编号，槡位名字可能
    // 互换。
    // 这里在动手连任何线之前，先看旧节点现在的输出都接到了哪些目标，挑出其中是"输入侧
    // 动态切换类"的，不管有几个，全部记进 switchDownstreamNodes，稍后每一个都单独走一遍
    // "拍快照→整批断光→按原序重接"。这几个下游节点彼此独立（各自的槡位、各自的连线），
    // 处理 A 不会影响 B 的任何状态，所以按发现顺序依次处理即可，不需要互相协调。
    const switchDownstreamIds = [...new Set((snap.outs ?? [])
      .map((r) => r.targetId)
      .filter((id) => {
        if (id === newNode.id) return false;
        const n = graph.getNodeById(id);
        return n && isSwitchLikeInputNode(n);
      }))];
    const switchDownstreamNodes = switchDownstreamIds
      .map((id) => graph.getNodeById(id))
      .filter(Boolean);
    const dsExclude = new Set(switchDownstreamNodes.map((n) => n.id));

    let inDone = 0;
    let inFail = 0;
    let overwritten = 0;

    let inSkipped = 0;

    // 2026-12-02 晚：按主人要求的顺序重构——这里只负责"连"，旧节点的输入侧全程不碰。
    // 全部连完（输入、输出都算完）之后，才在最下面统一断开旧节点身上成功转移的那些线。
    const transferredOldInputIdx = [];

    if (inSwitch) {
      const r = transferSwitchLikeInputs(oldNode, newNode, snap, graph);
      inDone = r.done;
      inFail = r.fail;
      inSkipped = r.skipped;
      transferredOldInputIdx.push(...r.transferredIdx);

      // select/sel_mode 如果自己也接了外部线（比如用"整数"节点动态决定选第几个），单独按
      // 名字转移——transferSwitchLikeInputs 只管动态数据槡位，不管这两个固定命名的控制槡位。
      const rc = transferControlOverrides(oldNode, newNode, snap, graph);
      inDone += rc.done;
      inFail += rc.fail;
      transferredOldInputIdx.push(...rc.transferredIdx);
    } else {
    // 旧节点的输入侧在这一步全程不碰——originSlot（上游节点的输出槡位号）在这个阶段
    // 保持有效：往上游节点的同一个输出口「再接一条线」不会触发它自己收缩重排（那只在
    // 「摘掉一条线」时才会触发），所以不用像输出侧那样现场重新核对。
    for (const { from, to } of plan.inPairs ?? []) {
      const rec = inputSnap.find((x) => x.index === from);
      if (!rec) continue;
      if (rec.originId === newNode.id) continue;

      const srcNode = graph.getNodeById(rec.originId);
      if (!srcNode) {
        inFail++;
        continue;
      }

      const existing = newNode.inputs?.[to]?.link;
      if (existing !== null && existing !== undefined) overwritten++;

      try {
        srcNode.connect(rec.originSlot, newNode, to);
        inDone++;
      } catch (err) {
        console.warn(LOG, "输入连接失败", from, "→", to, err);
        inFail++;
        continue;
      }

      // 不在这里断旧节点——记下这条线原来在旧节点的第几号位，最后统一断。
      transferredOldInputIdx.push(rec.index);
    }
    }




    let outDone = 0;
    let outFail = 0;
    let outSkipped = 0;
    // 下游重排用（含一拖多）：旧节点第几号输出口 → 新节点第几号输出口。非切换类输出直接从
    // plan.outPairs 读（那本来就是这个意思的映射）；切换类输出由 transferSwitchLikeOutputs
    // 边算边填，拿它返回的 oldToNewMap。
    let outSlotMap = new Map();

    if (outSwitch) {
      const r = transferSwitchLikeOutputs(oldNode, newNode, snap, graph, dsExclude);
      outDone = r.done;
      outFail = r.fail;
      outSkipped = r.skipped;
      outSlotMap = r.oldToNewMap;
    } else {
    // 输出侧：直接把新节点的输出接到下游每个目标槡位上——LiteGraph 的 connect 在目标
    // 输入槡位已有旧链接时会自动顶掉旧链接，这一顶替本身就等于断开了旧节点这条线，
    // 不需要我们额外调 disconnectOutput。但目标槡位号现场核对一遍身份再用：如果旧节点
    // 的输出同一批里喂给好几个下游、其中一个恰好是动态输入节点，顶替其中一条线会让它
    // 自己重新编号，后面同批里落在这同一个下游身上的线，记好的槡位号可能已经过期。
    // dsExclude 里的这些目标，这里完全不碰——它们交给下面的 resequenceSwitchLikeDownstream
    // 逐个全权处理（断光再按原序重接），这里只把映射记进 outSlotMap 供它们用。
    for (const { from, to } of plan.outPairs ?? []) {
      outSlotMap.set(from, to);
      const recs = outputSnap.filter((x) => x.index === from);

      for (const rec of recs) {
        if (rec.targetId === newNode.id) continue;
        if (dsExclude.has(rec.targetId)) continue;
        const tgtNode = graph.getNodeById(rec.targetId);
        if (!tgtNode) {
          outFail++;
          continue;
        }
        const liveSlot = resolveLiveSlot(tgtNode, true, rec.targetSlot, oldNode.id, from, graph);
        if (liveSlot < 0) {
          console.warn(LOG, "输出转移：目标槡位现场找不到了", from, "→", rec.targetId);
          outFail++;
          continue;
        }
        try {
          newNode.connect(to, tgtNode, liveSlot);
          outDone++;
        } catch (err) {
          console.warn(LOG, "输出连接失败", from, "→", to, err);
          outFail++;
        }
      }
    }
    }


    // 下游重排（含一拖多）：到这里，新节点的输出该接的（除了 dsExclude 里这些目标）都已经接完，
    // outSlotMap 里也已经有了"旧节点第几号输出口 → 新节点第几号输出口"的完整映射。
    // 现在把这份映射逐个交给 resequenceSwitchLikeDownstream，让它去断光、按原序重接每一个
    // 这种下游——各自独立处理，互不影响。
    let dsDone = 0;
    let dsFail = 0;
    for (const ds of switchDownstreamNodes) {
      const r = resequenceSwitchLikeDownstream(ds, oldNode, newNode, outSlotMap, graph);
      dsDone += r.done;
      dsFail += r.fail;
    }
    if (switchDownstreamNodes.length) {
      outDone += dsDone;
      outFail += dsFail;
    }


    // 最终清理：到这里输入、输出两侧该连的线都已经连完，旧节点的输入侧现在才第一次被动。
    // 按号码从大到小断开——这样每断一条，只影响比它号码更大、已经处理过的槡位，不会
    // 把还没断的、号码更小的槡位搞错位（如果旧节点自己也是动态输入节点，断开会触发它
    // 自己收缩重排，从大到小断正好跟它自己的收缩方向一致，不会互相打架）。
    const descIdx = [...new Set(transferredOldInputIdx)].sort((a, b) => b - a);
    for (const idx of descIdx) {
      try {
        oldNode.disconnectInput(idx);
      } catch (err) {
        /* ignore */
      }
    }


    // 切换类节点命中的那一侧，plan.stuck/plan.dead 是用替换前的旧快照+旧下标算出来的，
    // 这时候早就过期了（专用逻辑已经按实时状态处理过每一条线）。继续拿去给 spliceStuck/
    // cutDanglingInputs 用会踩到那条"信了过期下标"的老坑，所以这两侧各自命中的部分要
    // 从 stuck/dead 里摘掉，不让原逻辑碰。topUpInputs/topUpOutputs 全程只看实时图状态，
    // 不依赖这份快照下标，两种情况都能照常跑，不用摘。
    const effectiveStuck = (plan.stuck ?? []).filter((e) => {
      if (inSwitch && e.sides?.has?.("in")) return false;
      if (outSwitch && e.sides?.has?.("out")) return false;
      return true;
    });
    const effectiveDead = inSwitch ? [] : (plan.dead ?? []);




    const splice = spliceStuck(oldNode, newNode, snap, { ...plan, stuck: effectiveStuck }, graph);


    const cutDead = cutDanglingInputs(oldNode, graph, new Set(effectiveDead.map((d) => d.key)));




    // singleDownstream 已经被 resequenceSwitchLikeDownstream 全权处理过，topUpOutputs
    // 不要再去碰它，免得两边各自以为对方没处理、重复操作或打架。
    const topOut = topUpOutputs(newNode, snap, graph, dsExclude);


    const top = topUpInputs(newNode, graph);

    newNode.setDirtyCanvas?.(true, true);
    oldNode.setDirtyCanvas?.(true, true);
    graph.setDirtyCanvas?.(true, true);
    app.canvas?.setDirty?.(true, true);

    try {
      app.canvas?.selectNode?.(newNode, false);
    } catch (err) {
      try {
        if (app.canvas) app.canvas.selected_nodes = { [newNode.id]: newNode };
      } catch (err2) {
        /* ignore */
      }
    }


    const transferTotal = inputSnap.length + outputSnap.length;
    const parts = [`连线 输入 ${inDone}/${inputSnap.length} · 输出 ${outDone}/${outputSnap.length}`];
    if (overwritten) parts.push(`覆盖了替换者原有 ${overwritten} 条输入线`);
    if (inSkipped) parts.push(`${inSkipped} 条输入新节点接不下，原样留在旧节点上`);
    if (outSkipped) parts.push(`${outSkipped} 条输出新节点接不下，原样留在旧节点上`);
    if (splice.spliced) {
      const types = [...new Set(splice.pairs.map((p) => p.type))].join("、");
      parts.push(`${types} 改成了上游直连下游（旧节点不在这条线上了）`);
    }
    if (splice.left.length) {
      parts.push(`没动的：${splice.left.map((l) => `${l.type}（${l.why}）`).join("、")}`);
    }
    if (cutDead.length) parts.push(`断开了 ${cutDead.length} 条没下游的悬空线（${cutLabel(cutDead)}）`);
    if (topOut.added) {
      parts.push(`下游补连 ${topOut.added} 条（${topOut.pairs.filter((p) => p.how === "补空").map((p) => p.type).join("、")}）`);
    }
    if (topOut.bridged) {
      parts.push(`改接 ${topOut.bridged} 条到新节点（${topOut.pairs.filter((p) => p.how === "改接").map((p) => p.type).join("、")}，原先直接绕过它的）`);
    }
    if (top.added) parts.push(`补连 ${top.added} 条空口（${top.pairs.map((p) => p.type).join("、")}）`);


    const deadEndTypes = [...new Set(top.pairs.map((p) => p.type))].filter((t) => {
      const outs = (newNode.outputs ?? []).filter((s) => compatible(s?.type, t));
      return outs.length > 0 && outs.every((s) => !(Array.isArray(s.links) && s.links.length));
    });
    if (deadEndTypes.length) parts.push(`${deadEndTypes.join("、")} 出口还没接下游，要手动接`);
    parts.push(transferTotal ? "旧节点已保留，位置互换完成" : "两边都没有连线，只互换了位置");


    const reportCopied = publishReport(
      "替换",
      `${displayName(oldNode)}#${oldNode.id} → ${displayName(newNode)}#${newNode.id}`,
      [
        `结果：搬过去 输入 ${inDone}/${inputSnap.length} · 输出 ${outDone}/${outputSnap.length}`
          + ` · 旁路直连 ${splice.pairs.length} · 原样留下 ${splice.left.length}`,
        `可搬槽位：in=${JSON.stringify(plan.inPairs)} out=${JSON.stringify(plan.outPairs)}`,
        `旁路直连（上游 → 下游）：${splice.pairs.length
          ? splice.pairs.map((p) => `${p.type} ${p.from} → ${p.to}`).join("、")
          : "无"}`,
        `原样留在旧节点上：${splice.left.length
          ? splice.left.map((l) => `${l.type}（${l.why}）`).join("、")
          : "无"}`,
        `断开的悬空线：${cutDead.length ? `${cutLabel(cutDead)}（${cutDead.length} 条）` : "无"}`,
        `覆盖替换者原有输入线：${overwritten} 条`,
        `下游补连：${topOut.pairs.length ? topOut.pairs.map((p) => `${p.how} ${p.type} → ${p.to}`).join("、") : "无"}`,
        `补连空口（上游 → 新节点）：${top.added ? top.pairs.map((p) => `${p.from} → ${p.to}`).join("、") : "无"}`,
        "",
        "【替换前】",
        beforeText,
        "【替换后】",
        dumpText([oldNode, newNode], graph),
      ],
    );
    if (reportCopied) parts.push("连线报告已复制到剪贴板");

    const softWarn = plan.inMatch.fuzzy.length + plan.outMatch.fuzzy.length;

    if (inFail <= 0 && outFail <= 0) {
      if (!transferTotal) {
        toast(
          "info",
          "只互换了位置",
          `${displayName(oldNode)} ↔ ${displayName(newNode)}　·　两个节点都没有连线，没有线要搬`,
          4000,
        );
      } else if (splice.left.length) {
        const summary = note ? `${note} · ${parts.join(" · ")}` : parts.join(" · ");
        toast("warn", `已用 ${displayName(newNode)} 替换`, summary, 9000);
      } else {
        const summary = note ? `${note} · ${parts.join(" · ")}` : parts.join(" · ");
        toast("success", `已用 ${displayName(newNode)} 替换`, summary, 4500);
      }
    } else {
      parts.push(`没接上 ${inFail + outFail} 条`);
      if (softWarn) parts.push(`${softWarn} 处为近似匹配，请复核`);
      const summary = note ? `${note} · ${parts.join(" · ")}` : parts.join(" · ");
      toast("warn", "替换完成，但部分连线没接上", summary, 9000);
    }

    console.log(LOG, `替换 ${oldNode.type} → ${newNode.type}`, {
      input: plan.inMatch,
      output: plan.outMatch,
      moved: { in: plan.inPairs, out: plan.outPairs },
      spliced: splice.pairs,
      leftOnOld: splice.left,
      overwritten,
    });

    return true;
  } catch (err) {
    console.error(LOG, "替换过程中出错", err);
    toast("error", "替换失败", String(err?.message ?? err));
    return false;
  } finally {
    endChange();
  }
}



const BAR_ID = "cnr-armed-bar";
const STYLE_ID = "cnr-armed-style";

const ARMED_CSS = `
#cnr-armed-bar {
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
  border: 1px solid #ff7a45;
  background: var(--comfy-menu-bg, #1f1f23);
  color: var(--input-text, #eaeaea);
  font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  font-size: 12.5px;
  box-shadow: 0 8px 26px rgba(0,0,0,0.45), 0 0 0 3px rgba(255,122,69,0.14);
  pointer-events: none;
  user-select: none;
  animation: cnr-in 0.14s ease-out;
}
@keyframes cnr-in {
  from { opacity: 0; transform: translateX(-50%) translateY(-6px); }
  to   { opacity: 1; transform: translateX(-50%) translateY(0); }
}
#cnr-armed-bar .cnr-dot {
  width: 8px; height: 8px; border-radius: 50%;
  background: #ff7a45;
  box-shadow: 0 0 0 0 rgba(255,122,69,0.7);
  animation: cnr-pulse 1.1s infinite;
  flex: none;
}
@keyframes cnr-pulse {
  0%   { box-shadow: 0 0 0 0 rgba(255,122,69,0.65); }
  70%  { box-shadow: 0 0 0 7px rgba(255,122,69,0); }
  100% { box-shadow: 0 0 0 0 rgba(255,122,69,0); }
}
#cnr-armed-bar .cnr-msg { font-size: 13px; font-weight: 600; }
#cnr-armed-bar .cnr-body { display: flex; flex-direction: column; gap: 3px; }
#cnr-armed-bar .cnr-sub {
  font-size: 11px;
  opacity: 0.62;
  max-width: 56vw;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#cnr-armed-bar .cnr-key {
  display: inline-block;
  padding: 0 4px;
  margin: 0 1px;
  border: 1px solid rgba(140,140,140,0.45);
  border-radius: 3px;
  font-size: 10px;
  line-height: 14px;
}
/* version badge */
#cnr-armed-bar .cnr-ver {
  align-self: flex-start;
  font-size: 10px;
  opacity: 0.34;
  letter-spacing: 0.02em;
}
#cnr-armed-bar .cnr-arm-chk {
  pointer-events: auto;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 6px;
  border: 1px solid rgba(140,140,140,0.4);
  font-size: 11.5px;
  white-space: nowrap;
  user-select: none;
}
#cnr-armed-bar .cnr-arm-chk:hover { background: rgba(255,255,255,0.08); }
#cnr-armed-bar .cnr-arm-chk input { cursor: pointer; margin: 0; }

/* ---- direction choice bar (both nodes wired) ---- */
#cnr-choice {
  position: fixed;
  z-index: 100000;
  width: 320px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 11px 12px 9px;
  border-radius: 10px;
  border: 1px solid #ff7a45;
  background: var(--comfy-menu-bg, #1f1f23);
  color: var(--input-text, #eaeaea);
  font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  font-size: 12.5px;
  box-shadow: 0 10px 30px rgba(0,0,0,0.5), 0 0 0 3px rgba(255,122,69,0.14);
  user-select: none;
  animation: cnr-in-choice 0.12s ease-out;
}
@keyframes cnr-in-choice {
  from { opacity: 0; transform: translateY(-5px); }
  to   { opacity: 1; transform: translateY(0); }
}
#cnr-choice .cnr-choice-title {
  font-size: 12px;
  font-weight: 700;
  opacity: 0.92;
  margin-bottom: 1px;
}
#cnr-choice .cnr-choice-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  width: 100%;
  padding: 7px 9px;
  border-radius: 7px;
  border: 1px solid rgba(255,122,69,0.45);
  background: rgba(255,122,69,0.09);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.1s, border-color 0.1s;
}
#cnr-choice .cnr-choice-btn:hover {
  background: rgba(255,122,69,0.2);
  border-color: #ff7a45;
}
#cnr-choice .cnr-choice-btn .cnr-choice-main { font-weight: 600; }
#cnr-choice .cnr-choice-btn .cnr-choice-sub {
  font-size: 11px;
  opacity: 0.6;
  line-height: 1.35;
}
#cnr-choice .cnr-choice-hint {
  font-size: 11px;
  opacity: 0.5;
  margin-top: 1px;
}
#cnr-choice .cnr-choice-hint b { font-weight: 600; opacity: 0.85; }

`;

let armed = null; // { oldNodes, handler, keyHandler, el }

function ensureArmedStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = ARMED_CSS;
  document.head.appendChild(s);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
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
    console.warn(LOG, "点击定位失败", err);
    return null;
  }
}

function showArmedBar(oldNodes) {
  document.getElementById(BAR_ID)?.remove();
  ensureArmedStyle();

  const names = oldNodes.map((n) => n.title || n.type);
  const preview =
    names.length <= 2
      ? names.join("、")
      : `${names.slice(0, 2).join("、")} 等 ${names.length} 个`;

  const chainHint = oldNodes.length > 1 ? tr("　·　多个节点将按从左到右串成一条链") : "";

  const bar = document.createElement("div");
  bar.id = BAR_ID;
  bar.innerHTML = `
    <span class="cnr-dot"></span>
    <div class="cnr-body">
      <div class="cnr-msg">${tr("左键点另一个节点，立即替换")}</div>
      <div class="cnr-sub">
        ${tr("已选：")}${escapeHtml(preview)}${chainHint}　·　${tr("取消：")}<span class="cnr-key">Esc</span> / ${tr("右键 / 点空白")}
      </div>
    </div>
    <span class="cnr-ver">v${VERSION}</span>
    <label class="cnr-arm-chk" title="${tr("点节点前先决定用不用预览")}">
      <input type="checkbox" id="cnr-arm-preview" ${previewSettingOn() ? "checked" : ""}> ${tr("开启预览")}
    </label>
  `;
  document.body.appendChild(bar);
  bar.querySelector("#cnr-arm-preview")?.addEventListener("change", (e) => {
    setPreviewSetting(!!e.target.checked);
    e.stopPropagation();
  });
  bar.querySelector("#cnr-arm-preview")?.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
  });
}



const CHOICE_ID = "cnr-choice";
const CHOICE_TIMEOUT = 25000;
let choice = null; // { root, onDown, onKey, timer }

function closeChoice() {
  if (!choice) return;
  const { root, onDown, onKey, timer } = choice;
  choice = null;
  try {
    clearTimeout(timer);
  } catch (err) {
    /* ignore */
  }
  document.removeEventListener("pointerdown", onDown, true);
  window.removeEventListener("keydown", onKey, true);
  try {
    root?.remove();
  } catch (err) {
    /* ignore */
  }
}




function placeNearMouse(root, at) {
  try {
    const rect = root.getBoundingClientRect();
    const px = at?.x ?? window.innerWidth / 2;
    const py = at?.y ?? window.innerHeight / 2;
    let left = px + 14;
    let top = py + 14;
    if (left + rect.width > window.innerWidth - 8) left = px - rect.width - 14;
    if (top + rect.height > window.innerHeight - 8) top = py - rect.height - 14;
    root.style.left = `${Math.max(8, Math.round(left))}px`;
    root.style.top = `${Math.max(8, Math.round(top))}px`;
  } catch (err) {
    /* ignore */
  }
}


function askDirection(armedNode, clickedNode, at) {
  closeChoice();
  ensureArmedStyle();

  const nameA = displayName(armedNode);
  const nameB = displayName(clickedNode);
  const cntA = linkCountOf(armedNode);
  const cntB = linkCountOf(clickedNode);



  const names = { A: escapeHtml(nameA), B: escapeHtml(nameB) };
  const mainFirst = fillTpl(tr("用「{B}」替换「{A}」"), names);
  const mainSecond = fillTpl(tr("用「{A}」替换「{B}」"), names);

  const root = document.createElement("div");
  root.id = CHOICE_ID;
  root.innerHTML = `
    <div class="cnr-choice-title">${tr("两个节点都有连线，往哪边接？")}</div>
    <button class="cnr-choice-btn" data-pick="first">
      <span class="cnr-choice-main">${mainFirst}</span>
      <span class="cnr-choice-sub">${fillTpl(
        tr("{A}（{NA} 根线）全交给 {B}（{NB} 根线），{A} 留在画布上"),
        { ...names, NA: cntA, NB: cntB }
      )}</span>
    </button>
    <button class="cnr-choice-btn" data-pick="second">
      <span class="cnr-choice-main">${mainSecond}</span>
      <span class="cnr-choice-sub">${fillTpl(
        tr("{B}（{NB} 根线）全交给 {A}（{NA} 根线），{B} 留在画布上"),
        { ...names, NA: cntA, NB: cntB }
      )}</span>
    </button>
    <div class="cnr-choice-hint"><b>Enter</b> ${tr("第一项")}　·　<b>Esc</b> ${tr("取消")}</div>
  `;
  document.body.appendChild(root);


  placeNearMouse(root, at);

  const run = (which) => {
    closeChoice();
    if (which === "second") previewReplace(clickedNode, armedNode, "方向：按你选的来（反接）");
    else previewReplace(armedNode, clickedNode, "");
  };

  const onDown = (e) => {
    if (root.contains(e.target)) return;
    closeChoice();
  };
  const onKey = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeChoice();
      return;
    }
    if (e.key === "Enter" || e.key === "NumpadEnter") {
      e.preventDefault();
      e.stopPropagation();
      run("first");
    }
  };

  root.addEventListener("click", (e) => {
    const btn = e.target?.closest?.(".cnr-choice-btn");
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    run(btn.dataset.pick);
  });

  document.addEventListener("pointerdown", onDown, true);
  window.addEventListener("keydown", onKey, true);

  choice = {
    root,
    onDown,
    onKey,
    timer: setTimeout(() => closeChoice(), CHOICE_TIMEOUT),
  };
}


function askMode(nodes, newNode, at) {
  closeChoice();
  ensureArmedStyle();

  const count = nodes.length;
  const nameNew = displayName(newNode);

  const root = document.createElement("div");
  root.id = CHOICE_ID;
  root.innerHTML = `
    <div class="cnr-choice-title">${fillTpl(tr("选中的 {N} 个节点，怎么换？"), { N: count })}</div>
    <button class="cnr-choice-btn" data-pick="merge">
      <span class="cnr-choice-main">${fillTpl(tr("合并成一个 · 用「{X}」顶掉这 {N} 个"), {
        X: escapeHtml(nameNew),
        N: count,
      })}</span>
    </button>
    <button class="cnr-choice-btn" data-pick="split">
      <span class="cnr-choice-main">${tr("分别替换 · 每个都换成同款")}</span>
    </button>
    <div class="cnr-choice-hint"><b>Enter</b> ${tr("第一项")}　·　<b>Esc</b> ${tr("取消")}</div>
  `;
  document.body.appendChild(root);


  placeNearMouse(root, at);
  
  const run = (which) => {
    closeChoice();
    if (which === "merge") mergeReplace(nodes, newNode);
    else batchReplace(nodes, newNode);
  };

  const onDown = (e) => {
    if (root.contains(e.target)) return;
    closeChoice();
  };
  const onKey = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeChoice();
      return;
    }
    if (e.key === "Enter" || e.key === "NumpadEnter") {
      e.preventDefault();
      e.stopPropagation();
      run("merge");
    }
  };

  root.addEventListener("click", (e) => {
    const btn = e.target?.closest?.(".cnr-choice-btn");
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    run(btn.dataset.pick);
  });

  document.addEventListener("pointerdown", onDown, true);
  window.addEventListener("keydown", onKey, true);

  choice = {
    root,
    onDown,
    onKey,
    timer: setTimeout(() => closeChoice(), CHOICE_TIMEOUT),
  };
}



const MARK_STATE = Symbol("cnr-mark");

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
        /* ignore */
      }
    }
    const o = opts || {};
    const LGg = LG();
    const h =
      typeof o.title_height === "number"
        ? o.title_height
        : (LGg && LGg.NODE_TITLE_HEIGHT) || 30;
    const size = typeof o.box_size === "number" ? o.box_size : 10;
    try {
      ctx.beginPath();
      ctx.fillStyle = MARK_COLOR;
      ctx.arc(h * 0.5, h * -0.5, size * 0.5, 0, Math.PI * 2);
      ctx.fill();
    } catch (err) {
      /* ignore */
    }
  };

  n.setDirtyCanvas?.(true, true);
  return true;
}

function unmarkNode(n) {
  const st = n?.[MARK_STATE];
  if (!st) return false;
  try {
    if (st.had) n.onDrawTitleBox = st.prev;
    else delete n.onDrawTitleBox;
  } catch (err) {
    /* ignore */
  }
  delete n[MARK_STATE];
  n.setDirtyCanvas?.(true, true);
  return true;
}


function cleanBakedMarks(graph) {
  let count = 0;
  for (const n of graph?._nodes ?? []) {
    if (!n) continue;
    if (String(n.boxcolor ?? "").toLowerCase() === MARK_COLOR) {
      n.boxcolor = null;
      n.setDirtyCanvas?.(true, true);
      count++;
    }
  }
  return count;
}

function disarm() {
  if (!armed) return;
  const { oldNodes, handler, keyHandler, el } = armed;
  armed = null;
  closeChoice();

  if (el) {
    try {
      el.removeEventListener("pointerdown", handler, true);
      el.style.cursor = "";
    } catch (err) {
      /* ignore */
    }
  }
  if (keyHandler) window.removeEventListener("keydown", keyHandler, true);

  for (const n of oldNodes) {
    unmarkNode(n);
  }

  document.getElementById(BAR_ID)?.remove();
  app.canvas?.setDirty?.(true, true);
}


function arm(contextNode) {
  disarm();
  closeChoice();

  const sel = selectedNodes();
  const selIds = new Set(sel.map((n) => n.id));

  let olds;
  if (contextNode && selIds.has(contextNode.id)) {

    olds = sel;
  } else if (contextNode) {
    olds = [contextNode];
  } else {
    olds = sel;
  }

  olds = olds.filter(Boolean);
  if (!olds.length) {
    toast("info", "先选中要被替换的节点", "选中后再右键它。", 5000);
    return;
  }

  const el = canvasElement();
  if (!el) {
    toast("error", "找不到画布", "无法进入替换模式。");
    return;
  }


  cleanBakedMarks(app.graph);
  for (const n of olds) markNode(n);


  const handler = (e) => {
    if (e.button === 2) {
      disarm();
      return;
    }
    if (e.button !== 0) return;

    const node = pickNodeAt(e, el);

    if (!node) {
      disarm();
      return;
    }


    if (olds.some((o) => o.id === node.id)) {


      if (olds.length === 2 && orderPair(olds[0], olds[1], app.graph)) {
        const [x, y] = olds;
        disarm();
        swapOrder(x, y);
      }
      return;
    }

    const targets = [...olds];
    const at = { x: e.clientX, y: e.clientY };
    disarm();

    routeReplace(targets, node, at);
  };


  const keyHandler = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      disarm();
    }
  };

  el.addEventListener("pointerdown", handler, true);
  window.addEventListener("keydown", keyHandler, true);
  try {
    el.style.cursor = "crosshair";
  } catch (err) {
    /* ignore */
  }

  armed = { oldNodes: olds, handler, keyHandler, el };
  showArmedBar(olds);
  app.canvas?.setDirty?.(true, true);
}




function routeReplace(olds, clicked, at) {
  if (!olds.length || !clicked) return false;


  if (olds.length > 1) {
    const oldLinks = olds.reduce((sum, n) => sum + linkCountOf(n), 0);


    if (oldLinks === 0 && linkCountOf(clicked) > 0) {
      return chainReplace(olds, clicked);
    }


    if (oldLinks === 0) {
      toast(
        "warn",
        "这批节点都没连线",
        "没有线可以接管。要么点一个有连线的节点让它串成链，"
          + "要么先框选要换掉的那批（它们得是有连线的）。",
        9000,
      );
      return false;
    }


    askMode(olds, clicked, at);
    return true;
  }

  const a = olds[0];
  const b = clicked;
  if (a.id === b.id) return false;

  const linkA = linkCountOf(a);
  const linkB = linkCountOf(b);


  if (linkA === 0 && linkB === 0) {
    return previewReplace(a, b, "");
  }


  if (linkA === 0 && linkB > 0) {
    return previewReplace(b, a, "方向已自动反过来（有连线的一方才被接管）");
  }


  if (linkA > 0 && linkB > 0) {


    if (orderPair(a, b, app.graph)) {
      swapOrder(a, b);
      return true;
    }

    askDirection(a, b, at);
    return true;
  }


  return previewReplace(a, b, "");
}



const CHAIN_GAP = 60;


function widthOf(node) {
  const w = node?.size?.[0];
  return Number.isFinite(w) && w > 0 ? w : 240;
}


function findFreeSlot(node, isInput, type, used) {
  const slots = (isInput ? node.inputs : node.outputs) ?? [];
  for (let i = 0; i < slots.length; i++) {
    if (used?.has(i)) continue;
    const s = slots[i];
    if (!s) continue;
    const free = isInput ? s.link === null || s.link === undefined : (s.links?.length ?? 0) === 0;
    if (!free) continue;
    if (!compatible(s.type, type)) continue;
    return i;
  }
  return -1;
}




const PARAM_TYPES = new Set(["FLOAT", "INT", "STRING", "BOOLEAN", "COMBO"]);

function isDataPort(slot) {
  if (!slot) return false;
  if (slot.widget) return false;
  // 2026-12-02 修复：节点自己明确标了 widget:false（说明这槡位真的不是手填控件），就直接信这个，
  // 不要再用类型字符串去猜。之前的坏处：切换类节点接上任意一条「数字/文字/布尔值」的线后，
  // 端口类型会收窄成 INT/STRING/BOOLEAN，哪怕 widget 明明是 false（真机实测过），也会被下面
  // 这条类型猜测规则误判成"手填控件"而排除掉——这是切换节点替换连续三次真机失败里的第一个根因。
  // 只有 widget 这个标记本身缺失（undefined，节点没声明）时，才退回去用类型字符串猜。
  if (slot.widget === false) return true;
  return typeTokens(slot.type).every((x) => !PARAM_TYPES.has(String(x).toUpperCase()));
}


function upstreamPool(newNode, graph, maxDepth = 6) {
  const out = [];
  if (!newNode || !graph) return out;

  const seen = new Set([newNode.id]);
  let frontier = [newNode];

  for (let d = 0; d < maxDepth && frontier.length; d++) {
    const next = [];
    for (const n of frontier) {
      for (const s of n.inputs ?? []) {
        if (!s || !isDataPort(s)) continue;
        const l = getLink(graph, s.link);
        if (!l) continue;
        const up = graph.getNodeById(l.origin_id);
        if (!up || seen.has(up.id)) continue;
        seen.add(up.id);
        out.push(up);
        next.push(up);
      }
    }
    frontier = next;
  }

  return out;
}


function topUpInputs(newNode, graph) {
  const res = { added: 0, pairs: [] };
  if (!newNode || !graph) return res;

  // 2026-12-03：切换类节点（输入侧动态）天生永远留着一个自动长出的空槡位，这个功能一看到
  // 空槡位就会顺着上游摸、摸到合适的就接上、接上又会让切换节点自动再长一个新空槡位——真机
  // 复测在一个 227 节点的大工作流上实测到，这样一路摸下去能把 4 个真实槡位越摸越长到 20 个，
  // 多出来的 15 条全是跟这次替换毫无关系、顺着图里摸到的"亲戚"节点。这个功能是给合并/串联
  // 这类小场景设计的，对切换类节点的"天生留空"机制完全不适用，直接跳过。
  if (isSwitchLikeInputNode(newNode)) return res;

  const slots = newNode.inputs ?? [];
  if (!slots.length) return res;


  const sources = upstreamPool(newNode, graph, 6);
  if (!sources.length) return res;

  const taken = new Set();
  slots.forEach((s, i) => {
    if (s?.link !== null && s?.link !== undefined && s?.link !== -1) taken.add(i);
  });

  for (const src of sources) {
    (src.outputs ?? []).forEach((out, oi) => {
      if (!out?.type || !isDataPort(out)) return;




      const canOut = (newNode.outputs ?? []).some((s) => compatible(s?.type, out.type));
      if (!canOut) return;


      const ids = Array.isArray(out.links) ? out.links : [];
      const already = ids.some((id) => {
        const l = getLink(graph, id);
        return l && l.target_id === newNode.id;
      });
      if (already) return;

      const idx = slots.findIndex(
        (s, i) =>
          !taken.has(i)
          && (s?.link === null || s?.link === undefined || s?.link === -1)
          && isDataPort(s)
          && compatible(s?.type, out?.type),
      );
      if (idx < 0) return;

      taken.add(idx);
      try {
        src.connect(oi, newNode, idx);
        res.added++;
        res.pairs.push({
          from: `${displayName(src)}#${src.id}.out[${oi}]`,
          to: `${slots[idx].name}(in[${idx}])`,
          type: String(out.type),
        });
      } catch (err) {
        console.warn(LOG, "补连失败", srcId, oi, "→", newNode.id, idx, err);
      }
    });
  }

  return res;
}



function downstreamPool(startIds, newNode, graph, maxDepth = 4) {
  const out = [];
  const seen = new Set([newNode?.id]);
  let frontier = [];

  for (const id of startIds ?? []) {
    if (seen.has(id)) continue;
    const n = graph.getNodeById(id);
    if (!n) continue;
    seen.add(id);
    out.push(n);
    frontier.push(n);
  }

  for (let d = 1; d < maxDepth && frontier.length; d++) {
    const next = [];
    for (const n of frontier) {
      for (const o of n.outputs ?? []) {
        if (!isDataPort(o)) continue;
        for (const id of o?.links ?? []) {
          const l = getLink(graph, id);
          if (!l || seen.has(l.target_id)) continue;
          const t = graph.getNodeById(l.target_id);
          if (!t) continue;
          seen.add(t.id);
          out.push(t);
          next.push(t);
        }
      }
    }
    frontier = next;
  }

  return out;
}

function topUpOutputs(newNode, snap, graph, excludeIds) {
  const res = { added: 0, bridged: 0, pairs: [] };
  if (!newNode || !graph || !snap) return res;

  // 2026-12-03：和 topUpInputs 对称的同一个根因——反向切换这类"输出侧动态"的节点，天生永远
  // 留着一个自动长出的空输出口，这个"补连"功能一看到空输出口就会顺着下游摸、摸到合适的就接、
  // 接上又会自动再长一个新空口，一样有越摸越长、接上一堆不相关节点的风险。虽然这次真机复测
  // 暴出的是输入侧，但同一个根因对输出侧同样成立，一起跳过。
  if (isSwitchLikeOutputNode(newNode)) return res;

  const exclude = excludeIds ?? new Set();

  const directDown = [...new Set((snap.outs ?? []).map((o) => o.targetId))]
    .filter((id) => id !== newNode.id && !exclude.has(id));
  if (!directDown.length) return res;


  const downs = downstreamPool(directDown, newNode, graph, 4).filter((d) => !exclude.has(d.id));



  //



  const ups = new Set(upstreamPool(newNode, graph, 6).map((n) => n.id));



  const freeOuts = [];
  (newNode.outputs ?? []).forEach((s, i) => {
    if (!s?.type || !isDataPort(s)) return;
    freeOuts.push({ i, type: s.type, used: Array.isArray(s.links) ? s.links.length : 0 });
  });
  freeOuts.sort((a, b) => a.used - b.used);
  if (!freeOuts.length) return res;

  for (const d of downs) {

    (d.inputs ?? []).forEach((slot, si) => {
      if (!isDataPort(slot)) return;
      const t = slot?.type;
      if (!t) return;

      const pick = freeOuts.find((o) => compatible(t, o.type));
      if (!pick) return;

      const cur = getLink(graph, slot?.link);


      if (cur) {
        if (cur.origin_id === newNode.id || !ups.has(cur.origin_id)) return;

        const srcNode = graph.getNodeById(cur.origin_id);
        const srcSlot = cur.origin_slot;

        try {
          d.disconnectInput(si);
        } catch (err) {
          return;
        }
        try {
          newNode.connect(pick.i, d, si);
          res.bridged++;
          res.pairs.push({
            to: `${displayName(d)}#${d.id}.${slot.name}`,
            type: String(t),
            how: "改接",
          });
        } catch (err) {

          try {
            srcNode?.connect(srcSlot, d, si);
          } catch (err2) {
            /* ignore */
          }
          console.warn(LOG, "下游改接失败，已还原", d.id, si, err);
        }
        return;
      }


      try {
        newNode.connect(pick.i, d, si);
        res.added++;
        res.pairs.push({
          to: `${displayName(d)}#${d.id}.${slot.name}`,
          type: String(t),
          how: "补空",
        });
      } catch (err) {
        console.warn(LOG, "下游补连失败", d.id, si, err);
      }
    });
  }

  return res;
}


function chainReplace(chainNodes, oldNode) {
  const graph = app.graph;
  if (!graph || !oldNode) return false;

  const chain = [...chainNodes]
    .filter((n) => n && n.id !== oldNode.id)
    .sort((a, b) => a.pos[0] - b.pos[0] || a.pos[1] - b.pos[1]);

  if (!chain.length) return false;
  if (chain.length === 1) return replaceWithNode(oldNode, chain[0]);


  const inRecs = [];
  (oldNode.inputs ?? []).forEach((slot, i) => {
    const l = getLink(graph, slot?.link);
    if (!l) return;
    const type = l.type ?? slot?.type ?? "*";
    inRecs.push({
      slot: i,
      originId: l.origin_id,
      originSlot: l.origin_slot,
      type,
      key: typeTokens(type).sort().join(","),
    });
  });

  const outRecs = [];
  (oldNode.outputs ?? []).forEach((slot, i) => {
    for (const id of Array.isArray(slot?.links) ? slot.links : []) {
      const l = getLink(graph, id);
      if (!l) continue;
      const type = l.type ?? slot?.type ?? "*";
      outRecs.push({
        slot: i,
        targetId: l.target_id,
        targetSlot: l.target_slot,
        type,
        key: typeTokens(type).sort().join(","),
      });
    }
  });

  const keys = [...new Set([...inRecs, ...outRecs].map((r) => r.key))];
  if (!keys.length) {
    toast("info", "没有线可以接管", `${displayName(oldNode)} 身上没有连线。`, 4500);
    return false;
  }

  const last = chain.length - 1;
  const oldPos = [oldNode.pos[0], oldNode.pos[1]];
  const firstOldPos = [chain[0].pos[0], chain[0].pos[1]];

  const usedIn = new Map(chain.map((n) => [n.id, new Set()]));
  const usedOut = new Map(chain.map((n) => [n.id, new Set()]));


  const beforeText = dumpText([...chain, oldNode], graph);

  let madeIn = 0;
  let madeOut = 0;
  let failIn = 0;
  let failOut = 0;
  const skipped = [];
  const detoured = [];

  beginChange();

  try {

    let x = oldPos[0];
    for (let i = last; i >= 0; i--) {
      chain[i].pos = [x, oldPos[1]];
      x -= widthOf(chain[i]) + CHAIN_GAP;
    }
    oldNode.pos = firstOldPos;


    for (const key of keys) {
      const ins = inRecs.filter((r) => r.key === key);
      const outs = outRecs.filter((r) => r.key === key);
      const type = ins[0]?.type ?? outs[0]?.type ?? "*";


      const planIn = new Array(chain.length).fill(-1);
      const planOut = new Array(chain.length).fill(-1);
      const carriers = [];

      for (let i = 0; i < chain.length; i++) {
        const n = chain[i];
        const needIn = i > 0 || ins.length > 0;
        const needOut = i < last || outs.length > 0;

        const ii = needIn ? findFreeSlot(n, true, type, usedIn.get(n.id)) : -1;
        const oi = findFreeSlot(n, false, type, usedOut.get(n.id));


        if (needIn && ii < 0) continue;
        if (needOut && oi < 0) continue;

        planIn[i] = ii;
        planOut[i] = oi < 0 ? -1 : oi;
        carriers.push(i);
      }

      if (!carriers.length) {

        skipped.push({ key, type: String(type), node: "链上没有这种口子" });
        continue;
      }

      if (carriers.length < chain.length) {
        detoured.push({
          type: String(type),
          nodes: chain.filter((_n, i) => !carriers.includes(i)).map(displayName),
        });
      }

      const head = carriers[0];
      const tail = carriers[carriers.length - 1];


      for (const i of carriers) {
        if (planIn[i] >= 0) usedIn.get(chain[i].id).add(planIn[i]);
        if (planOut[i] >= 0) usedOut.get(chain[i].id).add(planOut[i]);
      }


      for (const r of ins) {
        if (r.originId === chain[head].id) continue;
        try {
          oldNode.disconnectInput(r.slot);
        } catch (err) {
          /* ignore */
        }
      }
      for (const r of outs) {
        if (r.targetId === chain[tail].id) continue;
        try {
          oldNode.disconnectOutput(r.slot);
        } catch (err) {
          /* ignore */
        }
      }


      for (const r of ins) {
        const src = graph.getNodeById(r.originId);
        if (!src) {
          failIn++;
          continue;
        }
        try {
          src.connect(r.originSlot, chain[head], planIn[head]);
          madeIn++;
        } catch (err) {
          console.warn(LOG, "串联：上游连接失败", r.type, err);
          failIn++;
        }
      }


      for (let k = 1; k < carriers.length; k++) {
        const prev = carriers[k - 1];
        const cur = carriers[k];
        try {
          chain[prev].connect(planOut[prev], chain[cur], planIn[cur]);
        } catch (err) {
          console.warn(LOG, "串联：链内连接失败", prev, "→", cur, String(type), err);
        }
      }


      for (const r of outs) {
        const tgt = graph.getNodeById(r.targetId);
        if (!tgt) {
          failOut++;
          continue;
        }
        try {
          chain[tail].connect(planOut[tail], tgt, r.targetSlot);
          madeOut++;
        } catch (err) {
          console.warn(LOG, "串联：下游连接失败", r.type, err);
          failOut++;
        }
      }
    }



    const cutDead = cutDanglingInputs(oldNode, graph, new Set(skipped.map((s) => s.key)));
    const skippedLive = skipped.filter((s) => !cutDead.some((c) => c.key === s.key));


    let topAdded = 0;
    const topPairs = [];
    for (const n of chain) {
      const t = topUpInputs(n, graph);
      topAdded += t.added;
      topPairs.push(...t.pairs);
    }

    for (const n of chain) n.setDirtyCanvas?.(true, true);
    oldNode.setDirtyCanvas?.(true, true);
    graph.setDirtyCanvas?.(true, true);
    app.canvas?.setDirty?.(true, true);

    try {
      app.canvas?.selectNode?.(chain[last], false);
    } catch (err) {
      try {
        if (app.canvas) app.canvas.selected_nodes = { [chain[last].id]: chain[last] };
      } catch (err2) {
        /* ignore */
      }
    }


    const names = chain.map(displayName);
    const flow = names.length <= 3 ? names.join(" → ") : `${names.slice(0, 2).join(" → ")} → … → ${names[last]}`;
    const parts = [`${flow}`, `接管 ${displayName(oldNode)} 的线：输入 ${madeIn}/${inRecs.length} · 输出 ${madeOut}/${outRecs.length}`];

    const reportCopied = publishReport(
      "串联替换",
      `链：${flow}　← 顶替 ${displayName(oldNode)}#${oldNode.id}`,
      [
        `结果：输入 ${madeIn}/${inRecs.length} · 输出 ${madeOut}/${outRecs.length}`,
        `跳过的类型：${skippedLive.length ? skippedLive.map((s) => `${s.type}(${s.node})`).join("、") : "无"}`,
        `跨过的节点：${detoured.length ? detoured.map((d) => `${d.type} 跳过 ${d.nodes.join("/")}`).join("、") : "无"}`,
        `断开的悬空线：${cutDead.length ? `${cutLabel(cutDead)}（${cutDead.length} 条）` : "无"}`,
        `失败条数：in ${failIn} · out ${failOut}`,
        "",
        "【替换前】",
        beforeText,
        "【替换后】",
        dumpText([...chain, oldNode], graph),
      ],
    );
    if (reportCopied) parts.push("连线报告已复制到剪贴板");
    if (topAdded) parts.push(`补连 ${topAdded} 条空口（${topPairs.map((p) => p.type).join("、")}）`);
    if (cutDead.length) parts.push(`断开了 ${cutDead.length} 条没下游的悬空线（${cutLabel(cutDead)}）`);

    if (skippedLive.length) {
      const uniq = [...new Set(skippedLive.map((s) => `${s.type}（${s.node}）`))];
      toast(
        "warn",
        `已串成 ${chain.length} 个节点的链，但有 ${skippedLive.length} 类线没接`,
        [...parts, `整类留在旧节点：${uniq.join("、")}`].join(" · "),
        11000,
      );
    } else if (failIn || failOut) {
      toast("warn", "串联完成，但部分连线没接上", [...parts, `没接上 ${failIn + failOut} 条`].join(" · "), 9000);
    } else {
      const byPass = detoured.length
        ? [`跨过：${detoured.map((d) => `${d.type} 跳过 ${d.nodes.join("/")}`).join("、")}`]
        : [];
      toast(
        "success",
        `已把 ${chain.length} 个节点串成一条链，顶替 ${displayName(oldNode)}`,
        [...parts, ...byPass].join(" · "),
        5500,
      );
    }

    console.log(LOG, "串联替换", { chain: names, old: displayName(oldNode), inRecs, outRecs, skipped });

    return true;
  } catch (err) {
    console.error(LOG, "串联替换出错", err);
    toast("error", "串联替换失败", String(err?.message ?? err));
    return false;
  } finally {
    endChange();
  }
}




function mergeReplace(nodes, newNode) {
  const graph = app.graph;
  if (!graph || !newNode || !nodes?.length) return false;

  const list = nodes.filter((n) => n && n.id !== newNode.id);
  if (!list.length) return false;
  if (list.length === 1) return replaceWithNode(list[0], newNode);

  const set = new Set(list.map((n) => n.id));


  const extIns = [];
  const extOuts = [];
  for (const n of list) {
    (n.inputs ?? []).forEach((s, i) => {
      const l = getLink(graph, s?.link);
      if (!l || set.has(l.origin_id)) return;
      extIns.push({ originId: l.origin_id, originSlot: l.origin_slot, type: l.type ?? s?.type, name: s?.name });
    });
    (n.outputs ?? []).forEach((s, i) => {
      for (const id of Array.isArray(s?.links) ? s.links : []) {
        const l = getLink(graph, id);
        if (!l || set.has(l.target_id)) return;
        extOuts.push({ targetId: l.target_id, targetSlot: l.target_slot, type: l.type ?? s?.type, name: s?.name });
      }
    });
  }

  if (!extIns.length && !extOuts.length) {
    toast("warn", "这批节点没有对外的连线", "它们只和彼此连着，合并后没有线可接。图没有改动。", 9000);
    return false;
  }

  const beforeText = dumpText([...list, newNode], graph);


  const right = [...list].sort((a, b) => (b.pos[0] + widthOf(b)) - (a.pos[0] + widthOf(a)))[0];
  const newPos = [right.pos[0], right.pos[1]];
  const rightOldPos = [newNode.pos[0], newNode.pos[1]];

  beginChange();
  try {
    newNode.pos = newPos;
    right.pos = rightOldPos;


    for (const n of list) {
      (n.inputs ?? []).forEach((s, i) => {
        if (s?.link === null || s?.link === undefined) return;
        try {
          n.disconnectInput(i);
        } catch (err) {
          /* ignore */
        }
      });
      (n.outputs ?? []).forEach((s, i) => {
        if (!Array.isArray(s?.links) || !s.links.length) return;
        try {
          n.disconnectOutput(i);
        } catch (err) {
          /* ignore */
        }
      });
    }


    let inDone = 0;
    let outDone = 0;
    let fail = 0;
    const usedIn = new Set();
    const seenIn = new Set();

    for (const r of extIns) {
      if (!r.type) {
        fail++;
        continue;
      }
      const key = `${r.originId}:${r.originSlot}:${typeKeyOf(r.type)}`;
      if (seenIn.has(key)) continue;
      seenIn.add(key);

      const src = graph.getNodeById(r.originId);
      if (!src) {
        fail++;
        continue;
      }

      const idx = (newNode.inputs ?? []).findIndex((s, i) => !usedIn.has(i) && compatible(s?.type, r.type));
      if (idx < 0) {
        fail++;
        continue;
      }
      usedIn.add(idx);

      try {
        const existing = newNode.inputs?.[idx]?.link;
        if (existing !== null && existing !== undefined) newNode.disconnectInput(idx);
      } catch (err) {
        /* ignore */
      }

      try {
        src.connect(r.originSlot, newNode, idx);
        inDone++;
      } catch (err) {
        console.warn(LOG, "合并：上游连接失败", r, err);
        fail++;
      }
    }


    const outSlotByKey = new Map();

    for (const r of extOuts) {
      if (!r.type) {
        fail++;
        continue;
      }
      const key = typeKeyOf(r.type);
      let idx = outSlotByKey.get(key);
      if (idx === undefined) {
        idx = (newNode.outputs ?? []).findIndex((s) => compatible(s?.type, r.type));
        outSlotByKey.set(key, idx);
      }
      if (idx < 0) {
        fail++;
        continue;
      }

      const tgt = graph.getNodeById(r.targetId);
      if (!tgt) {
        fail++;
        continue;
      }

      try {
        newNode.connect(idx, tgt, r.targetSlot);
        outDone++;
      } catch (err) {
        console.warn(LOG, "合并：下游连接失败", r, err);
        fail++;
      }
    }


    const top = topUpInputs(newNode, graph);

    for (const n of [newNode, ...list]) n.setDirtyCanvas?.(true, true);
    graph.setDirtyCanvas?.(true, true);
    app.canvas?.setDirty?.(true, true);

    try {
      app.canvas?.selectNode?.(newNode, false);
    } catch (err) {
      /* ignore */
    }


    const names = list.map(displayName);
    const flow = names.length <= 3 ? names.join(" + ") : `${names.slice(0, 2).join(" + ")} 等 ${names.length} 个`;
    const parts = [
      `${flow} → ${displayName(newNode)}`,
      `外部连线 输入 ${inDone}/${extIns.length} · 输出 ${outDone}/${extOuts.length}`,
    ];
    if (top.added) parts.push(`补连 ${top.added} 条（${top.pairs.map((p) => p.type).join("、")}）`);

    const reportCopied = publishReport(
      "合并替换",
      `${flow} → ${displayName(newNode)}#${newNode.id}`,
      [
        `结果：外部输入 ${inDone}/${extIns.length} · 外部输出 ${outDone}/${extOuts.length}`,
        `没接上的条数：${fail}`,
        `补连：${top.added ? top.pairs.map((p) => `${p.from} → ${p.to}`).join("、") : "无"}`,
        "",
        "【替换前】",
        beforeText,
        "【替换后】",
        dumpText([newNode, ...list], graph),
      ],
    );
    if (reportCopied) parts.push("连线报告已复制到剪贴板");

    if (fail) {
      toast("warn", "合并完成，但部分连线没接上", [...parts, `没接上 ${fail} 条`].join(" · "), 10000);
    } else {
      toast("success", `已用 1 个节点合并顶替 ${list.length} 个`, parts.join(" · "), 7000);
    }

    console.log(LOG, "合并替换", { merged: names, into: displayName(newNode), extIns, extOuts, topUp: top });
    return true;
  } catch (err) {
    console.error(LOG, "合并替换出错", err);
    toast("error", "合并替换失败", String(err?.message ?? err));
    return false;
  } finally {
    endChange();
  }
}




function isUpstreamOf(upper, lower, graph) {
  if (!upper || !lower || !graph || upper.id === lower.id) return false;

  const seen = new Set([lower.id]);
  const stack = [lower];
  let guard = 0;

  while (stack.length && guard++ < 4000) {
    const n = stack.pop();
    for (const s of n?.inputs ?? []) {
      const l = getLink(graph, s?.link);
      if (!l) continue;
      if (l.origin_id === upper.id) return true;
      if (seen.has(l.origin_id)) continue;
      seen.add(l.origin_id);
      const prev = graph.getNodeById(l.origin_id);
      if (prev) stack.push(prev);
    }
  }
  return false;
}


function orderPair(a, b, graph) {
  const g = graph ?? app.graph;
  if (isUpstreamOf(a, b, g)) return [a, b];
  if (isUpstreamOf(b, a, g)) return [b, a];
  return null;
}


function swapSideRecords(node, graph, pairIds) {
  const ins = [];
  const outs = [];

  (node.inputs ?? []).forEach((s, i) => {
    const l = getLink(graph, s?.link);
    if (!l || pairIds.has(l.origin_id)) return;
    ins.push({
      slot: i,
      name: s?.name,
      type: s?.type ?? l.type,
      originId: l.origin_id,
      originSlot: l.origin_slot,
    });
  });

  (node.outputs ?? []).forEach((s, i) => {
    for (const id of Array.isArray(s?.links) ? s.links : []) {
      const l = getLink(graph, id);
      if (!l || pairIds.has(l.target_id)) continue;
      outs.push({
        slot: i,
        name: s?.name,
        type: s?.type ?? l.type,
        targetId: l.target_id,
        targetSlot: l.target_slot,
      });
    }
  });

  return { ins, outs };
}


function internalLinks(early, late, graph) {
  const out = [];
  (early.outputs ?? []).forEach((s, i) => {
    for (const id of Array.isArray(s?.links) ? s.links : []) {
      const l = getLink(graph, id);
      if (!l || l.target_id !== late.id) continue;
      out.push({
        slot: i,
        name: s?.name,



        targetName: late.inputs?.[l.target_slot]?.name,
        type: s?.type ?? l.type,
        targetSlot: l.target_slot,
      });
    }
  });
  return out;
}


function nameRank(slotName, preferName) {
  if (!preferName) return 2;
  const list = Array.isArray(preferName) ? preferName : [preferName];
  const n = normName(slotName);
  for (let k = 0; k < list.length; k++) {
    if (list[k] && normName(list[k]) === n) return k;
  }
  return 2;
}


function pickSlot(node, isInput, type, used, preferName) {
  const graph = app.graph;
  const slots = (isInput ? node.inputs : node.outputs) ?? [];
  const cands = [];

  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (!s) continue;
    if (used?.has(`${isInput ? "i" : "o"}${i}`)) continue;
    if (!compatible(s.type, type)) continue;



    let stolen = 0;
    if (isInput && s.link !== null && s.link !== undefined) {
      const l = getLink(graph, s.link);
      if (l && !compatible(l.type, type)) stolen = 1000;
    }

    const wildcard = typeTokens(s.type).includes("*");
    cands.push({ i, score: stolen + (wildcard ? 10 : 0) + nameRank(s.name, preferName) });
  }

  if (!cands.length) return -1;
  cands.sort((x, y) => x.score - y.score || x.i - y.i);
  return cands[0].i;
}


function allocSlots(node, isInput, type, recs, used, label, nameOf) {
  const slots = [];
  for (const r of recs) {
    const s = pickSlot(node, isInput, type, used, nameOf ? nameOf(r) : r.name);
    if (s < 0) return { slots: [], bad: `${displayName(node)} 没有 ${type} ${label}` };
    used.add(`${isInput ? "i" : "o"}${s}`);
    slots.push(s);
  }
  return { slots, bad: "" };
}


function bridgeSkipped(late, early, skippedKeys, graph, earlyDownIds) {
  const res = { fixed: [], left: [] };
  if (!skippedKeys?.length) return res;

  const skipSet = new Set(skippedKeys);


  const groups = new Map();
  (late.inputs ?? []).forEach((s, i) => {
    const l = getLink(graph, s?.link);
    if (!l) return;
    const key = typeKeyOf(s?.type ?? l.type);
    const g = groups.get(key) ?? { key, type: s?.type ?? l.type, recs: [] };
    g.recs.push({ slot: i, link: l });
    groups.set(key, g);
  });

  for (const g of groups.values()) {
    if (!skipSet.has(g.key)) continue;

    if (g.recs.length !== 1) {
      res.left.push({ type: String(g.type), why: `这类输入有 ${g.recs.length} 条，不知道该拿哪条` });
      continue;
    }

    const rec = g.recs[0];
    const S = graph.getNodeById(rec.link.origin_id);
    if (!S || S.id === early.id || S.id === late.id) {
      res.left.push({ type: String(g.type), why: "上游不是被跨过的那个节点" });
      continue;
    }


    if (!earlyDownIds?.has(S.id)) {
      res.left.push({ type: String(g.type), why: `${displayName(S)} 不是 ${displayName(early)} 的直接下游` });
      continue;
    }


    const sOut = S.outputs?.[rec.link.origin_slot];
    const sOutLinks = (Array.isArray(sOut?.links) ? sOut.links : []).filter((id) => getLink(graph, id));
    if (sOutLinks.length !== 1) {
      res.left.push({ type: String(g.type), why: `${displayName(S)} 的 ${String(g.type)} 还喂着别的节点` });
      continue;
    }


    const outSlots = [];
    (late.outputs ?? []).forEach((s, i) => {
      if (typeKeyOf(s?.type) !== g.key) return;
      const ids = (Array.isArray(s?.links) ? s.links : []).filter((id) => getLink(graph, id));
      if (ids.length) outSlots.push({ i, ids });
    });
    if (outSlots.length !== 1) {
      res.left.push({
        type: String(g.type),
        why: outSlots.length ? "这类输出分散在好几个口子上" : "这一侧没有这类输出，插不上去",
      });
      continue;
    }
    const outRec = outSlots[0];


    const sInLink = getLink(graph, S.inputs?.[rec.link.target_slot]?.link);
    if (!sInLink) {
      res.left.push({ type: String(g.type), why: `${displayName(S)} 的这类输入是空的（数据由它自己产出）` });
      continue;
    }


    const targets = outRec.ids.map((id) => getLink(graph, id)).filter(Boolean);
    try {
      late.disconnectInput(rec.slot);
      late.disconnectOutput(outRec.i);
      S.disconnectInput(rec.link.target_slot);

      const x = graph.getNodeById(sInLink.origin_id);
      if (x) x.connect(sInLink.origin_slot, late, rec.slot);
      late.connect(outRec.i, S, rec.link.target_slot);
      for (const t of targets) {
        const tgt = graph.getNodeById(t.target_id);
        if (tgt) S.connect(rec.link.origin_slot, tgt, t.target_slot);
      }
      res.fixed.push({ type: String(g.type), viaId: S.id });
    } catch (err) {
      console.warn(LOG, "换顺序：跳过类型摆正失败", g.type, err);
      res.left.push({ type: String(g.type), why: "重接时出错，保持原样" });
    }
  }

  return res;
}


function swapOrder(a, b) {
  const graph = app.graph;
  if (!graph || !a || !b) return false;

  if (a === b || a.id === b.id) {
    toast("warn", "不能自己换自己", "请选两个不同的节点。", 3500);
    return false;
  }

  closeChoice();

  const pair = orderPair(a, b, graph);
  if (!pair) {
    toast(
      "warn",
      "这两个节点不是一前一后",
      `${displayName(a)} 和 ${displayName(b)} 之间没有上下游通路，交换顺序没有意义。图没有改动。`,
      9000,
    );
    return false;
  }

  const [early, late] = pair;
  const pairIds = new Set([early.id, late.id]);
  const eRec = swapSideRecords(early, graph, pairIds);
  const lRec = swapSideRecords(late, graph, pairIds);
  const inner = internalLinks(early, late, graph);

  const all = [...eRec.ins, ...eRec.outs, ...lRec.ins, ...lRec.outs, ...inner];
  if (!all.length) {
    toast(
      "info",
      "这两个节点都没有连线",
      "没有上下游可以对调，只换了位置也没什么意义。图没有改动。",
      7000,
    );
    return false;
  }


  const keys = [];
  const seenKey = new Set();
  for (const r of all) {
    const k = typeKeyOf(r.type);
    if (seenKey.has(k)) continue;
    seenKey.add(k);
    keys.push(k);
  }

  const plan = [];
  const skipped = [];
  const used = { eIn: new Set(), eOut: new Set(), lIn: new Set(), lOut: new Set() };

  for (const key of keys) {
    const eIn = eRec.ins.filter((r) => typeKeyOf(r.type) === key);
    const eOut = eRec.outs.filter((r) => typeKeyOf(r.type) === key);
    const lIn = lRec.ins.filter((r) => typeKeyOf(r.type) === key);
    const lOut = lRec.outs.filter((r) => typeKeyOf(r.type) === key);
    const inn = inner.filter((r) => typeKeyOf(r.type) === key);
    const type = (eIn[0] ?? eOut[0] ?? lIn[0] ?? lOut[0] ?? inn[0])?.type ?? "*";


    const t = {
      eIn: new Set(used.eIn),
      eOut: new Set(used.eOut),
      lIn: new Set(used.lIn),
      lOut: new Set(used.lOut),
    };

    const lateIn = allocSlots(late, true, type, eIn, t.lIn, "输入口");
    const earlyIn = allocSlots(early, true, type, lIn, t.eIn, "输入口");
    const lateOut = eOut.length || inn.length
      ? allocSlots(late, false, type, [eOut[0] ?? inn[0]], t.lOut, "输出口")
      : { slots: [], bad: "" };
    const earlyOut = lOut.length
      ? allocSlots(early, false, type, [lOut[0]], t.eOut, "输出口")
      : { slots: [], bad: "" };
    const innerIn = inn.length





      ? allocSlots(early, true, type, [inn[0]], t.eIn, "输入口", (r) => [r.targetName, r.name])
      : { slots: [], bad: "" };

    const bad = lateIn.bad || earlyIn.bad || lateOut.bad || earlyOut.bad || innerIn.bad;
    if (bad) {
      skipped.push({ key, type: String(type), reason: bad });
      continue;
    }

    used.eIn = t.eIn;
    used.eOut = t.eOut;
    used.lIn = t.lIn;
    used.lOut = t.lOut;

    plan.push({
      type,
      eIn,
      eOut,
      lIn,
      lOut,
      inn,
      lateInSlots: lateIn.slots,
      earlyInSlots: earlyIn.slots,
      lateOutSlot: lateOut.slots[0] ?? -1,
      earlyOutSlot: earlyOut.slots[0] ?? -1,
      innerEarlyIn: innerIn.slots[0] ?? -1,
    });
  }

  if (!plan.length) {
    toast(
      "warn",
      "口子对不上，没有可以对调的线",
      `${skipped.map((s) => `${s.type}：${s.reason}`).join("；")}。图没有改动。`,
      11000,
    );
    return false;
  }


  const earlyPos = [early.pos[0], early.pos[1]];
  const latePos = [late.pos[0], late.pos[1]];
  const beforeText = dumpText([early, late], graph);

  const cutEIn = new Set();
  const cutEOut = new Set();
  const cutLIn = new Set();
  const cutLOut = new Set();
  for (const p of plan) {
    for (const r of p.eIn) cutEIn.add(r.slot);
    for (const r of p.eOut) cutEOut.add(r.slot);
    for (const r of p.lIn) cutLIn.add(r.slot);
    for (const r of p.lOut) cutLOut.add(r.slot);
    for (const r of p.inn) {
      cutEOut.add(r.slot);
      cutLIn.add(r.targetSlot);
    }
  }

  beginChange();

  try {

    for (const i of cutEIn) {
      try {
        early.disconnectInput(i);
      } catch (err) {
        /* ignore */
      }
    }
    for (const i of cutEOut) {
      try {
        early.disconnectOutput(i);
      } catch (err) {
        /* ignore */
      }
    }
    for (const i of cutLIn) {
      try {
        late.disconnectInput(i);
      } catch (err) {
        /* ignore */
      }
    }
    for (const i of cutLOut) {
      try {
        late.disconnectOutput(i);
      } catch (err) {
        /* ignore */
      }
    }


    early.pos = latePos;
    late.pos = earlyPos;


    let madeIn = 0;
    let madeOut = 0;
    let failIn = 0;
    let failOut = 0;

    for (const p of plan) {
      for (let i = 0; i < p.eIn.length; i++) {
        const r = p.eIn[i];
        const src = graph.getNodeById(r.originId);
        const to = p.lateInSlots[i];
        if (!src || to === undefined || to < 0) {
          failIn++;
          continue;
        }
        try {
          src.connect(r.originSlot, late, to);
          madeIn++;
        } catch (err) {
          console.warn(LOG, "换顺序：上游→后者 失败", r, err);
          failIn++;
        }
      }

      for (let i = 0; i < p.lIn.length; i++) {
        const r = p.lIn[i];
        const src = graph.getNodeById(r.originId);
        const to = p.earlyInSlots[i];
        if (!src || to === undefined || to < 0) {
          failIn++;
          continue;
        }
        try {
          src.connect(r.originSlot, early, to);
          madeIn++;
        } catch (err) {
          console.warn(LOG, "换顺序：上游→前者 失败", r, err);
          failIn++;
        }
      }

      for (const r of p.eOut) {
        const tgt = graph.getNodeById(r.targetId);
        if (!tgt || p.lateOutSlot < 0) {
          failOut++;
          continue;
        }
        try {
          late.connect(p.lateOutSlot, tgt, r.targetSlot);
          madeOut++;
        } catch (err) {
          console.warn(LOG, "换顺序：后者→下游 失败", r, err);
          failOut++;
        }
      }

      for (const r of p.lOut) {
        const tgt = graph.getNodeById(r.targetId);
        if (!tgt || p.earlyOutSlot < 0) {
          failOut++;
          continue;
        }
        try {
          early.connect(p.earlyOutSlot, tgt, r.targetSlot);
          madeOut++;
        } catch (err) {
          console.warn(LOG, "换顺序：前者→下游 失败", r, err);
          failOut++;
        }
      }


      if (p.inn.length) {
        if (p.lateOutSlot < 0 || p.innerEarlyIn < 0) {
          failIn++;
        } else {
          try {
            late.connect(p.lateOutSlot, early, p.innerEarlyIn);
            madeIn++;
          } catch (err) {
            console.warn(LOG, "换顺序：反向重连失败", p.type, err);
            failIn++;
          }
        }
      }
    }

    for (const n of [early, late]) n.setDirtyCanvas?.(true, true);
    graph.setDirtyCanvas?.(true, true);
    app.canvas?.setDirty?.(true, true);



    const bridged = bridgeSkipped(
      late,
      early,
      skipped.map((s) => s.key),
      graph,
      new Set(eRec.outs.map((r) => r.targetId)),
    );


    const skipKeys = new Set(skipped.map((s) => s.key));
    const cutDead = [...cutDanglingInputs(early, graph, skipKeys), ...cutDanglingInputs(late, graph, skipKeys)];

    try {
      app.canvas?.selectNode?.(early, false);
    } catch (err) {
      /* ignore */
    }

    const typeNames = plan.map((p) => String(p.type)).join("、");
    const parts = [
      `${displayName(early)} ⇄ ${displayName(late)}`,
      `对调 ${plan.length} 类（${typeNames}）：上游 ${madeIn} 条 · 下游 ${madeOut} 条`,
    ];

    const bridgedKeys = new Set(bridged.fixed.map((f) => typeKeyOf(f.type)));
    const skippedLive = skipped.filter(
      (s) => !cutDead.some((c) => c.key === s.key) && !bridgedKeys.has(s.key),
    );
    if (bridged.fixed.length) {
      parts.push(
        `摆正了跳过类型：${bridged.fixed
          .map((f) => `${f.type} 也换到了 ${displayName(graph.getNodeById(f.viaId))} 之前`)
          .join("、")}`,
      );
    }
    if (skippedLive.length) {
      parts.push(`留在原节点：${skippedLive.map((s) => `${s.type}（${s.reason}）`).join("、")}`);
    }
    if (bridged.left.length) {
      parts.push(`没能摆正：${bridged.left.map((l) => `${l.type}（${l.why}）`).join("、")}`);
    }
    if (cutDead.length) parts.push(`断开了 ${cutDead.length} 条没下游的悬空线（${cutLabel(cutDead)}）`);

    const reportCopied = publishReport(
      "交换顺序",
      `${displayName(early)}#${early.id} ⇄ ${displayName(late)}#${late.id}　（原来 ${displayName(early)} 在前）`,
      [
        `对调的类型：${typeNames}`,
        `结果：上游 ${madeIn} 条 · 下游 ${madeOut} 条 · 没接上 ${failIn + failOut} 条`,
        `没动的类型：${skippedLive.length ? skippedLive.map((s) => `${s.type}（${s.reason}）`).join("、") : "无"}`,
        `摆正的跳过类型：${bridged.fixed.length
          ? bridged.fixed.map((f) => `${f.type}（也换到了 ${displayName(graph.getNodeById(f.viaId))}#${f.viaId} 之前）`).join("、")
          : "无"}`,
        `没能摆正：${bridged.left.length ? bridged.left.map((l) => `${l.type}（${l.why}）`).join("、") : "无"}`,
        `断开的悬空线：${cutDead.length ? `${cutLabel(cutDead)}（${cutDead.length} 条）` : "无"}`,
        "",
        "【交换前】",
        beforeText,
        "【交换后】",
        dumpText([early, late], graph),
      ],
    );
    if (reportCopied) parts.push("连线报告已复制到剪贴板");

    if (failIn || failOut) {
      toast("warn", "顺序换了，但有线没接上", parts.join(" · "), 11000);
    } else {
      toast("success", "顺序已对调", parts.join(" · "), 7000);
    }

    console.log(LOG, "交换顺序", { early: displayName(early), late: displayName(late), plan, skipped });
    return true;
  } catch (err) {
    console.error(LOG, "交换顺序出错", err);
    toast("error", "交换顺序失败", String(err?.message ?? err));
    return false;
  } finally {
    endChange();
  }
}



function cloneNode(src) {
  try {
    if (typeof src.clone !== "function") return null;
    const c = src.clone();
    if (!c) return null;
    app.graph.add(c);
    return c;
  } catch (err) {
    console.warn(LOG, "克隆节点失败", err);
    return null;
  }
}

function batchReplace(oldNodes, protoNode) {
  let ok = 0;
  let bad = 0;

  oldNodes.forEach((old, idx) => {
    if (idx === 0) {
      if (replaceWithNode(old, protoNode)) ok++;
      else bad++;
      return;
    }
    const c = cloneNode(protoNode);
    if (!c) {
      bad++;
      return;
    }
    if (replaceWithNode(old, c)) ok++;
    else bad++;
  });

  if (bad > 0) {
    toast("warn", "批量替换未全部成功", `成功 ${ok} 个，失败 ${bad} 个`, 8000);
  } else if (oldNodes.length > 1) {
    toast("success", `已替换 ${ok} 个节点`, "其余为克隆副本，参数与原型一致", 5000);
  }
}



let newMenuApiUsed = false;





const MENU_I18N = {
  zh: { replace: "替换节点" },
  en: { replace: "Replace node" },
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
  return MENU_I18N[menuLang()].replace;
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
  "连线报告已写入控制台（F12）": "Wiring report printed to the console (F12)",
  "找不到画布": "Canvas not found",
  "图没有改动。": "Graph unchanged.",


  "先选中要插入的节点": "Select the node to insert first",
  "无法进入插入模式。": "Cannot enter insert mode.",
  "这条线接不到两端节点": "This link does not reach both of its nodes",
  "可能指向子图的输入 / 输出，或连线已经失效，暂不支持插入。":
    "It may point at a subgraph port, or the link is stale. Inserting is not supported here.",
  "不能插在自己所在的那条线上": "Cannot insert into a link that touches this node",
  "换一个节点或者换一条线。": "Pick another node, or another link.",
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
  [/^已一起接上 1 条线$/, "Connected 1 link"],
  [/^已一起接上 (\d+) 条线$/, "Connected $1 links"],
  [/^接上了 (\d+) \/ (\d+) 条$/, "Connected $1 / $2 links"],
  [/^已串联插入 (\d+) 个节点$/, "Inserted $1 nodes as a chain"],
  [/^串联插入到 (\d+) \/ (\d+) 个$/, "Chained $1 / $2 nodes"],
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


function fillTpl(tpl, map) {
  return String(tpl).replace(/\{([A-Za-z]+)\}/g, (m, k) => (map[k] ?? m));
}

function entryText(el) {
  return (el?.textContent ?? "").replace(/\s+/g, " ").trim();
}


function currentMenuRoot() {
  const label = menuText();
  const roots = [...document.querySelectorAll(".litecontextmenu")];
  let hit = null;
  for (const root of roots) {
    const entries = [...root.querySelectorAll(".litemenu-entry")];
    if (entries.some((el) => entryText(el).includes(label))) hit = root;
  }
  return hit;
}


function moveNearAnchor() {
  const root = currentMenuRoot();
  if (!root) return false;

  const label = menuText();
  const entries = [...root.querySelectorAll(".litemenu-entry")];
  const ours = entries.find((el) => entryText(el).includes(label));
  if (!ours) return true;

  const parent = ours.parentElement;
  if (!parent) return true;


  const anchor = [...parent.children].find(
    (el) =>
      el !== ours &&
      !el.classList.contains("separator") &&
      ANCHOR_RE.test(entryText(el))
  );

  const target = anchor ? anchor.nextElementSibling : parent.firstElementChild;
  if (target === ours) return true;

  try {
    if (anchor) {
      parent.insertBefore(ours, anchor.nextElementSibling);
    } else {

      parent.insertBefore(ours, parent.firstElementChild);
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


function dumpMenu() {
  const root = currentMenuRoot() || document.querySelector(".litecontextmenu");
  if (!root) return console.log(LOG, "当前没有打开的右键菜单");
  const list = [...root.querySelectorAll(".litemenu-entry")].map((el, i) => `${i}. ${entryText(el)}`);
  console.log(`${LOG} 菜单条目：\n` + list.join("\n"));
  return list;
}

function buildMenuItem(contextNode) {
  const sel = selectedNodes();
  const selIds = new Set(sel.map((n) => n.id));
  const count = contextNode && !selIds.has(contextNode.id) ? 1 : sel.length;

  let content = `🔄 ${menuText()}…`;
  if (count > 1) {
    content += menuLang() === "zh" ? `（将替换 ${count} 个）` : ` (replacing ${count} nodes)`;
  }

  return {
    content,
    callback: () => arm(contextNode),
  };
}


function patchLegacyMenu() {
  let proto = null;
  try {
    proto = app.canvas?.constructor?.prototype ?? LG()?.LGraphCanvas?.prototype ?? null;
  } catch (err) {
    proto = null;
  }
  if (!proto || typeof proto.getNodeMenuOptions !== "function") return false;
  if (proto.__cnrPatched) return true;

  const original = proto.getNodeMenuOptions;
  proto.getNodeMenuOptions = function (node) {
    const options = original.apply(this, arguments) || [];
    if (!newMenuApiUsed && node) {
      options.push(null);
      options.push(buildMenuItem(node));
      scheduleMenuReposition();
    }
    return options;
  };
  proto.__cnrPatched = true;
  return true;
}

app.registerExtension({
  name: EXT_NAME,

  async setup() {
    patchLegacyMenu();

    window.cnr = {
      dumpMenu,
      moveNearAnchor,
      linkCountOf,

      previewReplace: (oldId, newId, note) => {
        const g = app.graph;
        const a = g?.getNodeById?.(oldId);
        const b = g?.getNodeById?.(newId);
        if (!a || !b) return false;
        return previewReplace(a, b, note ?? "");
      },

      links() {
        return selectedNodes().map((n) => ({ id: n.id, name: displayName(n), links: linkCountOf(n) }));
      },


      dump() {
        const g = app.graph;
        const nodes = selectedNodes();
        const list = nodes.length ? nodes : (g?._nodes ?? []);
        const text = dumpText(list, g);
        lastReport = text;
        console.log(`${LOG} 连线报告\n${text}`);
        try {
          globalThis.navigator?.clipboard?.writeText(text);
        } catch (err) {
          /* ignore */
        }
        return `已导出 ${list.length} 个节点，并复制到剪贴板`;
      },

      last() {
        return lastReport ?? "还没有执行过替换。";
      },

      copy() {
        if (!lastReport) return "还没有执行过替换。";
        try {
          globalThis.navigator?.clipboard?.writeText(lastReport);
          return "已复制";
        } catch (err) {
          return String(err);
        }
      },

      swap(a, b) {
        return swapOrder(a, b);
      },
      pair(a, b) {
        const p = orderPair(a, b, app.graph);
        return p ? `一前一后：${displayName(p[0])} → ${displayName(p[1])}` : "没有上下游通路";
      },
      get version() {
        return VERSION;
      },
    };

    const cleanedMarks = cleanBakedMarks(app.graph);
    if (cleanedMarks) {
      console.log(`${LOG} 清掉 ${cleanedMarks} 个残留的橙色标记（v3.13.0 及更早写进工作流的）`);
    }

    console.log(
      `${LOG} v${VERSION} 已加载 — 右键节点 → 替换节点…，然后左键点另一个节点`
        + `（多选后再点：弹面板选「合并成一个」或「分别替换」；两个一前一后：可「交换顺序」）`,
    );
  },


  loadedGraphNode(node) {
    if (node && String(node.boxcolor ?? "").toLowerCase() === MARK_COLOR) {
      node.boxcolor = null;
      node.setDirtyCanvas?.(true, true);
    }
  },


  getNodeMenuItems(node) {
    newMenuApiUsed = true;
    if (!node) return [];
    scheduleMenuReposition();
    return [buildMenuItem(node)];
  },


  getCanvasMenuItems() {
    if (!selectedNodes().length) return [];
    return [buildMenuItem(null)];
  },
});
