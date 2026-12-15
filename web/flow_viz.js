import { app } from "../../../scripts/app.js";


const TAG = "[NodeTools-flow]";


const NTFLOW_VERSION = "v17";

const PANEL_ID = "nt-flow-panel";
const STATE_KEY = "__ntFlowViz";

function ntLang() {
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

const NT_TEXT = {
    zh: {
        menuTitle: "🔗 出图链路",
        panelTitle: "出图链路",
        btnPreview: "预演",
        btnPreviewTip: "不跑图，算出将会走哪些节点",
        btnClear: "清除",
        btnClearTip: "关掉标记，恢复画布原样",
        dropImage: "拖入 output 图片\n（读 PNG 里的执行记录）",
        noGraph: "拿不到当前工作流",
        previewFailed: "预演失败：",
        previewNoPrompt: "预演没有返回 prompt",
        runDone: "运行完成：走了 {n} 个节点",
        partialNoNodes: "{reason}，但没有捕获到已执行的节点",
        partialMarked: "{reason}：已标记跑过的 {n} 个节点",
        reasonError: "运行出错",
        reasonInterrupted: "已中断",
        reasonTimeout: "超时",
        readImageFailed: "读图失败：",
        noExecRecord: "这张图里没有执行记录（不是 ComfyUI 存的图？）",
        imgNotFound: "图里有 {n} 个节点在当前画布上找不到（可能不是同一个工作流）",
        imgLoaded: "已加载图里的工作流（{total} 个节点），图上走了 {active} 个、对上 {matched} 个",
        imgDone: "图片分析完成：图上走了 {active} 个，当前画布对上 {matched} 个",
        notPng: "不是 PNG 文件",
    },
    en: {
        menuTitle: "🔗 Output chain",
        panelTitle: "Output chain",
        btnPreview: "Preview",
        btnPreviewTip: "Compute which nodes will run, without running the graph",
        btnClear: "Clear",
        btnClearTip: "Remove all marks and restore the canvas",
        dropImage: "Drop an output image here\n(reads the execution record inside the PNG)",
        noGraph: "Cannot access the current workflow",
        previewFailed: "Preview failed: ",
        previewNoPrompt: "Preview returned no prompt",
        runDone: "Run finished: {n} nodes executed",
        partialNoNodes: "{reason}, but no executed nodes were captured",
        partialMarked: "{reason}: {n} nodes marked as executed",
        reasonError: "Run failed",
        reasonInterrupted: "Interrupted",
        reasonTimeout: "Timed out",
        readImageFailed: "Failed to read image: ",
        noExecRecord: "This image has no execution record (not saved by ComfyUI?)",
        imgNotFound: "{n} nodes from the image are missing on the current canvas (possibly a different workflow)",
        imgLoaded: "Loaded the workflow from the image ({total} nodes); {active} ran, {matched} matched",
        imgDone: "Image analysis done: {active} ran in the image, {matched} matched on the canvas",
        notPng: "Not a PNG file",
    },
};

function T(key, vars) {
    const t = NT_TEXT[ntLang()]?.[key] ?? NT_TEXT.zh[key] ?? key;
    if (!vars) return t;
    return String(t).replace(/\{(\w+)\}/g, (_m, k) => (vars[k] ?? ""));
}

const ACTIVE_COLOR = "#22c55e";      
const IDLE_DIM = 0.22;               
const IDLE_LINK_DIM = 0.15;          
const STRIPE_W = 4;                  






const ARROW_SCREEN_SIZE = 13;

const FLOW_WIDTH = 5;

const FLOW_COLOR = "#5ef08a";

const FLOW_ALPHA_NEAR = 1.0;
const FLOW_ALPHA_FAR = 0.55;

const MODE_ALWAYS = 0;
const MODE_NEVER = 2;
const MODE_BYPASS = 4;


function st() {
    if (!window[STATE_KEY]) {
        window[STATE_KEY] = {
            enabled: false,        
            analyzed: false,       
            source: null,          
            activeIds: new Set(),  
            idleIds: new Set(),    
            idleLinks: new Set(),  
            stats: null,           
            hookInstalled: false,
            linkHookInstalled: false,   

                                    levels: null,
            levelCount: 0,
                        flowEdges: null,
        };
    }
    return window[STATE_KEY];
}


function computeActiveSet(prompt) {
    const ids = Object.keys(prompt || {});
    if (!ids.length) return { active: new Set(), sinks: [] };

    const isLink = (v) =>
        Array.isArray(v) && v.length === 2 &&
        typeof v[0] === "string" && typeof v[1] === "number";

        const SAVE_RE = /(Save|SaveImage|ImageSaver|Write|Export)/i;
    const PREVIEW_RE = /(Preview|Show|Display|Watch|Inspect|Viewer)/i;    
    const SINK_RE = /(Save|Preview|Show|Display|Output|Send)/i;

    const saveSinks = new Set();
    const previewSinks = new Set();
    const otherSinks = new Set();

    const hasObjInfo = !!getObjectInfoCache()?.ready;

    for (const id of ids) {
        const ct = String(prompt[id]?.class_type || "");
                const isOut = hasObjInfo ? isOutputNodeType(ct) : SINK_RE.test(ct);
        if (!isOut) continue;

        if (SAVE_RE.test(ct)) saveSinks.add(id);
        else if (PREVIEW_RE.test(ct)) previewSinks.add(id);
        else otherSinks.add(id);
    }

        const sinks = saveSinks.size
        ? new Set([...saveSinks])
        : new Set([...previewSinks, ...otherSinks]);

        const selectOf = (id, depth = 0) => {
        if (depth > 12) return 1;
        const node = prompt[id];
        if (!node) return 1;
        const sel = node?.inputs?.select;
        if (isLink(sel)) {
            const upId = String(sel[0]);
            const up = prompt[upId];
            if (!up) return 1;
                        const v = up?.inputs?.value;
            if (typeof v === "number") return v;
            if (typeof v === "string" && v.trim() !== "" && !isNaN(Number(v))) {
                return Number(v);
            }
                        if (up?.inputs?.select !== undefined) return selectOf(upId, depth + 1);
            return 1;
        }
        if (typeof sel === "number") return sel;
        if (typeof sel === "string" && sel.trim() !== "" && !isNaN(Number(sel))) {
            return Number(sel);
        }
        return 1;
    };

    
        const SWITCH_SLOT_RE = /^(input|images|image|mask|latent|segs|conditioning|value|any)(\d+)(_opt)?$/;
        const SELECT_KEYS = ["select", "index", "choice", "switch_index", "selected"];
        const BOOL_PAIR = ["on_true", "on_false"];

        const booleanOf = (id, depth = 0) => {
        if (depth > 12) return false;
        const node = prompt[id];
        if (!node) return false;
        const b = node?.inputs?.boolean;
        if (isLink(b)) {
            const up = prompt[String(b[0])];
            if (!up) return false;
            const v = up?.inputs?.value;
            if (typeof v === "boolean") return v;
            if (typeof v === "number") return v !== 0;
            if (typeof v === "string") {
                const t = v.trim().toLowerCase();
                if (t === "true" || t === "1" || t === "yes") return true;
                if (t === "false" || t === "0" || t === "no") return false;
            }
                        if (up?.inputs?.boolean !== undefined) return booleanOf(String(b[0]), depth + 1);
            return false;
        }
        if (typeof b === "boolean") return b;
        return false;
    };

        const switchSlotsOf = (id) => {
        const node = prompt[id];
        if (!node) return null;
        const ins = node.inputs || {};
        const keys = Object.keys(ins);
        const ct = String(node.class_type || "");

                const lazySet = lazyInputsOf(ct);
        if (lazySet) {
                        if (BOOL_PAIR.every((k) => k in ins) && ("boolean" in ins || lazySet.has("on_true"))) {
                const on = booleanOf(id);
                return { kind: "bool", slots: new Set([on ? "on_true" : "on_false"]), ctrl: "boolean" };
            }
                        const ctrlKey = SELECT_KEYS.find((k) => k in ins);
            if (ctrlKey) {
                const want = selectOf(id);
                const keep = new Set();
                for (const k of keys) {
                    const m = SWITCH_SLOT_RE.exec(k);
                    if (m && Number(m[2]) === want) keep.add(k);
                }
                if (keep.size) return { kind: "index", slots: keep, ctrl: ctrlKey };
            }
                    }

                const hasPair = BOOL_PAIR.every((k) => k in ins);
        if (hasPair) {
            const on = booleanOf(id);
            return {
                kind: "bool",
                slots: new Set([on ? "on_true" : "on_false"]),
                ctrl: "boolean",
            };
        }

                        const groups = new Map();   
        for (const k of keys) {
            const m = SWITCH_SLOT_RE.exec(k);
            if (!m) continue;
            const base = m[1];
            if (!groups.has(base)) groups.set(base, { slots: [] });
            groups.get(base).slots.push(k);
        }
        if (!groups.size) return null;

                let best = null;
        for (const [base, g] of groups) {
            if (g.slots.length < 2) continue;
            const wired = g.slots.filter((k) => isLink(ins[k])).length;
            if (wired < 2) continue;                 
            if (!best || wired > best.wired) best = { base, slots: g.slots, wired };
        }
        if (!best) return null;

                const ctrlKey = SELECT_KEYS.find((k) => k in ins);
        if (!ctrlKey) return null;

        const want = selectOf(id);                    
                const keep = new Set();
        for (const k of keys) {
            const m = SWITCH_SLOT_RE.exec(k);
            if (!m) continue;
            if (Number(m[2]) !== want) continue;
                        keep.add(k);
        }
                if (!keep.size) {
            const m2 = new RegExp("^" + best.base + want + "(_opt)?$");
            for (const k of best.slots) if (m2.test(k)) keep.add(k);
        }
                return { kind: "index", slots: keep, ctrl: ctrlKey };
    };

        const upstreamOf = (id) => {
        const node = prompt[id];
        if (!node) return [];
        const ins = node.inputs || {};
        const out = [];

                const sw = switchSlotsOf(id);
        if (sw) {
            for (const k of sw.slots) {
                const v = ins[k];
                if (isLink(v)) out.push(String(v[0]));
            }
                        if (sw.ctrl && isLink(ins[sw.ctrl])) out.push(String(ins[sw.ctrl][0]));
            return out;
        }

                        for (const v of Object.values(ins)) {
            if (isLink(v)) out.push(String(v[0]));
        }
        return out;
    };

    const active = new Set();
    const queue = [...sinks];
    while (queue.length) {
        const cur = queue.pop();
        if (active.has(cur)) continue;
        if (!prompt[cur]) continue;
        active.add(cur);
        for (const up of upstreamOf(cur)) queue.push(up);
    }

    return { active, sinks: [...sinks] };
}

function maxOf(iter) {
    let m = -Infinity;
    for (const v of iter) if (v > m) m = v;
    return m;
}

function isOutputNodeType(classType) {
    const cache = getObjectInfoCache();
    if (cache && cache.outputNodes) {
        if (cache.outputNodes.has(classType)) return true;
                if (cache.ready) return false;
    }
    return false;
}

function getObjectInfoCache() {
    if (!window.__ntFlowObjInfo) {
        window.__ntFlowObjInfo = {
            ready: false,
            outputNodes: new Set(),   
            lazyInputs: new Map(),    
        };
                (async () => {
            try {
                const res = await fetch("/object_info");
                if (!res.ok) return;
                const d = await res.json();
                const outs = new Set();
                const lazy = new Map();

                for (const [name, v] of Object.entries(d || {})) {
                    if (v && v.output_node) outs.add(name);

                                        const set = new Set();
                    const input = v?.input || {};
                    for (const sec of ["required", "optional"]) {
                        for (const [k, def] of Object.entries(input[sec] || {})) {
                            const opts = Array.isArray(def) ? def[1] : null;
                            if (opts && opts.lazy) set.add(k);
                        }
                    }
                    if (set.size) lazy.set(name, set);
                }

                window.__ntFlowObjInfo.outputNodes = outs;
                window.__ntFlowObjInfo.lazyInputs = lazy;
                window.__ntFlowObjInfo.ready = true;
                window.__ntFlowObjInfo.count = outs.size;
                window.__ntFlowObjInfo.lazyCount = lazy.size;
            } catch (e) {
                console.warn(TAG, "拉 object_info 失败，退回类型名判断", e);
            }
        })();
    }
    return window.__ntFlowObjInfo;
}

function lazyInputsOf(classType) {
    const cache = getObjectInfoCache();
    if (!cache || !cache.ready) return null;
    const s = cache.lazyInputs?.get(String(classType || ""));
    return s && s.size ? s : null;
}


async function analyzePreview() {
    const graph = app?.graph;
    if (!graph) return notify(T("noGraph"), false);

    let result;
    try {
                result = await app.graphToPrompt(graph, {});
    } catch (e) {
        console.warn(TAG, "graphToPrompt 失败", e);
        return notify(T("previewFailed") + (e?.message || e), false);
    }

    const prompt = result?.output;
    if (!prompt || typeof prompt !== "object") {
        return notify(T("previewNoPrompt"), false);
    }

        const { active } = computeActiveSet(prompt);
    applyResult(active, prompt, "preview");
}


const runState = {
    collecting: false,
    lastPrompt: null,
    cachedIds: new Set(),
    executedIds: new Set(),
};

function installRunListeners() {
    const api = app?.api;
    if (!api || api.__ntFlowHooked) return;
    api.__ntFlowHooked = true;

    const on = (name, fn) => {
        try { api.addEventListener(name, fn); } catch (e) {  }
    };

    on("execution_start", () => {
        if (!st().enabled) return;
        runState.collecting = true;
        runState.cachedIds = new Set();
        runState.executedIds = new Set();
    });

        on("execution_cached", (e) => {
        if (!st().enabled) return;
        const nodes = e?.detail?.nodes;
        if (Array.isArray(nodes)) {
            for (const n of nodes) runState.cachedIds.add(String(n));
        }
    });

        on("executing", (e) => {
        if (!st().enabled) return;
        const d = e?.detail;
        if (d && d !== null && d !== undefined) {
            runState.executedIds.add(String(d));
        }
    });

        const flushPartial = (reason) => {
        if (!st().enabled) return;
        if (!runState.collecting && !runState.executedIds.size && !runState.cachedIds.size) {
            return;   
        }
        runState.collecting = false;
        const went = new Set([...runState.cachedIds, ...runState.executedIds]);
        const graph = app?.graph;
        if (!graph) return;

        const active = new Set();
        for (const n of graph._nodes || []) {
            const id = String(n.id);
            if (went.has(id)) active.add(id);
        }
                if (!active.size) {
            notify(T("partialNoNodes", { reason }), false);
            return;
        }
        applyResult(active, null, "run");
        notify(T("partialMarked", { reason, n: active.size }), true);
    };

    on("execution_error", () => flushPartial(T("reasonError")));
    on("execution_interrupted", () => flushPartial(T("reasonInterrupted")));
    on("execution_timeout", () => flushPartial(T("reasonTimeout")));

    on("execution_success", () => {
        if (!st().enabled) return;
        finishRun();
    });
}

function finishRun() {
    const graph = app?.graph;
    if (!graph) return;

    const wentIds = new Set([
        ...runState.cachedIds,
        ...runState.executedIds,
    ]);

            const active = new Set();
    for (const n of graph._nodes || []) {
        const id = String(n.id);
        if (wentIds.has(id)) active.add(id);
    }

    runState.collecting = false;
    applyResult(active, null, "run");
    notify(T("runDone", { n: active.size }), true);
}


function parseLooseJson(text) {
    try {
        return JSON.parse(text);          
    } catch (e) {
                const fixed = text
            .replace(/([:,\[]\s*)-?(?:NaN|Infinity)\b/g, "$1null")
            .replace(/([:,\[]\s*)-Infinity\b/g, "$1null");
        try {
            return JSON.parse(fixed);
        } catch (e2) {
            console.warn(TAG, "JSON 解析失败（已尝试容错）", e2);
            return null;
        }
    }
}

async function readPngMeta(file) {
        const native = window.comfyAPI?.pnginfo?.getPngMetadata;
    if (typeof native === "function") {
        try {
            const m = await native(file);
            if (m && (m.prompt || m.workflow)) {
                return {
                    prompt: typeof m.prompt === "string" ? parseLooseJson(m.prompt) : m.prompt,
                    workflow: typeof m.workflow === "string" ? parseLooseJson(m.workflow) : m.workflow,
                };
            }
        } catch (e) {
            console.warn(TAG, "平台 PNG 读取器失败，退回手写解析", e);
        }
    }

        const buf = new Uint8Array(await file.arrayBuffer());
        const sig = [137, 80, 78, 71, 13, 10, 26, 10];
    for (let i = 0; i < 8; i++) {
        if (buf[i] !== sig[i]) throw new Error(T("notPng"));
    }
    let pos = 8;
    const out = { prompt: null, workflow: null };
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const dec = new TextDecoder("utf-8");

    while (pos + 8 <= buf.length) {
        const len = dv.getUint32(pos);
        const type = dec.decode(buf.subarray(pos + 4, pos + 8));
                if (!/^[A-Za-z]{4}$/.test(type)) break;
        const body = buf.subarray(pos + 8, pos + 8 + len);
        if (type === "tEXt") {
            const z = body.indexOf(0);
            const key = dec.decode(body.subarray(0, z));
            const val = dec.decode(body.subarray(z + 1));
            if (key === "prompt") {
                out.prompt = parseLooseJson(val);
            } else if (key === "workflow") {
                out.workflow = parseLooseJson(val);
            }
        } else if (type === "IEND") {
            break;
        }
        pos += 12 + len;
    }
    return out;
}

async function analyzeImage(file) {
    let meta;
    try {
        meta = await readPngMeta(file);
    } catch (e) {
        return notify(T("readImageFailed") + (e?.message || e), false);
    }
    const prompt = meta.prompt;
    if (!prompt) {
        return notify(T("noExecRecord"), false);
    }

        let loadedWorkflow = false;
    const wf = meta.workflow;
    if (wf && Array.isArray(wf.nodes) && wf.nodes.length) {
        try {
                        await app.loadGraphData(wf);
            loadedWorkflow = true;
                        await new Promise((r) => setTimeout(r, 600));
        } catch (e) {
            console.warn(TAG, "加载图里的 workflow 失败，退回按 id 对齐", e);
        }
    }

    const { active } = computeActiveSet(prompt);

        const graph = app?.graph;
    const canvasIds = new Set((graph?._nodes || []).map((n) => String(n.id)));
    const matched = new Set([...active].filter((id) => canvasIds.has(id)));
    const promptOnly = active.size - matched.size;

    applyResult(matched, prompt, "image", {
        note: promptOnly > 0
            ? T("imgNotFound", { n: promptOnly })
            : null,
    });

    if (loadedWorkflow) {
        notify(
            T("imgLoaded", {
                total: wf.nodes.length,
                active: active.size,
                matched: matched.size,
            }),
            true
        );
    } else {
        notify(T("imgDone", { active: active.size, matched: matched.size }), true);
    }
}


function applyResult(activeIds, prompt, source, extra = {}) {
    const s = st();
    const graph = app?.graph;
    if (!graph) return;

    s.enabled = true;
    s.analyzed = true;
    s.source = source;
    s.activeIds = new Set([...activeIds].map(String));

        let filled = { added: 0, names: [], truncated: false };
    try {
        filled = backfillVirtualNodes(s.activeIds, graph);
    } catch (e) {
        console.warn(TAG, "虚拟节点回填失败（不影响主分析）", e);
    }
    s.virtualFilled = filled.added;
        s.virtualTruncated = !!filled.truncated;

        s.idleIds = new Set();
    for (const n of graph._nodes || []) {
        const id = String(n.id);
        if (!s.activeIds.has(id)) s.idleIds.add(id);
    }

                s.idleLinks = new Set();
    for (const n of graph._nodes || []) {
        const fromActive = s.activeIds.has(String(n.id));
        for (const out of n.outputs || []) {
            for (const lid of out?.links || []) {
                if (lid == null) continue;
                if (!fromActive) s.idleLinks.add(lid);
            }
        }
    }

        const total = (graph._nodes || []).length;
    let hadPrompt = prompt ? Object.keys(prompt).length : null;
    s.stats = {
        total,
        active: s.activeIds.size,
        idle: s.idleIds.size,
        prompt: hadPrompt,
        source,
        virtual: filled.added,
        virtualTruncated: !!filled.truncated,
        note: extra.note || null,
    };

    installDrawHook();
    installLinkHook();      

            try { prepareFlow(); } catch (e) { console.warn(TAG, "算分层失败", e); }

    redraw();
    renderPanel();
}

function redraw() {
    try {
        if (app?.canvas?.setDirty) {
            app.canvas.setDirty(true, true);
        } else if (app?.graph?.setDirtyCanvas) {
            app.graph.setDirtyCanvas(true, true);
        }
    } catch (e) {}
}


const GET_TYPES = new Set(["GetNode", "easy getNode", "GetNode (rgthree)", "Set Get Node"]);
const SET_TYPES = new Set(["SetNode", "easy setNode", "SetNode (rgthree)"]);
const REROUTE_TYPES = new Set(["Reroute"]);

const SWITCH_SLOT_RE_C = /^(input|images|image|mask|latent|segs|conditioning|value|any)(\d+)(_opt)?$/;
const SELECT_KEYS_C = ["select", "index", "choice", "switch_index", "selected"];
const BOOL_PAIR_C = ["on_true", "on_false"];

function isVirtualNodeType(t) {
    const s = String(t || "");
    if (!s) return false;
    if (REROUTE_TYPES.has(s)) return true;
    if (GET_TYPES.has(s) || SET_TYPES.has(s)) return true;
        return /^(easy\s+)?(get|set)node$/i.test(s);
}

function isGetNodeType(t) {
    const s = String(t || "");
    return GET_TYPES.has(s) || /^(easy\s+)?getnode$/i.test(s);
}

function isSetNodeType(t) {
    const s = String(t || "");
    return SET_TYPES.has(s) || /^(easy\s+)?setnode$/i.test(s);
}

function virtualName(node) {
    const w = node?.widgets_values;
    if (Array.isArray(w) && typeof w[0] === "string") return w[0];
    if (typeof w === "string") return w;
    return "";
}

function canvasKeptInputs(node, byId, linkSource) {
    const t = String(node?.type || "");
    if (!t) return null;

    const w = node?.widgets_values;

        const resolveNum = (inputName) => {
        const inp = (node.inputs || []).find((i) => i.name === inputName);
        if (inp && inp.link != null) {
            const src = linkSource?.get(String(inp.link));
            const sw = src?.widgets_values;
            if (Array.isArray(sw)) {
                for (const v of sw) {
                    if (typeof v === "number" && Number.isFinite(v)) return v;
                }
            }
            if (typeof sw === "number") return sw;
        }
                if (Array.isArray(w)) {
            for (const v of w) {
                if (typeof v === "number" && Number.isFinite(v)) return v;
            }
        }
        return 1;   
    };

        const resolveBool = (inputName) => {
        const inp = (node.inputs || []).find((i) => i.name === inputName);
        if (inp && inp.link != null) {
            const src = linkSource?.get(String(inp.link));
            const sw = src?.widgets_values;
            if (Array.isArray(sw) && typeof sw[0] === "boolean") return sw[0];
            if (typeof sw === "boolean") return sw;
        }
        if (Array.isArray(w) && typeof w[0] === "boolean") return w[0];
        return false;
    };

    
        const lazySet = lazyInputsOf(t);
    if (lazySet) {
        const hasPair = BOOL_PAIR_C.every((k) => (node.inputs || []).some((i) => i.name === k));
        if (hasPair) {
            return new Set([resolveBool("boolean") ? "on_true" : "on_false"]);
        }
        const ctrlKey = SELECT_KEYS_C.find((k) => (node.inputs || []).some((i) => i.name === k));
        if (ctrlKey) {
            const want = resolveNum(ctrlKey);
            const keep = new Set();
            for (const inp of node.inputs || []) {
                const m = SWITCH_SLOT_RE_C.exec(String(inp.name || ""));
                if (m && Number(m[2]) === want) keep.add(inp.name);
            }
            if (keep.size) return keep;
        }
            }

        const names = (node.inputs || []).map((i) => String(i.name || ""));
    if (BOOL_PAIR_C.every((k) => names.includes(k))) {
        return new Set([resolveBool("boolean") ? "on_true" : "on_false"]);
    }

        {
        const groups = new Map();
        for (const nm of names) {
            const m = SWITCH_SLOT_RE_C.exec(nm);
            if (!m) continue;
            if (!groups.has(m[1])) groups.set(m[1], []);
            groups.get(m[1]).push(nm);
        }
        let best = null;
        for (const [base, slots] of groups) {
            if (slots.length < 2) continue;
            const wired = slots.filter((nm) => {
                const inp = (node.inputs || []).find((i) => i.name === nm);
                return inp && inp.link != null;
            }).length;
            if (wired < 2) continue;
            if (!best || wired > best.wired) best = { base, slots, wired };
        }
        if (best) {
            const ctrlKey = SELECT_KEYS_C.find((k) => names.includes(k));
            if (ctrlKey) {
                const want = resolveNum(ctrlKey);
                const keep = new Set();
                for (const nm of names) {
                    const m = SWITCH_SLOT_RE_C.exec(nm);
                    if (m && Number(m[2]) === want) keep.add(nm);
                }
                if (keep.size) return keep;
            }
        }
    }

        if (/^Switch\s+conditioning/i.test(t)) {
        return new Set([resolveBool("boolean") ? "on_true" : "on_false"]);
    }
    if (t === "ImageMaskSwitch") {
        const n = resolveNum("select");
        return new Set([`images${n}`, `mask${n}_opt`]);
    }
    if (/^(ImpactSwitch|LatentSwitch|SEGSSwitch)$/.test(t)) {
        const n = resolveNum("select");
        return new Set([`input${n}`]);
    }
    return null;
}

function backfillVirtualNodes(activeIds, graph) {
    const added = new Set();
    const usedNames = [];
    const nodes = graph?._nodes || [];
    if (!nodes.length) return { added: 0, names: [] };

        const byId = new Map();
    const setsByName = new Map();     
        const linkSource = new Map();

    for (const n of nodes) {
        const id = String(n.id);
        byId.set(id, n);
        if (isSetNodeType(n.type)) {
            const nm = virtualName(n);
            if (nm) {
                if (!setsByName.has(nm)) setsByName.set(nm, []);
                setsByName.get(nm).push(n);
            }
        }
                for (const out of n.outputs || []) {
            for (const lid of out?.links || []) {
                if (lid == null) continue;
                linkSource.set(String(lid), n);
            }
        }
    }

        const queue = [...activeIds];
        const GUARD_MAX = Math.max(20000, (byId.size || 0) * 8 + 1000);
    let guard = 0;
    let truncated = false;

    while (queue.length) {
        if (guard++ >= GUARD_MAX) {
            truncated = true;
            console.warn(
                TAG,
                `虚拟节点回填达到上限 ${GUARD_MAX} 次，剩余 ${queue.length} 个未处理。` +
                `工作流过大或存在循环引用；已回填 ${added.size} 个。`
            );
            break;
        }
        const curId = String(queue.pop());
        const node = byId.get(curId);
        if (!node) continue;

                const kept = canvasKeptInputs(node, byId, linkSource);

        for (const inp of node.inputs || []) {
            const lid = inp?.link;
            if (lid == null) continue;

                        if (kept && !kept.has(inp.name)) continue;

            const src = linkSource.get(String(lid));
            if (!src) continue;

            const srcId = String(src.id);
            if (!isVirtualNodeType(src.type)) continue;   
            if (activeIds.has(srcId)) continue;

            activeIds.add(srcId);
            added.add(srcId);
            queue.push(srcId);

                        if (isGetNodeType(src.type)) {
                const nm = virtualName(src);
                const sets = setsByName.get(nm) || [];
                if (sets.length) {
                    usedNames.push([nm, ...sets.map((s) => String(s.id))]);
                }
                for (const setNode of sets) {
                    const setId = String(setNode.id);
                    if (!activeIds.has(setId)) {
                        activeIds.add(setId);
                        added.add(setId);
                        queue.push(setId);
                    }
                }
            }
        }
    }

    return { added: added.size, names: usedNames, truncated };
}


function installDrawHook() {
    const s = st();
    if (s.hookInstalled) return;

    const proto = window.LGraphCanvas?.prototype;
    if (!proto || typeof proto.drawNode !== "function") {
        console.warn(TAG, "找不到 LGraphCanvas.prototype.drawNode，视觉功能不可用");
        return;
    }
    s.hookInstalled = true;

        const prev = proto.drawNode;
    proto.drawNode = function (node, ctx) {
        const self = this;
        const s2 = st();

                if (!s2.enabled || !s2.analyzed) {
            return prev.apply(self, arguments);
        }

        const id = String(node?.id);
        const isActive = s2.activeIds.has(id);

                if (!isActive && s2.idleIds.has(id)) {
            let drew = false;
            try {
                ctx.save();
                ctx.globalAlpha = IDLE_DIM;
                const r = prev.apply(self, arguments);
                drew = true;
                return r;
            } catch (e) {
                return prev.apply(self, arguments);
            } finally {
                if (drew) { try { ctx.restore(); } catch (e) {} }
            }
        }

                        const r = prev.apply(self, arguments);
                if (isActive) {
            try { drawActiveMark(node, ctx); } catch (e) {  }
        }
        return r;
    };
}

function drawActiveMark(node, ctx) {
    const w = Number(node?.size?.[0]) || 0;
    const h = Number(node?.size?.[1]) || 0;
    if (!(w > 0) || !(h > 0)) return;

    const collapsed = !!node?.flags?.collapsed;
    const TITLE_H = Number(window.LiteGraph?.NODE_TITLE_HEIGHT) || 30;

        const bottom = collapsed ? 0 : h;          
    const top = -TITLE_H;                       
    const lw = STRIPE_W;
    const half = lw / 2;

    ctx.save();
    ctx.strokeStyle = ACTIVE_COLOR;
    ctx.lineWidth = lw;
    ctx.lineCap = "butt";

        ctx.beginPath();
    ctx.moveTo(half, top + half);
    ctx.lineTo(half, bottom);
    ctx.stroke();

        ctx.beginPath();
    ctx.moveTo(0, top + half);
    ctx.lineTo(Math.min(w, 46), top + half);
    ctx.stroke();

    ctx.restore();
}


function installLinkHook() {
    const s = st();
    if (s.linkHookInstalled) return;

    const proto = window.LGraphCanvas?.prototype;
    if (!proto || typeof proto.renderLink !== "function") {
        console.warn(TAG, "找不到 LGraphCanvas.prototype.renderLink，连线标记不可用（节点标记不受影响）");
        return;
    }
    s.linkHookInstalled = true;

        const prev = proto.renderLink;
    proto.renderLink = function (ctx, a, b, link) {
        const s2 = st();
                if (!s2.enabled || !s2.analyzed || !ctx || !link) {
            return prev.apply(this, arguments);
        }
                let originActive = false;
        try {
            originActive = s2.activeIds.has(String(link.origin_id));
        } catch (e) {
            originActive = true;   
        }
        if (originActive) {
            const r = prev.apply(this, arguments);

                        try {
                const s3 = st();
                if (s3.enabled && s3.analyzed && Array.isArray(a) && Array.isArray(b)) {
                    const fromId = String(link?.origin_id);
                    const fromLv = s3.levels?.get(fromId);

                    if (fromLv != null) {
                        const lvMax = Math.max(1, (s3.levelCount || 1) - 1);
                        const k = Math.min(1, Math.max(0, fromLv / lvMax));
                        const alpha = FLOW_ALPHA_NEAR + (FLOW_ALPHA_FAR - FLOW_ALPHA_NEAR) * k;
                        strokeFlowLine(ctx, a, b, alpha, FLOW_COLOR);
                    }
                }
            } catch (e) {  }

            return r;
        }
        ctx.save();
        try {
            const before = Number(ctx.globalAlpha) || 1;
            const next = before * IDLE_LINK_DIM;
            ctx.globalAlpha = next;
                        if (window.__ntFlowTraceLinks) {
                (window.__ntFlowTraceLinks.log ||= []).push({
                    linkId: String(link?.id),
                    originId: String(link?.origin_id),
                    before,
                    after: next,
                });
            }
            return prev.apply(this, arguments);
        } finally {
            try { ctx.restore(); } catch (e) {}
        }
    };
}



function buildLevels(activeIds, graph) {
    const nodes = graph?._nodes || [];
    const byId = new Map();
    for (const n of nodes) byId.set(String(n.id), n);

        const linkSource = new Map();
    for (const n of nodes) {
        for (const out of n.outputs || []) {
            for (const lid of out?.links || []) {
                if (lid != null) linkSource.set(String(lid), n);
            }
        }
    }

        const parents = new Map();
    const children = new Map();
    for (const id of activeIds) {
        parents.set(id, []);
        children.set(id, []);
    }
    for (const id of activeIds) {
        const node = byId.get(id);
        if (!node) continue;
        for (const inp of node.inputs || []) {
            const lid = inp?.link;
            if (lid == null) continue;
            const src = linkSource.get(String(lid));
            if (!src) continue;
            const sid = String(src.id);
            if (!activeIds.has(sid)) continue;
            parents.get(id).push(sid);
            if (children.has(sid)) children.get(sid).push(id);
        }
    }

        const level = new Map();
    let remaining = new Set(activeIds);
    let guard = 0;
    while (remaining.size && guard++ < 500) {
        const ready = [];
        for (const id of remaining) {
            const ps = parents.get(id) || [];
            if (ps.every((p) => level.has(p))) ready.push(id);
        }
        if (!ready.length) {
                        const maxLv = level.size ? maxOf(level.values()) : 0;
            for (const id of remaining) level.set(id, maxLv + 1);
            break;
        }
        for (const id of ready) {
            const ps = parents.get(id) || [];
            let lv = 0;
            for (const p of ps) lv = Math.max(lv, (level.get(p) ?? -1) + 1);
            level.set(id, lv);
            remaining.delete(id);
        }
    }

    const maxLv = level.size ? maxOf(level.values()) : -1;
    const buckets = [];
    for (let i = 0; i <= maxLv; i++) buckets.push([]);
    for (const [id, lv] of level) buckets[lv].push(id);

    return { level, buckets, levelCount: maxLv + 1 };
}

function buildFlowEdges(activeIds, graph) {
    const nodes = graph?._nodes || [];
    if (!nodes.length) return [];

        const byId = new Map();
    for (const n of nodes) byId.set(String(n.id), n);

    const linkTarget = new Map();      
    for (const n of nodes) {
        for (const inp of n.inputs || []) {
            if (inp?.link != null) linkTarget.set(String(inp.link), n);
        }
    }

    const edges = [];
    for (const n of nodes) {
        const fromId = String(n.id);
        if (!activeIds.has(fromId)) continue;
        for (const out of n.outputs || []) {
            for (const lid of out?.links || []) {
                if (lid == null) continue;
                const target = linkTarget.get(String(lid));
                if (!target) continue;
                const toId = String(target.id);
                if (!activeIds.has(toId)) continue;
                edges.push({ lid: String(lid), from: fromId, to: toId });
            }
        }
    }
    return edges;
}

function prepareFlow() {
    const s = st();
    const graph = app?.graph;
    if (!graph || !s.analyzed) return;

    try {
        const L = buildLevels(s.activeIds, graph);
        s.levels = L.level;
        s.levelCount = L.levelCount;
        s.flowEdges = buildFlowEdges(s.activeIds, graph);
    } catch (e) {
        console.warn(TAG, "分层失败，描边降级为全部同亮度", e);
        s.levels = null;
        s.levelCount = 0;
        s.flowEdges = [];
    }
}

function pointOnLink(a, b, t) {
    const ax = a[0], ay = a[1], bx = b[0], by = b[1];
    const dist = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2);
    const off = Math.max(30, dist * 0.25);
    const cp1x = ax + off, cp1y = ay;      
    const cp2x = bx - off, cp2y = by;      
    const u = 1 - t;
    const x = u * u * u * ax + 3 * u * u * t * cp1x + 3 * u * t * t * cp2x + t * t * t * bx;
    const y = u * u * u * ay + 3 * u * u * t * cp1y + 3 * u * t * t * cp2y + t * t * t * by;
    return [x, y];
}

function strokeFlowLine(ctx, a, b, alpha = 1, color = FLOW_COLOR) {
    if (!Array.isArray(a) || !Array.isArray(b)) return;
    ctx.save();
    try {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = color;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";

                const m = ctx.getTransform ? ctx.getTransform() : null;
        const k = m ? (Math.hypot(m.a, m.b) || 1) : 1;
        const px = (v) => v / k;      

                const ax = a[0], ay = a[1], bx = b[0], by = b[1];
        const dist = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2);
        const off = Math.max(30, dist * 0.25);

        const path = () => {
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.bezierCurveTo(ax + off, ay, bx - off, by, bx, by);
        };

                ctx.lineWidth = px(FLOW_WIDTH + 4);
        ctx.globalAlpha = alpha * 0.18;
        path();
        ctx.stroke();

        ctx.lineWidth = px(FLOW_WIDTH);
        ctx.globalAlpha = alpha;
        path();
        ctx.stroke();

                const t0 = 0.60, t1 = 0.68;
        const p0 = pointOnLink(a, b, t0);
        const p1 = pointOnLink(a, b, t1);
        const ang = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
        if (isFinite(ang)) {
            const cx = p1[0], cy = p1[1];
                        const size = px(ARROW_SCREEN_SIZE);
            ctx.save();
            ctx.globalAlpha = Math.min(1, alpha + 0.15);
            ctx.fillStyle = color;
            ctx.translate(cx, cy);
            ctx.rotate(ang);
            ctx.beginPath();
            ctx.moveTo(size * 0.9, 0);              
            ctx.lineTo(-size * 0.55, size * 0.62);  
            ctx.lineTo(-size * 0.55, -size * 0.62); 
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }
    } finally {
        ctx.restore();
    }
}




function el(tag, css, text) {
    const e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text != null) e.textContent = text;
    return e;
}


const PANEL_POS_KEY = "ntFlowPanelPos";

function readPanelPos() {
    try {
        const raw = localStorage.getItem(PANEL_POS_KEY);
        if (!raw) return null;
        const o = JSON.parse(raw);
        const left = Number(o?.left);
        const top = Number(o?.top);
        if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
                const maxL = Math.max(0, window.innerWidth - 80);
        const maxT = Math.max(0, window.innerHeight - 40);
        return {
            left: Math.min(Math.max(0, left), maxL),
            top: Math.min(Math.max(0, top), maxT),
        };
    } catch (e) {
        return null;
    }
}

function writePanelPos(left, top) {
    try {
        localStorage.setItem(PANEL_POS_KEY, JSON.stringify({ left, top }));
    } catch (e) {
            }
}

function makePanelDraggable(box, handle) {
    let dragging = false;
    let startX = 0, startY = 0, startLeft = 0, startTop = 0;

    handle.onpointerdown = (e) => {
                if (e.target && e.target.closest && e.target.closest("button")) return;
        e.preventDefault();
        e.stopPropagation();
        const r = box.getBoundingClientRect();
                box.style.left = r.left + "px";
        box.style.top = r.top + "px";
        box.style.right = "auto";
        startLeft = r.left;
        startTop = r.top;
        startX = e.clientX;
        startY = e.clientY;
        dragging = true;
        try { handle.setPointerCapture(e.pointerId); } catch (err) {}
        document.body.style.userSelect = "none";
    };

    handle.onpointermove = (e) => {
        if (!dragging) return;
        e.preventDefault();
        e.stopPropagation();
        const w = box.offsetWidth || 280;
        const h = box.offsetHeight || 120;
                const nextLeft = Math.min(
            Math.max(-w + 80, startLeft + (e.clientX - startX)),
            window.innerWidth - 80
        );
        const nextTop = Math.min(
            Math.max(0, startTop + (e.clientY - startY)),
            window.innerHeight - 40
        );
        box.style.left = nextLeft + "px";
        box.style.top = nextTop + "px";
    };

    const endDrag = (e) => {
        if (!dragging) return;
        dragging = false;
        try { handle.releasePointerCapture(e.pointerId); } catch (err) {}
        document.body.style.userSelect = "";
                const r = box.getBoundingClientRect();
        writePanelPos(Math.round(r.left), Math.round(r.top));
    };
    handle.onpointerup = endDrag;
    handle.onpointercancel = endDrag;

        window.addEventListener("pointerup", (e) => {
        if (dragging) endDrag(e);
    });
}

function ensurePanel() {
    let box = document.getElementById(PANEL_ID);
        if (box) {
        if (box.__ntLang === ntLang()) return box;
        box.remove();
        box = null;
    }

    box = el("div", "");
    box.id = PANEL_ID;
    box.__ntLang = ntLang();
        const saved = readPanelPos();
    const basePos = saved
        ? `top:${saved.top}px;left:${saved.left}px;`
        : "top:70px;left:14px;";
        box.style.cssText =
        "position:fixed;" + basePos + "width:280px;z-index:9500;" +
        "display:none;flex-direction:column;gap:8px;padding:10px;" +
        "pointer-events:auto;" +
        "background:rgba(30,30,34,.97);border:1px solid #555;border-radius:8px;" +
        "box-shadow:0 10px 28px rgba(0,0,0,.55);color:#ddd;font-size:12px;";

    const head = el("div", "display:flex;align-items:center;gap:6px;cursor:move;user-select:none;pointer-events:auto;");
    head.append(
        el("div", "flex:1 1 auto;font-weight:700;font-size:12.5px;color:#e8ecf5;", T("panelTitle")),
    );
        head.append(
        el("div", "font-size:10px;color:#7cc4ff;font-weight:400;", NTFLOW_VERSION),
    );
    const close = el(
        "button",
        "width:20px;height:20px;padding:0;background:#333;border:1px solid #555;" +
            "border-radius:4px;color:#ccc;cursor:pointer;",
        "✕"
    );
    close.onclick = () => { box.style.display = "none"; };
        close.onpointerdown = (e) => e.stopPropagation();
    head.appendChild(close);
    box.appendChild(head);
    makePanelDraggable(box, head);

        const btns = el("div", "display:flex;gap:6px;flex-wrap:wrap;");
    const mkBtn = (label, title, fn) => {
        const b = el(
            "button",
            "flex:1 1 0;min-width:0;height:24px;padding:0 8px;background:#333;" +
                "border:1px solid #555;border-radius:4px;color:#ddd;cursor:pointer;font-size:11px;",
            label
        );
        b.title = title;
        b.onclick = fn;
        return b;
    };
    btns.append(
        mkBtn(T("btnPreview"), T("btnPreviewTip"), () => analyzePreview()),
        mkBtn(T("btnClear"), T("btnClearTip"), () => {
            const s = st();
            s.enabled = false;
            s.analyzed = false;
            s.activeIds.clear();
            s.idleIds.clear();
            s.idleLinks.clear();
            s.stats = null;
            s.levels = null;
            s.levelCount = 0;
            s.flowEdges = null;
            redraw();
            renderPanel();
        }),
    );
    box.appendChild(btns);


    
        const drop = el(
        "div",
        "border:1px dashed #666;border-radius:6px;padding:10px 6px;text-align:center;" +
            "color:#8a8a94;font-size:11px;line-height:1.5;cursor:pointer;",
        T("dropImage")
    );
    drop.style.whiteSpace = "pre-line";
    drop.ondragover = (e) => {
        e.preventDefault();
        drop.style.borderColor = ACTIVE_COLOR;
        drop.style.color = "#ccc";
    };
    drop.ondragleave = () => {
        drop.style.borderColor = "#666";
        drop.style.color = "#8a8a94";
    };
    drop.ondrop = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        drop.style.borderColor = "#666";
        drop.style.color = "#8a8a94";
        const f = e.dataTransfer?.files?.[0];
        if (!f) return;
        await analyzeImage(f);
    };
        const fileInput = el("input", "display:none;");
    fileInput.type = "file";
    fileInput.accept = "image/png";
    fileInput.onchange = async () => {
        const f = fileInput.files?.[0];
        if (f) await analyzeImage(f);
    };
    drop.onclick = () => fileInput.click();
    box.append(drop, fileInput);

        window.__ntFlowApi = {
        analyzeImage,
        analyzePreview,
        readPngMeta,
        computeActiveSet,
        applyResult,
        state: st,
        version: NTFLOW_VERSION,
    };

        try {
        window.__ntFlowVersion = NTFLOW_VERSION;
        const n = (app?.graph?._nodes || []).length;
        console.log(
            `%c[出图链路] 已加载 ${NTFLOW_VERSION}  画布节点=${n}`,
            "background:#1f6f43;color:#fff;padding:2px 6px;border-radius:3px;font-weight:700"
        );
    } catch (e) {  }

            const stats = el("div", "display:none;");
    stats.className = "nt-flow-stats";
    box.appendChild(stats);

    document.body.appendChild(box);
    return box;
}

function renderPanel() {
        const box = document.getElementById(PANEL_ID);
    if (!box) return;
    const statsEl = box.querySelector(".nt-flow-stats");
    if (statsEl) {
        statsEl.innerHTML = "";
        statsEl.style.display = "none";
    }
}



function notify(msg, ok = true) {
    try {
        let box = document.getElementById("nt-flow-toast");
        if (!box) {
            box = el("div", "");
            box.id = "nt-flow-toast";
            box.style.cssText =
                "position:fixed;right:18px;bottom:18px;z-index:999999;pointer-events:none;" +
                "display:flex;flex-direction:column;gap:6px;align-items:flex-end;";
            document.body.appendChild(box);
        }
        const item = el(
            "div",
            "max-width:320px;padding:8px 12px;border-radius:6px;font-size:12px;line-height:1.5;" +
                "box-shadow:0 6px 18px rgba(0,0,0,.45);color:#e8ecf5;" +
                (ok ? "background:rgba(30,60,40,.96);border:1px solid #2e7d4f;"
                    : "background:rgba(96,38,38,.96);border:1px solid #a04a4a;"),
            msg
        );
        box.appendChild(item);
        setTimeout(() => item.remove(), 2600);
    } catch (e) {}
}


app.registerExtension({
    name: "NodeTools.FlowViz",

    async setup() {
                getObjectInfoCache();

                                st();

        const wait = setInterval(() => {
            if (!app?.graph) return;
            clearInterval(wait);
            installRunListeners();
            ensurePanel();
                        addMenuEntry();
        }, 200);
    },
});

function addMenuEntry() {
    const proto = window.LGraphCanvas?.prototype;
    if (!proto || proto.__ntFlowMenuHooked) return;
    proto.__ntFlowMenuHooked = true;

        const findAnchorIndex = (opts) => {
                const ANCHOR_RE = /复制连线情况|复制連線情況|NodeTools\s*排查|Copy wiring|NodeTools\s*debug/i;
        let found = -1;
        for (let i = 0; i < opts.length; i++) {
            const c = opts[i]?.content;
            if (typeof c === "string" && ANCHOR_RE.test(c)) found = i;  
        }
        return found;
    };

    const origMenu = proto.getCanvasMenuOptions;
    proto.getCanvasMenuOptions = function () {
        const r = origMenu ? origMenu.apply(this, arguments) : [];
        try {
            const opts = Array.isArray(r) ? r : [];
            const item = {
                content: T("menuTitle"),
                callback: () => {
                    const box = ensurePanel();
                    box.style.display = "flex";
                    renderPanel();
                },
            };

            const anchor = findAnchorIndex(opts);
            if (anchor >= 0) {
                                opts.splice(anchor + 1, 0, item);
            } else {
                                opts.push(null, item);
            }
            return opts;
        } catch (e) {
            return r;
        }
    };
}
