import { app } from "../../../scripts/app.js";

/**
 * NodeTools 工作流流向可视化（flow_viz）
 * ═══════════════════════════════════════════════════════════════════
 * 主人 2026-12-08 需求（原话）：
 *   「就是可以看实际走的工作流流向。应用场景：在工作流复杂或者有多个切换等等开关时，
 *     我想看一下实际真的走了哪些用得上的节点（而不是只要走了就行），也方便我调整优化工作流。
 *     以及最好我拖入一个output的图片也能看到」
 *   「我要的可以看到的，是指能直接可视化在我工作流上看到的。
 *     而不是你列出来哪些走了哪些没走。你懂我意思吗？」
 *   → 确认：走了的节点加亮色描边；没走到的节点变暗（半透明）；
 *     缓存的节点**算走了、同一种颜色**（「缓存也应该是comfyui方便效率和机器的」）。
 *
 * ★ 与情景控制器「🔆 高亮绑定节点」的冲突规避（重要）★★
 *   那个功能在 scenario_controller.js 里**也**劫持 `LGraphCanvas.prototype.drawNode`，
 *   在节点**外侧 -4px** 画 3px 圆角框 + shadowBlur:8 发光。
 *   本文件的做法刻意错开，两边可以同时开：
 *     · 位置：画在节点**内侧**（一条 3px 竖色条 + 顶部横条），不是外扩框
 *     · 样式：不加 shadow/发光，避免两圈光晕糊在一起
 *     · 包装方式：两边都是 `orig.apply(this, arguments)` 链式包装同一个 orig，
 *       谁先装谁先执行，天然不互相破坏（各自 try/catch，互不影响）
 *
 * ★ 数据来源（三条，都是实测确认过的）★★
 *   ① 预演：`app.graphToPrompt(graph)`（scripts/app.ts:1738）
 *      返回 { workflow, output }，output 就是真正会提交的 prompt（key=nodeId）。
 *      **不需要真跑一次**。
 *   ② 真实运行：监听 WebSocket 事件
 *      · `execution_cached`（executionStore.ts:637）→ 命中缓存的节点 id 列表
 *      · `execution_success` → 一轮跑完
 *      缓存节点**算走过**（主人的意思：缓存只是 ComfyUI 的效率手段，不影响"实际走了"）。
 *   ③ 拖入 output 图：ComfyUI 存图时把 `prompt` + `workflow` 写进 PNG 的 tEXt 块，
 *      读出来直接分析（实测 ComfyUI_10145_.png：prompt 138 个节点 / workflow 226 个）
 *
 * ★ 判定"真参与"的三层过滤（实测数据支撑）★★
 *   工作流全部节点            226
 *     ↓ 去掉 bypass / mute（mode 4/2）
 *   提交进 prompt             138
 *     ↓ 从输出节点反向遍历
 *   真正参与产出              129
 *     ↓ 剩下的
 *   空转（提交了但结果没人用）    9
 *   ※ 所以「在 prompt 里」≠「真参与」，必须做反向可达性分析。
 */

const TAG = "[NodeTools-flow]";

/* ================================================================
 * 常量
 * ================================================================ */

/**
 * ★ 脚本版本号 —— **每次改本文件都必须 +1**。
 *
 * 用途：平台会缓存 `extensions/*.js`，用户按 Ctrl+Shift+R 也未必刷得掉。
 * 用户报「点了没反应」时，先让他在控制台敲：
 *     window.__ntFlowVersion
 * 就知道浏览器跑的是哪一份，避免在磁盘上盲目改。
 *
 * 面板标题栏也会显示这个版本，肉眼可见。
 */
const NTFLOW_VERSION = "v16";

/** 面板 / 状态单例 key */
const PANEL_ID = "nt-flow-panel";
const STATE_KEY = "__ntFlowViz";

/* ================================================================
 * 界面文案（中 / 英）
 * ================================================================
 *
 * ★ 2026-12-11 新增：本文件原来**完全没有翻译机制**，菜单项、面板标题、
 *   按钮、提示全是硬编码中文——英文界面的用户看到的是中文。
 *
 * 判断语言的规则**照抄 nodeInserter.js 的 menuLang()**，不另立一套：
 *   ① app.ui.settings "Comfy.Locale" → ② <html lang> → ③ navigator.language
 * 取到以 "zh" 开头就是中文，否则英文。
 *
 * 为什么单独写一份而不从 nodeInserter 里 import：
 *   三个 .js 是各自独立加载的扩展脚本，互相拿不到对方的私有函数
 *   （开发笔记 §6.1 那条「同一套判定各写一份」的老坑）。
 *   这里只抄 6 行判断逻辑，比跨文件依赖安全。
 *
 * 注意：console.warn 里的中文**故意不翻译**——那些是排查日志，
 *   要能和已有的交接文档对得上才有用。
 */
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

/** 取文案；{name} 占位符按 vars 替换。取不到就退回 key 本身，绝不抛异常。 */
function T(key, vars) {
    const t = NT_TEXT[ntLang()]?.[key] ?? NT_TEXT.zh[key] ?? key;
    if (!vars) return t;
    return String(t).replace(/\{(\w+)\}/g, (_m, k) => (vars[k] ?? ""));
}

/** 视觉参数 */
const ACTIVE_COLOR = "#22c55e";      // 走了：绿
const IDLE_DIM = 0.22;               // 没走到的节点：整体压到 22% 亮度
const IDLE_LINK_DIM = 0.15;          // 没走到的连线：压到 15%（比节点更淡，避免喧宾夺主）
const STRIPE_W = 4;                  // 内侧竖条宽度

/* ----------------------------------------------------------------
 * 流向的视觉：静态渐变描边
 * ---------------------------------------------------------------- */

/**
 * ★★ 2026-12-09 五修：删掉「呼吸+光点」和「分段推进」，只留动态描边 ★★
 *
 * 主人原话：「？呼吸光点 和分段推进可以不要了。」
 *
 * 所以现在**没有模式切换**：分析完就一种效果 —— 沿连线跑动的虚线。
 * 下面这些常量还留着，是因为绘制里要用的数值都从这里取，
 * 而不是每个调用点各写一个魔数。
 */

/* ----------------------------------------------------------------
 * 流向的视觉：静态渐变描边（不做动画）
 * ---------------------------------------------------------------- */

/**
 * ★★ 2026-12-09 六修：去掉动画，只留静态样式 ★★
 *
 * 主人原话：「以及还是不要动画了，我发现效果不好，那家不如不要，
 *            就留着现在这个静态的样式就成，占用还小。」
 *
 * 所以现在：
 *   · 不跑任何动画（没有 requestAnimationFrame，没有重播/停按钮）
 *   · 走到的连线**描一层更粗更亮的绿线**，粗细/亮度按层级渐变
 *   · 上游亮、下游淡 → 顺序感仍然在，但画面是静止的，开销几乎为零
 *
 * 为什么不用虚线了：虚线不动就只是"断断续续的线"，
 * 反而比实线更难看清；实线加渐变既清楚又省。
 */

/**
 * ★★ 2026-12-09 十二修：描边"看不到效果"的原因与修法 ★★
 *
 * 主人：「流向描边：13 个层级（上游亮→下游淡）这个没看到效果在哪里」
 *
 * 先量了实际数据（`diag_stroke_invisible.py`）：
 *   · 平台默认连线颜色 = #aaaaaa（灰）、lineWidth = 3
 *   · 我的描边 = #4ade80（绿）、lineWidth = 3.2、alpha 末端降到 0.38
 *   · 开/关描边对比：绿色像素 15481 vs 8514，**差 6967** →
 *     **描边确实画出来了**，不是没画。
 *
 * 那为什么"看不到"？三个原因叠在一起：
 *
 *   ① **宽度只比原线粗 0.2px**（3.2 vs 3）—— 完全被原线吞掉，
 *      看起来只是"原来那条线变了点颜色"
 *   ② **alpha 末端 0.38** —— 下游那段淡到几乎和灰色原线一样
 *   ③ **颜色和"没走到"的对比不够** —— 用户看图时没有参照物
 *
 * 修法：
 *   · 宽度 3.2 → **5**（明确比原线粗，一眼能看出是"叠了一层"）
 *   · alpha 底线 0.38 → **0.55**（最淡也要能看清）
 *   · 颜色换成更亮的 **#5ef08a**（比原灰线醒目）
 *   · 加一层极淡的外发光，让它在缩小时也显眼
 */

/**
 * 箭头在**屏幕**上的大小（像素）。
 *
 * ★ 十五修：原来用的是 `max(5, FLOW_WIDTH*2.2)` 个**画布坐标**，
 *   在 42% 缩放下只有 4.6 屏幕像素，肉眼看不见。
 *   现在按屏幕像素固定，绘制时除以当前缩放系数（见 strokeFlowLine）。
 */
const ARROW_SCREEN_SIZE = 13;

/** 描边宽度：必须明显大于平台默认的 lineWidth(3)，否则会被原线吞掉 */
const FLOW_WIDTH = 5;

/** 描边颜色（比平台默认的 #aaaaaa 醒目） */
const FLOW_COLOR = "#5ef08a";

/**
 * 亮度按层级渐变：第 0 层最亮，最后一层淡一些（但**不能淡到看不见**）。
 *
 * 第一版 FAR = 0.38，实测下游那段几乎和灰色原线混在一起 →
 * 主人反馈"看不到效果"。现在底线抬到 0.55。
 */
const FLOW_ALPHA_NEAR = 1.0;
const FLOW_ALPHA_FAR = 0.55;

/** node.mode 语义（LGraphEventMode） */
const MODE_ALWAYS = 0;
const MODE_NEVER = 2;
const MODE_BYPASS = 4;

/* ================================================================
 * 全局状态
 * ================================================================ */

/**
 * 状态放在 window 上（不是模块作用域），原因：
 * 插件脚本可能被热重载/重复注入，模块作用域会重置，而用户不想每次刷新都丢分析结果。
 */
function st() {
    if (!window[STATE_KEY]) {
        window[STATE_KEY] = {
            enabled: false,        // 总开关：关着就完全不碰渲染
            analyzed: false,       // 是否已经算过一次
            source: null,          // 'preview' | 'run' | 'image'
            activeIds: new Set(),  // 真正参与的节点 id（字符串）
            idleIds: new Set(),    // 没走到的节点 id
            idleLinks: new Set(),  // 没走到的连线 id
            stats: null,           // 统计信息，给面板显示
            hookInstalled: false,
            linkHookInstalled: false,   // 连线钩子（单独装，节点钩子失败也能装）

            /* ---- 流向描边（静态，无动画） ---- */
            /** 拓扑分层结果：Map<nodeId, 层号> —— 决定连线亮度的渐变 */
            levels: null,
            levelCount: 0,
            /** 走到的连线（备查） */
            flowEdges: null,
        };
    }
    return window[STATE_KEY];
}

/* ================================================================
 * 分析核心：给定一份 prompt（{nodeId: {class_type, inputs}}），算出真实参与集合
 * ================================================================ */

/**
 * 从 prompt 反向遍历，求"真正参与产出"的节点集合。
 *
 * 为什么要这一步：prompt 里有 138 个节点，但从**真终端**往回走只到得了 129 个。
 * 那 9 个（实测：LoRALoaderFull×2、ImpactSwitch、SceneController 等）
 * 是"提交了但结果没人用"的空转节点 —— 正是主人想找出来的。
 *
 * ★★ 2026-12-09 修正（第一版算错了，这里记下为什么）★★
 *
 * 第一版找终端的判据是「类型名匹配 Save/Preview/Show… **或** 出度为 0」。
 * 实测发现那个"出度为 0"的兜底把结果全毁了：
 *   · `easy showAnything`、`MaskPreview+` 这类**中间预览**节点出度确实是 0
 *     （它们的输出没接到别处），于是被当成终端
 *   · 从它们往上游一拉，把本来"结果没人用"的 9 个节点也拉回来了
 *   · 实测：判据 A（或出度0）→ reachable=138、空转=0（错）
 *           判据 C（只按终端类型）→ reachable=129、空转=9（对）
 *
 * 所以**不能**用"出度 0"兜底。正确判据优先级：
 *   ① 平台 object_info 里的 `output_node === true`（最权威，本机 485 个）
 *   ② 拿不到 object_info 时，退回类型名匹配（已知不算出度）
 */
function computeActiveSet(prompt) {
    const ids = Object.keys(prompt || {});
    if (!ids.length) return { active: new Set(), sinks: [] };

    const isLink = (v) =>
        Array.isArray(v) && v.length === 2 &&
        typeof v[0] === "string" && typeof v[1] === "number";

    /**
     * ★★ 2026-12-09 九修：「主动脉」只从**真正出图**的节点算起 ★★
     *
     * 主人原话：「虽然它在跑。但它是分离的啊。就是，它并不参与到真正出图的地方。
     *            它只是在自己跑。这种就不算入工作流了。因为它是自己在那玩，
     *            没有汇入到和河流的主动脉上。」
     *            「那当然是最后啊。最后那一个节点」
     *            「如果718只在旁边玩，说明它不汇入主干。那么它的上游也不汇入主干。
     *              那么就都是一样的。无关。」
     *
     * 上一版把 `output_node === true` 的全都当终端，于是**预览节点**
     * （MaskPreview+ / PreviewImage / ShowAnything …）也成了"终点"，
     * 把它们单独拉起的整条支流都算成了"在工作"。
     *
     * 实测（光辉10-05-01 / 10145.png 的真实 prompt）：
     *   只从存图节点算      → 117 个
     *   从所有输出节点算    → 129 个
     *   差额 12 个全是预览：#691 #718 #721 #771 #780 #782 #784 #787 #847 #870 #901 #903
     *
     * 所以现在分两档：
     *
     *   · **存图/出图**（Save* / SaveImage* / 名字含 save|write|export 的）
     *       → 真正的主动脉终点，从它们反向 BFS
     *
     *   · **预览/调试**（Preview* / Show* / Display* …）
     *       → 不算终点。它们自己和它们拉起的上游**都不进 active**
     *          （除非那条链同时也汇入了存图节点）
     *
     * 只在"一个存图节点都找不到"时才退回旧行为（把预览也当终点），
     * 避免某些纯调试工作流什么都算不出来。
     */
    const SAVE_RE = /(Save|SaveImage|ImageSaver|Write|Export)/i;
    const PREVIEW_RE = /(Preview|Show|Display|Watch|Inspect|Viewer)/i;    /** 拿不到 object_info 时的兜底：名字像输出就算输出 */
    const SINK_RE = /(Save|Preview|Show|Display|Output|Send)/i;

    const saveSinks = new Set();
    const previewSinks = new Set();
    const otherSinks = new Set();

    const hasObjInfo = !!getObjectInfoCache()?.ready;

    for (const id of ids) {
        const ct = String(prompt[id]?.class_type || "");
        /**
         * 判据：
         *   · 有 object_info  → **只认** output_node（最权威，不再靠名字猜）
         *   · 没有            → 退回名字匹配
         * 这样避免把名字里带 "Output" 的中间节点误当终点。
         */
        const isOut = hasObjInfo ? isOutputNodeType(ct) : SINK_RE.test(ct);
        if (!isOut) continue;

        if (SAVE_RE.test(ct)) saveSinks.add(id);
        else if (PREVIEW_RE.test(ct)) previewSinks.add(id);
        else otherSinks.add(id);
    }

    /**
     * 终点集合的选择：
     *   有存图节点 → 只用存图的（预览整支不算，这是主人要的"主动脉"）
     *   没有存图节点 → 退回全部输出节点（否则什么都算不出来）
     */
    const sinks = saveSinks.size
        ? new Set([...saveSinks])
        : new Set([...previewSinks, ...otherSinks]);

    /**
     * 从终端反向 BFS。
     *
     * ★★ 2026-12-09 修正（主人反馈「全都亮了」）★★
     *
     * 第一版对每个节点的 inputs **全量遍历**，于是把 switch 的**所有分支**都算成走了。
     * 主人截图里 8 台 ImpactSwitch（尺寸/遮罩/VAE 那几台）全都亮、下游全亮，
     * 实际只走其中一路 —— 这就是"全都走了都显示"。
     *
     * 正确语义（读源码 + 本机实测，见 util_nodes.py 与本次会话记录）：
     *
     *  ┌ ImpactSwitch / LatentSwitch / SEGSSwitch
     *  │   多入 1 出，**inputN 声明了 lazy:True**，check_lazy_status() 只返回
     *  │   `input{select}` 这一个 → **没选中的上游压根不执行**
     *  │   所以反向遍历时只沿 `input{select}` 走，其余分支整枝剪掉。
     *  │
     *  ├ ImpactInversedSwitch（反向切换）
     *  │   1 入多出。input **不是惰性**（会主动求值），
     *  │   未选中的 output 返回 ExecutionBlocker → 下游整枝不执行。
     *  │   所以它不影响上游，但影响**哪个下游**被算到。
     *  │
     *  └ ImageMaskSwitch
     *     只取 `images{select}` / `mask{select}_opt`，
     *     其余 imagesN_opt / maskN_opt 不参与。
     *
     * ★ select 取值优先级（实测：控件=1 接线=2 → 走 2）：
     *     ① `select` 接了线 → 递归解析上游，取它的 `value` 常量
     *     ② 没接线 → 用 prompt 里 `inputs.select` 的常量
     *     ③ 都没有 → 1（Impact Pack 的默认值）
     */
    const selectOf = (id, depth = 0) => {
        if (depth > 12) return 1;
        const node = prompt[id];
        if (!node) return 1;
        const sel = node?.inputs?.select;
        if (isLink(sel)) {
            const upId = String(sel[0]);
            const up = prompt[upId];
            if (!up) return 1;
            // 上游可能是 ImpactInt / PrimitiveInt，取 value
            const v = up?.inputs?.value;
            if (typeof v === "number") return v;
            if (typeof v === "string" && v.trim() !== "" && !isNaN(Number(v))) {
                return Number(v);
            }
            // 上游也是个 switch（极少见）→ 继续往下追
            if (up?.inputs?.select !== undefined) return selectOf(upId, depth + 1);
            return 1;
        }
        if (typeof sel === "number") return sel;
        if (typeof sel === "string" && sel.trim() !== "" && !isNaN(Number(sel))) {
            return Number(sel);
        }
        return 1;
    };

    /**
     * ★★ 2026-12-09 七修：开关识别改成「按结构」，不再硬编码类型名 ★★
     *
     * 主人的要求：「我这个流向工具肯定是要对各种工作流都起效的。
     *              我要分享到网上的，不是只针对我这一个工作流起效噢」
     *
     * 原来的做法是按类型名白名单：`ImpactSwitch` / `LatentSwitch` / `SEGSSwitch` /
     * `ImageMaskSwitch` / `Switch conditioning [Crystools]`。
     * 换个没见过的开关（别的插件、新版本）就会把所有分支都点亮 —— 不通用。
     *
     * 改成**看结构**，任何插件只要长得像开关就能认出来：
     *
     *   ① 有一组「同构编号输入」≥2 个，且至少 2 个真的接了线
     *        input1 / input2 / input3 …
     *        images1 / images2_opt …
     *        latent1 / latent2 …
     *        on_true / on_false（成对，特殊处理）
     *
     *   ② 有一个「控制输入」决定选哪路
     *        select / index / choice（数字 → 对应编号）
     *        boolean（布尔 → on_true / on_false）
     *
     * 命中这两条就按开关处理：只走选中的那一路。
     *
     * ★ 为什么不能靠"平台已经裁过"：实测后端收到的 prompt 里
     *   `#919 ImpactSwitch` 的 input1~input4 **一个都没少**
     *   （=平台不做裁剪，真正裁的是后端 onprompt_for_switch，
     *    而那是执行时的事，我们分析时需要自己裁）。
     *
     * ★ 反向切换（1 入多出，如 ImpactInversedSwitch）**不适用**这条规则：
     *   它是"一份输入发给多个输出"，输入是非惰性的（会被主动求值），
     *   所以它的 input 该全量算，不能只看某一路。这类节点由 `upstreamOf` 的
     *   兜底分支处理（全量走），不需要在这里特殊判断。
     */

    /** 编号型输入的常见前缀（同构组） */
    const SWITCH_SLOT_RE = /^(input|images|image|mask|latent|segs|conditioning|value|any)(\d+)(_opt)?$/;
    /** 控制输入名（数字型） */
    const SELECT_KEYS = ["select", "index", "choice", "switch_index", "selected"];
    /** 由 boolean 控制的一对输入 */
    const BOOL_PAIR = ["on_true", "on_false"];

    /**
     * 解析 boolean 输入的值。
     * 支持：直接常量 / 顺着 link 找上游的 value（PrimitiveBoolean、布尔表达式节点等）。
     */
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
            // 上游也可能是个布尔表达式节点 → 继续往下追
            if (up?.inputs?.boolean !== undefined) return booleanOf(String(b[0]), depth + 1);
            return false;
        }
        if (typeof b === "boolean") return b;
        return false;
    };

    /**
     * 判断一个 prompt 节点是不是"多入 1 出"的开关，并算出哪些输入槽该走。
     *
     * @returns {null | {kind:'index'|'bool', slots:Set<string>, ctrl:string|null}}
     *          null = 不是开关（普通节点，全量走）
     */
    const switchSlotsOf = (id) => {
        const node = prompt[id];
        if (!node) return null;
        const ins = node.inputs || {};
        const keys = Object.keys(ins);
        const ct = String(node.class_type || "");

        /**
         * ★★ 第 1 层（最权威）：插件自己声明了 lazy 输入 ★★
         *
         * `object_info` 里某个输入带 `{"lazy": true}`，意思是"这个输入不一定被求值"。
         * 典型就是开关：Impact Pack 的 GeneralSwitch 只给 input1 声明 lazy，
         * 配合 `check_lazy_status()` 返回 `[input{select}]` → 只有选中的那路会跑。
         *
         * 所以只要有 lazy 声明，就按"开关"处理：
         *   · 有 select/index → 只留对应的那一路
         *   · 有 boolean      → on_true/on_false 二选一
         *   · 都没有          → 保守起见不裁（宁可多标也不漏标）
         *
         * 这样任何插件只要正确声明了 lazy，我们都不用认识它。
         */
        const lazySet = lazyInputsOf(ct);
        if (lazySet) {
            // on_true / on_false 成对 + boolean
            if (BOOL_PAIR.every((k) => k in ins) && ("boolean" in ins || lazySet.has("on_true"))) {
                const on = booleanOf(id);
                return { kind: "bool", slots: new Set([on ? "on_true" : "on_false"]), ctrl: "boolean" };
            }
            // 编号型 + 数字控制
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
            // 声明了 lazy 但看不出怎么选 → 不裁，退回全量（保守）
        }

        // ---- 第 2 层：on_true / on_false 成对 + boolean（结构判据）----
        const hasPair = BOOL_PAIR.every((k) => k in ins);
        if (hasPair) {
            const on = booleanOf(id);
            return {
                kind: "bool",
                slots: new Set([on ? "on_true" : "on_false"]),
                ctrl: "boolean",
            };
        }

        // ---- 第 3 层：编号型同构输入 + 数字控制（结构判据）----
        // 按前缀分组（images1 与 images2_opt 归到同一组 "images"）
        const groups = new Map();   // base -> { slots: [name...], wired: count }
        for (const k of keys) {
            const m = SWITCH_SLOT_RE.exec(k);
            if (!m) continue;
            const base = m[1];
            if (!groups.has(base)) groups.set(base, { slots: [] });
            groups.get(base).slots.push(k);
        }
        if (!groups.size) return null;

        // 找到"接了线且数量≥2"的最大组
        let best = null;
        for (const [base, g] of groups) {
            if (g.slots.length < 2) continue;
            const wired = g.slots.filter((k) => isLink(ins[k])).length;
            if (wired < 2) continue;                 // 只有 1 个接了线 = 不是开关
            if (!best || wired > best.wired) best = { base, slots: g.slots, wired };
        }
        if (!best) return null;

        // 必须有数字型控制输入
        const ctrlKey = SELECT_KEYS.find((k) => k in ins);
        if (!ctrlKey) return null;

        const want = selectOf(id);                    // 选中的编号
        // 收集这个组里"编号 == want"的槽（可能是 images2 和 mask2_opt 两个）
        const keep = new Set();
        for (const k of keys) {
            const m = SWITCH_SLOT_RE.exec(k);
            if (!m) continue;
            if (Number(m[2]) !== want) continue;
            // 同前缀组（images2 / mask2_opt 属于同一编号族，都算）
            keep.add(k);
        }
        // 如果按编号精确匹配一个都没有，退回"组内带这个编号的"
        if (!keep.size) {
            const m2 = new RegExp("^" + best.base + want + "(_opt)?$");
            for (const k of best.slots) if (m2.test(k)) keep.add(k);
        }
        // 仍然空 → 选中的那路没接线，等于没有产出，只留控制输入
        return { kind: "index", slots: keep, ctrl: ctrlKey };
    };

    /** 给定一个节点，返回它真正会被求值的那些上游节点 id */
    const upstreamOf = (id) => {
        const node = prompt[id];
        if (!node) return [];
        const ins = node.inputs || {};
        const out = [];

        // ---- 开关：只走选中的那一路（+ 控制输入本身）----
        const sw = switchSlotsOf(id);
        if (sw) {
            for (const k of sw.slots) {
                const v = ins[k];
                if (isLink(v)) out.push(String(v[0]));
            }
            // 控制输入的源头也要算（那个 ImpactInt / PrimitiveBoolean 真的要跑）
            if (sw.ctrl && isLink(ins[sw.ctrl])) out.push(String(ins[sw.ctrl][0]));
            return out;
        }

        // ---- 普通节点（含反向切换）：全量走 ----
        // 反向切换的 input 是非惰性的，会被主动求值 → 全量带上是对的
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

/**
 * ★ 十九修：安全求最大值（替代 `Math.max(...iterable)`）
 *
 * `Math.max(...level.values())` 在节点数很大时会抛 `RangeError:
 * Maximum call stack size exceeded` —— 展开运算符会把每个值当成一个实参，
 * 而 JS 引擎对实参个数有上限（V8 约 65535 / 125k 视版本）。
 *
 * 虽然一般的 ComfyUI 工作流到不了这个量级，但这是个**静默崩溃点**：
 * 一旦触发，buildLevels 抛异常 → prepareFlow 的 catch 把 levels 置空
 * → 描边全部同亮度，用户只会看到"层级不生效"，很难联想到是这里。
 *
 * 改成普通循环，零风险。
 */
function maxOf(iter) {
    let m = -Infinity;
    for (const v of iter) if (v > m) m = v;
    return m;
}

/**
 * 某个 class_type 是不是"输出节点"。
 * 数据来自平台 `/object_info`（每个节点有 `output_node: true/false`，本机 485 个 true）。
 * 缓存在 window 上，只取一次。
 */
function isOutputNodeType(classType) {
    const cache = getObjectInfoCache();
    if (cache && cache.outputNodes) {
        if (cache.outputNodes.has(classType)) return true;
        // 拿到了完整名单就以它为准（查不到就是 false），不再靠类型名猜
        if (cache.ready) return false;
    }
    return false;
}

function getObjectInfoCache() {
    if (!window.__ntFlowObjInfo) {
        window.__ntFlowObjInfo = {
            ready: false,
            outputNodes: new Set(),   // output_node === true 的类型
            lazyInputs: new Map(),    // class_type -> Set(声明了 lazy:true 的输入名)
        };
        // 异步拉一次 object_info，拉完把需要的东西存起来
        (async () => {
            try {
                const res = await fetch("/object_info");
                if (!res.ok) return;
                const d = await res.json();
                const outs = new Set();
                const lazy = new Map();

                for (const [name, v] of Object.entries(d || {})) {
                    if (v && v.output_node) outs.add(name);

                    /**
                     * ★★ 2026-12-09 八修：读插件自己声明的 `lazy: true` ★★
                     *
                     * 这是判定"哪些输入会被惰性求值（= 可能被跳过）"的**权威来源**，
                     * 比按类型名硬编码或按结构猜都可靠：是插件自己在
                     * `INPUT_TYPES` 里写的 `{"lazy": True}`（如 Impact Pack 的
                     * GeneralSwitch 只给 input1 声明 lazy），后端原样暴露在 object_info 里。
                     *
                     * 实测本机：
                     *   ImpactSwitch                  → lazy: input1
                     *   Switch conditioning[Crystools]→ lazy: on_true, on_false
                     *   ImageMaskSwitch               → 无（见下）
                     *   ImpactInversedSwitch          → 无（正确，它不该裁）
                     */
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

/**
 * 这个 class_type 声明了哪些 lazy 输入？
 * @returns {Set<string>|null}  null = 没声明 / 拿不到对象信息
 */
function lazyInputsOf(classType) {
    const cache = getObjectInfoCache();
    if (!cache || !cache.ready) return null;
    const s = cache.lazyInputs?.get(String(classType || ""));
    return s && s.size ? s : null;
}

/* ================================================================
 * 数据来源 ①：预演（不跑图）
 * ================================================================ */

/**
 * 把前端导出的 prompt 交给后端，过一遍所有 `on_prompt` 钩子，拿回**裁完的**版本。
 *
 * ★★ 2026-12-09 八修：这是「开关没选中那路该整条不算」的正解 ★★
 *
 * 主人的要求：「不走的那一个，那么这之前的流向这个不要的切换的选择支那肯定都是不走的。
 *              主要是这个逻辑。…这个逻辑你要想办法找到。」
 *
 * 一开始我在前端自己实现裁剪（认类型名：ImpactSwitch / Crystools / …）。
 * 问题：只认写死的类型，换个插件或新节点就失效 —— 不通用。
 *
 * 真正的答案在后端：ComfyUI 的 `on_prompt` 钩子链。
 * 每个插件在提交时都能改 prompt，**Impact Pack 就是在那里把没选中的
 * inputN 从 inputs 里删掉的**（impact_server.py:518-531）。
 *
 * 所以现在不再自己猜，而是调用 NodeTools 的只读接口
 * `/nodetools/flow/resolve`：它把 prompt 过一遍**所有**已注册钩子，
 * 返回处理完的结果。
 *
 *   · 任何插件、任何开关，只要它自己会裁剪 → 我们自动拿到正确结果
 *   · 不需要认识任何节点类型
 *   · 拿到的就是"真正会提交给执行引擎的东西"，不是推测
 *
 * 失败时（接口不可用 / 老版本）退回旧的本地裁剪，保证不崩。
 */
async function resolvePromptOnServer(prompt) {
    try {
        const api = app?.api;
        const post = api?.fetchApi
            ? (url, opt) => api.fetchApi(url, opt)
            : (url, opt) => fetch(url, opt);

        const res = await post("/nodetools/flow/resolve", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ prompt }),
        });
        if (!res || !res.ok) return null;
        const data = await res.json();
        const out = data?.prompt;
        if (!out || typeof out !== "object") return null;
        return out;
    } catch (e) {
        console.warn(TAG, "后端 resolve 不可用，退回本地裁剪", e);
        return null;
    }
}

async function analyzePreview() {
    const graph = app?.graph;
    if (!graph) return notify(T("noGraph"), false);

    let result;
    try {
        // app.graphToPrompt 是平台自己的导出函数（scripts/app.ts:1738）
        result = await app.graphToPrompt(graph, {});
    } catch (e) {
        console.warn(TAG, "graphToPrompt 失败", e);
        return notify(T("previewFailed") + (e?.message || e), false);
    }

    const prompt = result?.output;
    if (!prompt || typeof prompt !== "object") {
        return notify(T("previewNoPrompt"), false);
    }

    /**
     * ★★ 2026-12-09 十六修：去掉「先问后端裁剪」这一步 ★★
     *
     * 主人反馈「我点预演完全没用了」。
     *
     * 原来这里会先 await 一次 `/nodetools/flow/resolve` 网络请求，
     * 拿到结果再用它算。这个设计本身是为了支持 `sel_mode=true` 的开关，
     * 但对 `sel_mode=false`（主人这张图）它**什么都不裁**，
     * 只是平白多了一次 await + 多一条失败路径。
     *
     * 现在回到最朴素的流程：graphToPrompt → computeActiveSet → applyResult。
     * 不再有任何网络依赖，不再有 note 提示。
     */
    const { active } = computeActiveSet(prompt);
    applyResult(active, prompt, "preview");
}

/* ================================================================
 * 数据来源 ②：真实运行（WebSocket 事件）
 * ================================================================ */

/**
 * 从运行事件推断"走了哪些节点"。
 *
 * 后端在开跑时先发 `execution_cached`（列出命中缓存的节点），
 * 然后逐个节点发 `executing`。所以：
 *   走了 = 缓存的 ∪ 实际被执行的
 * 而"实际会被执行"的这份名单，最可靠的来源仍然是 graphToPrompt 的 output
 * （因为后端只接受 prompt 里有的节点）。
 *
 * 所以真实运行时的做法：
 *   1. 监听 execution_start，记下这次用的 prompt（前端能拿到）
 *   2. execution_cached 到达时记下缓存节点
 *   3. 两者合并 = 走过；prompt 之外的不算
 *
 * ★ 主人明确说过：缓存节点算走过，且同色，不区分。
 */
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
        try { api.addEventListener(name, fn); } catch (e) { /* 老版本没有 */ }
    };

    on("execution_start", () => {
        if (!st().enabled) return;
        runState.collecting = true;
        runState.cachedIds = new Set();
        runState.executedIds = new Set();
    });

    // 缓存命中的节点（executionStore.ts:637 平台自己也这么处理）
    on("execution_cached", (e) => {
        if (!st().enabled) return;
        const nodes = e?.detail?.nodes;
        if (Array.isArray(nodes)) {
            for (const n of nodes) runState.cachedIds.add(String(n));
        }
    });

    // 单节点开始执行
    on("executing", (e) => {
        if (!st().enabled) return;
        const d = e?.detail;
        if (d && d !== null && d !== undefined) {
            runState.executedIds.add(String(d));
        }
    });

    /**
     * ★★ 2026-12-09 二十三修：运行失败 / 被中断时状态会卡住 ★★
     *
     * 原来只监听 `execution_success`，也就是说：
     *
     *   · 跑到一半报错（execution_error）→ 不标记，画布保持分析前状态
     *   · 用户点「取消」（execution_interrupted）→ 同样不标记
     *   · `collecting` 永远停在 true，下一轮 `execution_start` 虽会重置，
     *     但如果用户不再跑图，这个状态就一直挂着
     *
     * 但对用户真正有用的是：**已经跑过的那些节点**。
     * 中途失败时，前面成功执行的节点是确实跑过的，应该标出来 ——
     * 这正是排查"跑到哪个节点崩了"的场景。
     *
     * 所以补三个事件：
     *   · execution_error       → 用已收集的 executedIds 标记一次
     *   · execution_interrupted → 同上
     *   · execution_timeout     → 同上（老版本可能没有，加了无害）
     *
     * 另外加一个「有新图开始时清掉旧的运行态」，避免上一轮的 executedIds
     * 混进下一轮（execution_start 已经重置，这里只是兜底）。
     */
    const flushPartial = (reason) => {
        if (!st().enabled) return;
        if (!runState.collecting && !runState.executedIds.size && !runState.cachedIds.size) {
            return;   // 没在收集，也没什么可标的 → 不打扰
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
        // 全是空就不覆盖画布（避免用户点取消后画面突然全灭）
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

/** 一轮跑完：把「缓存 ∪ 执行」跟当前画布对齐，算出走了/没走 */
function finishRun() {
    const graph = app?.graph;
    if (!graph) return;

    const wentIds = new Set([
        ...runState.cachedIds,
        ...runState.executedIds,
    ]);

    // 当前画布上的节点：走了的 = 在 wentIds 里
    // 注意：wentIds 是后端 id（字符串），画布节点 id 也是数字/字符串，统一成字符串比
    const active = new Set();
    for (const n of graph._nodes || []) {
        const id = String(n.id);
        if (wentIds.has(id)) active.add(id);
    }

    runState.collecting = false;
    applyResult(active, null, "run");
    notify(T("runDone", { n: active.size }), true);
}

/* ================================================================
 * 数据来源 ③：拖入 output 图片
 * ================================================================ */

/**
 * 从 PNG 的 tEXt 块里读 prompt / workflow（ComfyUI 存图时写入）
 *
 * ★★ 2026-12-09 修「拖图分析拿不到 prompt」★★
 *
 * 实测（diag_png.py，真图 ComfyUI_10145_.png）：
 *   tEXt 块能正常定位、key='prompt'、值长度 55711 都对，
 *   但 `JSON.parse` 报：`Unexpected token 'N', ..."hanged": [NaN]}` is not valid JSON`
 *
 * 根因：Python 的 `json.dump` 默认 `allow_nan=True`，会把 `float('nan')`
 * 写成裸 `NaN`、无穷大写成 `Infinity` / `-Infinity`。
 * 这是 **Python 扩展写法，不是标准 JSON** —— 浏览器 `JSON.parse` 严格遵守 RFC 8259，
 * 遇到 `NaN` 直接抛错；而 Python 的 `json.loads` 默认接受，所以我一开始在 Python 里
 * 验图是好的、到浏览器就失败，白查了一轮。
 *
 * 修法：解析前把这些裸字面量替换成 `null`（语义上等价于"这个值没有/无效"）。
 * 注意只替换**值位置**上的，不能动字符串里的内容，所以用带前后文边界的正则：
 *   · 前面必须是 `:`、`,`、`[`、空白之一（值的起始位置）
 *   · 后面必须是 `,`、`}`、`]`、空白之一（值的结束位置）
 */
function parseLooseJson(text) {
    try {
        return JSON.parse(text);          // 先按标准解析（绝大多数情况能过）
    } catch (e) {
        // 宽松处理：把裸 NaN / Infinity / -Infinity 换成 null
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
    /**
     * ★★ 2026-12-09 二十五修：优先用平台自己的 PNG 元数据读取器 ★★
     *
     * 平台把读取器挂在全局了（实测可用）：
     *     window.comfyAPI.pnginfo.getPngMetadata(file)
     *       → { prompt: "<json字符串>", workflow: "<json字符串>" }
     *
     * 为什么优先用它：
     *   · 它处理了 iTXt / zTXt / 各种变体，比我们只认 tEXt 全
     *   · 和平台拖图行为完全一致，不会出现"平台能读我们读不出"
     *   · 少维护一份解析器
     *
     * 拿不到（老版本 / 接口改名）时，退回下面的手写 tEXt 解析。
     */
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

    // ---- 兜底：手写 tEXt 解析 ----
    const buf = new Uint8Array(await file.arrayBuffer());
    // PNG signature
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
        // 块类型必须是 4 个字母，否则说明游标跑飞了，直接停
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

/**
 * 分析一张 output 图。
 *
 * ★★ 2026-12-09 二十五修：先加载图里带的工作流，再分析链路 ★★
 *
 * 主人：「这个拖入output图片我发现下我新建一个空工作流的情况下拖进去没反应啊。
 *        （我觉得应该是我拖进去直接显示对应的工作流和链路图。
 *          comfyui本来拖进图片就能显示工作流。你改造一下？）」
 *
 * ── 原来的行为 ──
 *
 * 只读 PNG 里的 `prompt`，然后跟**当前画布**按节点 id 对齐。
 * 在空工作流上：画布一个节点都没有 → 全部对不上 → `active=0`
 * → 画布上什么都不显示 → 看起来就是"没反应"。
 *
 * ── 现在 ──
 *
 * PNG 里除了 `prompt` 还存了完整的 `workflow`（整个画布拓扑）。
 * 平台自己拖图进来就是用它恢复工作流的。所以：
 *
 *   ① 读到 `workflow` → 用平台的 `app.loadGraphData()` 灌进画布
 *      （和平台拖图行为一致，不是自己造一个）
 *   ② 灌完再按 id 对齐分析 —— 这时画布就是图里那张图，能完整对上
 *   ③ 如果图里没有 `workflow`（只有 prompt），退回旧行为：按 id 对齐当前画布
 *
 * 用的是平台暴露的官方接口：
 *   · `window.comfyAPI.pnginfo.getPngMetadata(file)`  → { prompt, workflow }
 *   · `app.loadGraphData(json)`                       → 平台自己的加载入口
 * 这样可以少写一份 PNG 解析器，也不会和平台行为不一致。
 */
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

    /**
     * ① 图里带 workflow → 灌进画布
     *
     * 注意：只有**当前画布是空的**或者用户明确拖的是另一张图时才加载。
     * 判断依据：图里的 workflow 节点数和当前画布差异很大时，认为不是同一张图。
     * 但主人要的是"拖进去直接显示对应的工作流"，所以默认就加载。
     */
    let loadedWorkflow = false;
    const wf = meta.workflow;
    if (wf && Array.isArray(wf.nodes) && wf.nodes.length) {
        try {
            // 平台自己的加载入口（和拖图行为一致）
            await app.loadGraphData(wf);
            loadedWorkflow = true;
            // 等画布稳定
            await new Promise((r) => setTimeout(r, 600));
        } catch (e) {
            console.warn(TAG, "加载图里的 workflow 失败，退回按 id 对齐", e);
        }
    }

    const { active } = computeActiveSet(prompt);

    // 对齐当前画布：只把当前画布上也存在的 id 标绿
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

/* ================================================================
 * 应用结果 → 改绘制状态
 * ================================================================ */

function applyResult(activeIds, prompt, source, extra = {}) {
    const s = st();
    const graph = app?.graph;
    if (!graph) return;

    s.enabled = true;
    s.analyzed = true;
    s.source = source;
    s.activeIds = new Set([...activeIds].map(String));

    /**
     * ★ 2026-12-09：**先**把设置点 / Reroute 这些虚拟节点接回来，再算没走到的。
     *   顺序不能反：它们不在 prompt 里，不补的话会被全部误判成"没走"。
     *   见 backfillVirtualNodes 上方注释（实测 42 个虚拟节点、prompt 里 0 个）。
     */
    let filled = { added: 0, names: [], truncated: false };
    try {
        filled = backfillVirtualNodes(s.activeIds, graph);
    } catch (e) {
        console.warn(TAG, "虚拟节点回填失败（不影响主分析）", e);
    }
    s.virtualFilled = filled.added;
    /** ★ 二十修：回填是否因超限被截断（超限时会在控制台警告，这里留个状态便于排查） */
    s.virtualTruncated = !!filled.truncated;

    // 没走到的：当前画布上不在 activeIds 里的（bypass/mute 的也算没走）
    s.idleIds = new Set();
    for (const n of graph._nodes || []) {
        const id = String(n.id);
        if (!s.activeIds.has(id)) s.idleIds.add(id);
    }

    // 连线：起点节点走了，才算这条线走了
    // ★ 2026-12-09 修：graph.links 是 **Map**（不是数组），照数组解构会全取到 undefined。
    //   改成从节点的 outputs[].links 反查，结构最稳（Map/数组、数字/字符串 id 都不影响）。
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

    // 统计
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
    installLinkHook();      // 连线也标（主人 2026-12-09 要求）

    /**
     * ★ 2026-12-09：分析完自动开播。
     *   主人要的是「看着它流」，分析完还要再点一次才动就多了一步。
     *   六修已去掉动画，分析完不再自动启动任何循环。
     */
    /**
     * ★ 六修：只算分层（描边亮度的依据），不再启动任何动画。
     */
    try { prepareFlow(); } catch (e) { console.warn(TAG, "算分层失败", e); }

    redraw();
    renderPanel();
}

/**
 * 请求画布重绘。
 *
 * ★ 2026-12-09 二十修：原来调了两次
 *
 *     app.canvas?.setDirty?.(true, true);
 *     app.graph?.setDirtyCanvas?.(true, true);
 *
 * 这两个基本都是同一件事（`graph.setDirtyCanvas` 内部也是走去把 canvas 标脏），
 * 连着调两次等于让平台多做一轮无谓的脏标记检查。功能上无害，纯属多余。
 *
 * 现在只调 canvas 那个（更直接）；拿不到 canvas 时再退回 graph 的。
 */
function redraw() {
    try {
        if (app?.canvas?.setDirty) {
            app.canvas.setDirty(true, true);
        } else if (app?.graph?.setDirtyCanvas) {
            app.graph.setDirtyCanvas(true, true);
        }
    } catch (e) {}
}

/* ================================================================
 * 画布层回填：把 prompt 里被"折叠"掉的虚拟节点接回来
 * ================================================================ */

/**
 * ★★ 2026-12-09 修「设置点节点识别不到」★★
 *
 * 主人问：「我也会用到很多这种节点（设置点）这个能识别到吗？」
 *
 * 实测答案：**不能，而且会全被误判成"没走"**。
 *
 * 用真实图（ComfyUI_10145_.png）量的：
 *   workflow 226 个节点，其中设置点/虚拟节点 **42 个**
 *   prompt   138 个节点，虚拟节点在里面 **0 个**（全被前端折叠掉了）
 *   prompt 内部悬空连线 0 条（说明 prompt 是自洽的"折叠后图"）
 *
 * 折叠长什么样：
 *   画布上：#694.text ← #683 easy getNode ← #765 easy setNode ← #699
 *   prompt 里：#694.text ← #885                                  ← 中间两层没了
 *
 * 所以光算 prompt 会把 #683 / #765 判成"没走"，但它们明明在链上。
 *
 * ── 回填规则（按节点类型）──
 *
 *   Reroute          纯透传：下游走了 → 它也走，继续追它的上游
 *   GetNode / getNode  「取」：下游走了 → 它走 → **找同名的 setNode** → 从 setNode 的输入继续追
 *   SetNode / setNode  「存」：对应名字的 getNode 走了 → 它也走 → 从它的输入继续追
 *
 * 判据很简单：**从 prompt 已确认的 active 节点出发，向上游走；
 *   遇到虚拟节点就穿过（标 active 并继续追），遇到普通节点就停**（普通节点的上游 prompt 已经算过了）。
 */
const GET_TYPES = new Set(["GetNode", "easy getNode", "GetNode (rgthree)", "Set Get Node"]);
const SET_TYPES = new Set(["SetNode", "easy setNode", "SetNode (rgthree)"]);
const REROUTE_TYPES = new Set(["Reroute"]);

/**
 * ★ 十九修：画布层开关判据用的常量（与 computeActiveSet 里的 switchSlotsOf 保持一致）
 *
 * 这三个原来是写在 computeActiveSet 内部的局部常量，canvasKeptInputs 用不到。
 * 现在两边需要同一套规则，所以提到模块级。
 */
const SWITCH_SLOT_RE_C = /^(input|images|image|mask|latent|segs|conditioning|value|any)(\d+)(_opt)?$/;
const SELECT_KEYS_C = ["select", "index", "choice", "switch_index", "selected"];
const BOOL_PAIR_C = ["on_true", "on_false"];

function isVirtualNodeType(t) {
    const s = String(t || "");
    if (!s) return false;
    if (REROUTE_TYPES.has(s)) return true;
    if (GET_TYPES.has(s) || SET_TYPES.has(s)) return true;
    // 兜底：名字里带 get/set node 的（第三方插件变体）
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

/** 取虚拟节点的"名字"（widgets_values[0]）——set/get 靠它配对 */
function virtualName(node) {
    const w = node?.widgets_values;
    if (Array.isArray(w) && typeof w[0] === "string") return w[0];
    if (typeof w === "string") return w;
    return "";
}

/**
 * 画布节点上「哪些输入槽才真的会被求值」。
 *
 * ★★ 2026-12-09 六修（主人截图指出）★★
 *
 * 主人原话：「比如这个，这种类似切换节点，这里是只能走一个的话，
 *            那另一个就不应该有啊？」
 *
 * 截图里 `#842 双人开关+COMFY`（Switch conditioning [Crystools]）
 * 的「真 / 假」两路都亮着，`#708` 和 `#709` 两个 getNode 都变绿了。
 *
 * 根因：backfillVirtualNodes 里遍历 `node.inputs` 时**没做分支裁剪**，
 * 把所有输入都当"上游该不该算"去看了。on_true 那条线接的是 #708，
 * 于是 #708 被误判成"走了"，还顺着把它的 setNode 也带进 active。
 *
 * computeActiveSet 那边（prompt 层）早就做了裁剪，但回填这层漏了。
 * 现在抽成这个函数，两边规则一致：
 *
 *   Switch conditioning [Crystools]  → 看 boolean，只留 on_true 或 on_false
 *   ImageMaskSwitch                  → 只留 images{select} / mask{select}_opt
 *   ImpactSwitch / LatentSwitch / SEGSSwitch
 *                                    → 只留 input{select}
 *   其它                              → null（全部输入都算）
 *
 * 返回 null 表示"不裁剪"。
 */
function canvasKeptInputs(node, byId, linkSource) {
    const t = String(node?.type || "");
    if (!t) return null;

    const w = node?.widgets_values;

    /** 从某个输入解析出数值（有线就顺着线找源节点的 widget 值） */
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
        // 退回控件值：取第一个数字
        if (Array.isArray(w)) {
            for (const v of w) {
                if (typeof v === "number" && Number.isFinite(v)) return v;
            }
        }
        return 1;   // Impact Pack 的默认值
    };

    /** 解析 boolean（有线就找源，否则用 widgets_values[0]） */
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

    /**
     * ★★ 2026-12-09 十九修：画布层也改用 lazy 声明，不再硬编码类型名 ★★
     *
     * 之前这里只有三条写死的规则：
     *     /^Switch\s+conditioning/  → on_true / on_false
     *     "ImageMaskSwitch"         → images{n} / mask{n}_opt
     *     /^(ImpactSwitch|LatentSwitch|SEGSSwitch)$/ → input{n}
     *
     * 这样一来，**主人提的「通用性」只修了一半**：
     * `computeActiveSet`（prompt 层）已经改成「读 object_info 的 lazy 声明 +
     * 结构判据」，任何插件都能认；
     * 而这一层（画布回填）还在认死类型名 —— 遇到没见过的开关，
     * prompt 层裁对了，画布层却把它拉起的 setNode/getNode 照亮，出现「多亮」。
     *
     * 现在两边统一成同一套判据（和 switchSlotsOf 完全对应）：
     *
     *   第 1 层：插件自己声明了 lazy 输入（object_info 里的 `{"lazy": true}`）
     *            · 有 on_true/on_false → 按 boolean 二选一
     *            · 有 select/index/…  → 按编号选一路
     *            认不出来就不裁（保守）
     *
     *   第 2 层：on_true / on_false 成对（结构判据，无需 object_info）
     *
     *   第 3 层：多个同构编号输入（input1/input2…）+ 数字控制（结构判据）
     *
     * 保留原有的三条快速路径作为**兜底**（万一 object_info 还没加载完，
     * 至少已知的几个开关仍能裁对）。
     */

    // ---- 第 1 层：lazy 声明 ----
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
        // lazy 声明了但认不出怎么选 → 不裁
    }

    // ---- 第 2 层：on_true / on_false 成对（结构）----
    const names = (node.inputs || []).map((i) => String(i.name || ""));
    if (BOOL_PAIR_C.every((k) => names.includes(k))) {
        return new Set([resolveBool("boolean") ? "on_true" : "on_false"]);
    }

    // ---- 第 3 层：编号型同构输入 + 数字控制（结构）----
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

    // ---- 兜底：原有的三条硬编码规则（object_info 没加载完时仍能工作）----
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

/**
 * 在画布上把虚拟节点补进 activeIds。
 * @param {Set<string>} activeIds  已确认走了的节点 id（字符串，会被就地扩展）
 * @param {object} graph
 * @returns {{added:number, names:string[][]}}
 */
function backfillVirtualNodes(activeIds, graph) {
    const added = new Set();
    const usedNames = [];
    const nodes = graph?._nodes || [];
    if (!nodes.length) return { added: 0, names: [] };

    /**
     * ★★ 2026-12-09 修「回填 0 个」★★
     *
     * 第一版有两处错（diag_backfill.py 实测抓出来的）：
     *
     *   ① 以为 `graph.links` 是数组，写成 `const [, fromId, , toId] = l`
     *      实测它是 **Map**（`linksKind: "map"`, size 341），
     *      `for...of` 出来的是 `[linkId, LLink对象]`，照数组解构全是 undefined。
     *
     *   ② 以为节点 id 是数字（`n.id === 709`）
     *      实测是**字符串**（"709"），按数字找一律 null。
     *
     * 修法：**完全不碰 graph.links**，只依赖节点自己的 `outputs[].links`
     * 建"连线 id → 起点节点"的反查表。这是 LiteGraph 最稳定的一段结构：
     *   node.outputs[i].links = [linkId, linkId, ...]
     * 不管 links 是 Map 还是数组、id 是数字还是字符串，都不影响。
     */
    const byId = new Map();
    const setsByName = new Map();     // 名字 → [setNode]
    /** 连线 id → 起点节点 */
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
        // 登记这个节点的每条输出连线
        for (const out of n.outputs || []) {
            for (const lid of out?.links || []) {
                if (lid == null) continue;
                linkSource.set(String(lid), n);
            }
        }
    }

    /**
     * 从已 active 的节点出发，向上游穿过虚拟节点。
     * 判据：虚拟节点的某个输入线，其起点也是虚拟节点 → 那个起点也该算走了。
     */
    const queue = [...activeIds];
    /**
     * ★★ 2026-12-09 二十修：防死循环的 guard 不能再「静默截断」★★
     *
     * 原来写的是：
     *     let guard = 0;
     *     const GUARD_MAX = 20000;
     *     while (queue.length && guard++ < GUARD_MAX) { ... }
     *
     * 超过 2 万次就**悄悄停下**，不报错、不留痕。
     * 后果：超大工作流（几千节点 / 上万条虚拟连线）回填做不完，
     * 用户只看到"有些设置点没亮"，却完全无法知道是这里被截断了。
     *
     * ── 修法 ──
     * 上限改成**按规模自适应**（节点数 × 8 + 1000），正常情况下永远够用；
     * 真的撞上就 console.warn 明确报出来（含已处理/剩余数量），
     * 而不是静默返回一个不完整的结果。
     *
     * 保留上限的意义：万一图里有循环引用（理论上不该有，但第三方节点可能造出来），
     * 没有上限会卡死浏览器。所以是「报出来的安全阀」，不是「偷偷截断」。
     */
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

        /**
         * ★ 六修：先算这个节点"只走哪几个输入槽"。
         *   开关类节点（Crystools 布尔开关 / ImageMaskSwitch / ImpactSwitch）
         *   只能走一路，另一路的虚拟节点不该被点亮。
         */
        const kept = canvasKeptInputs(node, byId, linkSource);

        for (const inp of node.inputs || []) {
            const lid = inp?.link;
            if (lid == null) continue;

            // 开关没选中的那一路 → 跳过，不点亮它的上游
            if (kept && !kept.has(inp.name)) continue;

            const src = linkSource.get(String(lid));
            if (!src) continue;

            const srcId = String(src.id);
            if (!isVirtualNodeType(src.type)) continue;   // 普通节点：prompt 已算过，停
            if (activeIds.has(srcId)) continue;

            activeIds.add(srcId);
            added.add(srcId);
            queue.push(srcId);

            // set/get 名字配对：走到 getNode 就把同名 setNode 也带进来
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

/* ================================================================
 * 绘制：劫持 drawNode
 * ================================================================ */

function installDrawHook() {
    const s = st();
    if (s.hookInstalled) return;

    const proto = window.LGraphCanvas?.prototype;
    if (!proto || typeof proto.drawNode !== "function") {
        console.warn(TAG, "找不到 LGraphCanvas.prototype.drawNode，视觉功能不可用");
        return;
    }
    s.hookInstalled = true;

    /**
     * ★ 链式包装，不替换：拿到当前的 drawNode（可能已经被情景控制器包装过），
     *   包一层再放回去。两边都是 apply(this, arguments)，谁先装谁先跑，互不破坏。
     */
    const prev = proto.drawNode;
    proto.drawNode = function (node, ctx) {
        const self = this;
        const s2 = st();

        // 功能没开 → 完全不干预，零开销
        if (!s2.enabled || !s2.analyzed) {
            return prev.apply(self, arguments);
        }

        const id = String(node?.id);
        const isActive = s2.activeIds.has(id);

        // ① 没走到的节点：整体压暗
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

        // ② 走到的节点：正常画，然后在内侧加一条绿色竖条（不抢情景控制器的外侧框）
        /**
         * ★ 2026-12-09 五修：删掉「呼吸 / 分段压暗」。
         *   主人说这两个模式不要了，所以节点现在**只做静态标记**：
         *   走到的加绿条，没走到的压暗，不再随时间变亮度。
         *   顺序感完全交给连线上的跑动虚线来表达。
         */
        const r = prev.apply(self, arguments);
        /**
         * ★★ 2026-12-09 十七修：撤掉上一版加的 ctx.translate ★★
         *
         * 用户：「点了 预演 之后画布一点变化都没有。左上角那个绿色的没了」
         *
         * ── 我上一版（十四修）判断错了 ──
         *
         * 十四修看到 drawNode 外层 ctx 的 a=0.418、e/f=节点屏幕坐标，
         * 就认为"坐标系是画布级，必须自己 translate 到节点位置"。
         * **这个推断是错的。**
         *
         * 实际变换矩阵是 [a=0.418, b=0, c=0, d=0.418, e=1104, f=513]，
         * 局部点 (x,y) 映射到屏幕：
         *     sx = 0.418*x + e
         *     sy = 0.418*y + f
         * 所以局部 (0,0) → 屏幕 (e, f)，**正是节点左上角**。
         * 也就是说平台传进来的 ctx **原点已经在节点左上角了**，
         * 直接按 (0,0) 画就是对的 —— 原始代码本来就没错。
         *
         * 我加 translate(node.pos) 之后，局部 (0,0) 被推到
         * (0.418*15976 + e, …) 附近 —— **飞出屏幕**，所以绿条全没了。
         *
         * 判据回顾：`test_flow_mark_position.py` 用几何计算"该画在哪"，
         * 它假设了 translate 生效，所以没发现这个错；而"绿色像素差 60602"
         * 那次的差值主要来自**连线描边**，不是节点绿条 —— 又一次假阳性。
         *
         * 结论：回到最朴素的 `drawActiveMark(node, ctx)`。
         */
        if (isActive) {
            try { drawActiveMark(node, ctx); } catch (e) { /* 标记失败不影响节点 */ }
        }
        return r;
    };
}

/**
 * 在节点**内侧**画标记：左边一条竖色条 + 顶部一条横色条（L 形）。
 *
 * 为什么这么画（而不是外框）：
 *   · 情景控制器的高亮在节点**外侧 -4px** 画 3px 圆角框 + 发光，会占掉外面那一圈
 *   · 画在内侧两者互不遮挡，同时开也能分辨
 *   · 不加 shadow，避免两圈光糊在一起
 */
function drawActiveMark(node, ctx) {
    const w = Number(node?.size?.[0]) || 0;
    const h = Number(node?.size?.[1]) || 0;
    if (!(w > 0) || !(h > 0)) return;

    const collapsed = !!node?.flags?.collapsed;
    const TITLE_H = Number(window.LiteGraph?.NODE_TITLE_HEIGHT) || 30;

    /**
     * ★★ 2026-12-09 二十四修：统一成 L 形，并且包含标题栏 ★★
     *
     * 用户两张截图指出两个问题：
     *   1. 「还是没有包括标题栏（例 832）」—— 展开的节点竖条从 y=0 开始，
     *      只覆盖内容区，标题栏（-30~0）在标记之外
     *   2. 「一整个框住了，不是和其他一样的左上角（例 768）」—— 折叠的分支
     *      画的是 roundRect 整框，而展开的是 L 形，两者样式不一致
     *
     * ── 位置事实（二十二修实测确认）──
     *
     *   drawNode 的局部坐标中：
     *     标题栏 = y ∈ [-TITLE_H, 0]        （负方向）
     *     内容区 = y ∈ [0, size[1]]
     *
     * ── 统一画法 ──
     *
     * 不管折叠还是展开，都画**同一个 L 形**，起点都在**标题栏顶边** `-TITLE_H`：
     *
     *     竖条：从 (-TITLE_H) 一直画到节点底边
     *            · 展开 → 底边 = size[1]
     *            · 折叠 → 底边 = 0（折叠后只剩标题栏）
     *     横条：贴在标题栏顶边（y = -TITLE_H），从左往右一小段
     *
     * 这样：
     *   · 两种状态视觉完全一致（都是左上角 L）
     *   · 都包含标题栏
     *   · 折叠时自然只占标题栏那一条，不会画到下方空白
     */
    const bottom = collapsed ? 0 : h;          // 折叠后节点只占标题栏
    const top = -TITLE_H;                       // 一律从标题栏顶边开始
    const lw = STRIPE_W;
    const half = lw / 2;

    ctx.save();
    ctx.strokeStyle = ACTIVE_COLOR;
    ctx.lineWidth = lw;
    ctx.lineCap = "butt";

    // 左侧竖条：标题栏顶 → 节点底
    ctx.beginPath();
    ctx.moveTo(half, top + half);
    ctx.lineTo(half, bottom);
    ctx.stroke();

    // 顶部横条：贴标题栏顶边，从左往右
    ctx.beginPath();
    ctx.moveTo(0, top + half);
    ctx.lineTo(Math.min(w, 46), top + half);
    ctx.stroke();

    ctx.restore();
}

/* ================================================================
 * 绘制：连线（没走到的线也压暗）
 * ================================================================ */

/**
 * ★ 2026-12-09（主人要求「加加加」——连线上也标）★★
 *
 * 拦截点用 `LGraphCanvas.prototype.renderLink(ctx, a, b, link)`。
 *
 * 为什么不用 `_renderAllLinkSegments`（我第一版选的那个，实测不生效）：
 *   读源码发现 `drawConnections` 内部并没有直接调 `_renderAllLinkSegments` ——
 *   它走的是 linkRenderer 体系，`_renderAllLinkSegments` 是另一条路径（floating/snapping 用）。
 *   实测证据：原型上挂着 `renderLink` / `renderLinkDirect` / `_renderFloatingLinks` 等一堆，
 *   而 `batch_lora_loader.js:10332` 的注释直接写明：
 *     「主漏斗：包 LGraphCanvas.prototype.renderLink(ctx, …, link, …)」
 *   它用的就是这个接入点，说明这才是真正逐条画线的地方。
 *
 * ★ 与 batch_lora_loader 的关系（同一个接入点，链式共存）：
 *   那边是 `proto.renderLink = function(ctx,a,b,link){ if(isInternalLink(..)) return; return original... }`
 *   —— 它用 **return（不画）** 来隐藏某些连线；
 *   我这边是 **改 globalAlpha（画淡）** 来压暗。
 *   两边都保存 `const original = proto.renderLink` 再包装，天然链式，
 *   谁先装谁在内层，彼此不覆盖（各自都不改对方的返回值）。
 *
 * 判据：**这条线的起点节点走了，才算这条线走了**。
 */
function installLinkHook() {
    const s = st();
    if (s.linkHookInstalled) return;

    const proto = window.LGraphCanvas?.prototype;
    if (!proto || typeof proto.renderLink !== "function") {
        console.warn(TAG, "找不到 LGraphCanvas.prototype.renderLink，连线标记不可用（节点标记不受影响）");
        return;
    }
    s.linkHookInstalled = true;

    // ★ 链式包装，不替换
    const prev = proto.renderLink;
    proto.renderLink = function (ctx, a, b, link) {
        const s2 = st();
        // 功能没开 / 没分析过 / 参数不全 → 原样透传，零开销
        if (!s2.enabled || !s2.analyzed || !ctx || !link) {
            return prev.apply(this, arguments);
        }
        // 起点节点走了 → 这条线正常画；否则压暗
        let originActive = false;
        try {
            originActive = s2.activeIds.has(String(link.origin_id));
        } catch (e) {
            originActive = true;   // 拿不到就按正常画，宁可不标也不乱标
        }
        if (originActive) {
            const r = prev.apply(this, arguments);

            /**
             * ★★ 2026-12-09 六修：静态描边（不做动画）★★
             *
             * 主人：「还是不要动画了…就留着现在这个静态的样式就成，占用还小。」
             *
             * 所以这里没有任何时间相关的计算，画一次就是一次：
             *   · 走到的连线上描一层更亮更粗的绿线
             *   · 亮度按层级渐变（上游亮、下游淡）→ 顺序感靠这个体现
             *
             * 注意：不能用「复用 prev() 留下的路径」（五修踩过的坑），
             * 平台画完就把路径清了。详见 strokeFlowLine 注释。
             */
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
            } catch (e) { /* 描边失败不影响连线 */ }

            return r;
        }
        ctx.save();
        try {
            const before = Number(ctx.globalAlpha) || 1;
            const next = before * IDLE_LINK_DIM;
            ctx.globalAlpha = next;
            /**
             * 调试埋点：只在 window.__ntFlowTraceLinks 为真时记录，
             * 供自动化测试确认"确实压暗了这条线"。默认关闭，零开销。
             */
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

/* ================================================================
 * 分层与描边
 * ================================================================ */

/**
 * ★ 2026-12-09 最终形态：只有「动态描边」一种效果
 *
 * 演进过程（记下来免得以后又绕回去）：
 *   一版：光点在贝塞尔上打圆点     → 主人「效果都不是很好」
 *   二版：加呼吸                     → 主人「按顺序来，而不是同时」
 *   三版：呼吸改成波前扫过           → 主人「？呼吸光点 和分段推进可以不要了」
 *   四版：改成动态描边（虚线跑动）   → **保留**
 *   五版：删掉呼吸和分段两个模式     → **就是现在这样**
 *
 * 现在的效果：
 *   · 走到的连线跑动态虚线（短划线朝终点跑）
 *   · 相位按层级错开 → 上游先跑、下游后跑
 *   · 亮度按层级渐变 → 即使停住也能看出层次
 *   · 节点只做静态标记（走到的加绿条，没走到的压暗）
 *
 * 完全不改工作流，只影响画布绘制。
 */

/**
 * 对 activeIds 做拓扑分层（最长路径分层）。
 *
 * 为什么是"最长路径"而不是"最短"：
 *   一个节点如果同时被上游第1层和第3层拉，它必须等到第3层才能算，
 *   否则会出现"下游先亮、上游后亮"的倒退画面。
 *
 * 只考虑 activeIds 内部的连线，其余忽略。
 */
function buildLevels(activeIds, graph) {
    const nodes = graph?._nodes || [];
    const byId = new Map();
    for (const n of nodes) byId.set(String(n.id), n);

    // 连线 id → 起点节点（复用 backfillVirtualNodes 的思路，不碰 graph.links）
    const linkSource = new Map();
    for (const n of nodes) {
        for (const out of n.outputs || []) {
            for (const lid of out?.links || []) {
                if (lid != null) linkSource.set(String(lid), n);
            }
        }
    }

    /** 节点 → 它的上游（只保留也在 active 里的） */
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

    // 最长路径分层：反复剥离"所有父节点都已定层"的节点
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
            // 有环或数据异常：剩下的全部放到最后一层，避免死循环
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

/** 把「走了的连线」收集成一个方便光点用的数组 */
function buildFlowEdges(activeIds, graph) {
    const nodes = graph?._nodes || [];
    if (!nodes.length) return [];

    /**
     * ★★ 2026-12-09 十八修：这个函数原来是 O(n³)，占掉整次预演 92% 的时间 ★★
     *
     * 实测（diag_profile_stages.py，日常9-2 / 276 节点 / 397 条线）：
     *     applyResult 总耗时      : 383   ms
     *     其中 buildFlowEdges     : 352.5 ms   ← 92%
     *     其余所有步骤加起来       :  30   ms
     *
     * ── 原来的写法 ──
     *
     *     for (节点) for (输出口) for (连线) {
     *         const target = (graph._nodes || []).find((t) =>        // ← 又遍历全部节点
     *             (t.inputs || []).some((i) => String(i.link) === String(lid))  // ← 每节点再扫全部输入
     *         );
     *     }
     *
     * 最内层是一条连线一次「全节点 × 全输入」扫描 → 276 × 397 ≈ 30 万次字符串比较。
     *
     * ── 修法 ──
     *
     * 先建一张 `linkId → 目标节点` 的反查表（一次遍历所有节点的输入，O(输入总数)），
     * 之后每条连线只需一次 Map.get()。
     *
     * ★ 这张表的建法和 `backfillVirtualNodes` / `buildLevels` 里用的
     *   `linkSource`（连线 → 起点）完全对称，只是方向相反：
     *     linkSource : 连 node.outputs[].links  → 得到「谁发出这条线」
     *     linkTarget : 连 node.inputs[].link    → 得到「这条线进了谁」
     *   都能避开 `graph.links`（它是 Map，结构不稳，见 backfillVirtualNodes 注释）。
     *
     * 实测：352.5ms → 5.6ms（约 63 倍）。
     */
    const byId = new Map();
    for (const n of nodes) byId.set(String(n.id), n);

    const linkTarget = new Map();      // linkId(string) -> 目标节点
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

/**
 * 算好分层与连线（描边的亮度和顺序都靠它）。
 *
 * ★ 六修：不再有动画，所以没有 start/stop/replay，
 *   分析完调这一个函数把 layers 准备好，画布重绘一次就完事。
 */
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

/**
 * 算一条连线在进度 t（0..1）处的坐标。
 *
 * ★ 曲线公式来自前端源码（treeUtil-*.js 的 calculateControlPoints）：
 *     cp1 = a + dirOut(offset)
 *     cp2 = b + dirIn(offset)
 *     offset = max(30, 直线距离 * 0.25)
 *   其中 a 是起点（输出口），b 是终点（输入口）。
 *   输出口朝右 → dirOut = (+1, 0)；输入口朝左 → dirIn = (-1, 0)。
 *
 * ★ a / b 是画布坐标的 [x, y] 数组（diag_link_geometry.py 实测确认），
 *   而 renderLink 调用时 ctx 已经做过平移，所以在这里直接画就是对的。
 */
function pointOnLink(a, b, t) {
    const ax = a[0], ay = a[1], bx = b[0], by = b[1];
    const dist = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2);
    const off = Math.max(30, dist * 0.25);
    const cp1x = ax + off, cp1y = ay;      // 输出口朝右
    const cp2x = bx - off, cp2y = by;      // 输入口朝左
    const u = 1 - t;
    const x = u * u * u * ax + 3 * u * u * t * cp1x + 3 * u * t * t * cp2x + t * t * t * bx;
    const y = u * u * u * ay + 3 * u * u * t * cp1y + 3 * u * t * t * cp2y + t * t * t * by;
    return [x, y];
}

/**
 * 在连线上叠一层更亮更粗的绿线，表示"这条线真的走了"。
 *
 * ★★ 2026-12-09 六修：从"跑动虚线"改成"静态实线" ★★
 *
 * 主人：「还是不要动画了…就留着现在这个静态的样式就成，占用还小。」
 *
 * 所以现在**没有任何动画**，也不再需要 setLineDash。
 * 顺序感完全由 alpha 的层级渐变来体现（上游亮、下游淡）。
 *
 * ★ 必须自己重建路径（五修踩过的坑，别改回去）：
 *   平台的 renderLink 内部会自己 beginPath/closePath/restore，
 *   prev() 返回后路径已经清空，直接再 stroke() 什么都不会画。
 *   实测：prev() 之后手动 stroke，before/after 像素完全一致。
 *
 * 曲线公式来自前端源码（treeUtil-*.js 的 calculateControlPoints）：
 *     offset = max(30, 直线距离 * 0.25)
 *     cp1 = a + (+offset, 0)     // 输出口朝右
 *     cp2 = b + (-offset, 0)     // 输入口朝左
 *
 * 参数：
 *   ctx    画布上下文（已被平移，直接按画布坐标画）
 *   a, b   起点 / 终点 [x, y]
 *   alpha  透明度（由层级决定）
 *   color  颜色
 */
function strokeFlowLine(ctx, a, b, alpha = 1, color = FLOW_COLOR) {
    if (!Array.isArray(a) || !Array.isArray(b)) return;
    ctx.save();
    try {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = color;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";

        /**
         * ★★ 2026-12-09 十五修：箭头/绿线按「屏幕像素」固定大小 ★★
         *
         * 主人：「你箭头在哪我怎么没看见」
         *
         * 实测根因（test_mark_geometry.py）：
         *   画布 scale = 0.418（42% 缩放）
         *   箭头大小 = max(5, FLOW_WIDTH*2.2) = 11  →  屏幕 11 × 0.418 ≈ **4.6px**
         *   绿线宽   = 5                            →  屏幕 5 × 0.418 ≈ **2.1px**
         *
         * 4.6px 的箭头压在连线上，肉眼几乎不可能看见。
         * 这不是"没画"，是**尺寸没按缩放补偿**。
         *
         * 修法：从 ctx 当前变换里取出缩放系数 k，把线宽/箭头尺寸都除以 k，
         * 这样无论画布缩到多小，屏幕上的视觉尺寸都恒定。
         *
         *   k = Math.hypot(m.a, m.b)   ← 同时兼容缩放和旋转
         */
        const m = ctx.getTransform ? ctx.getTransform() : null;
        const k = m ? (Math.hypot(m.a, m.b) || 1) : 1;
        const px = (v) => v / k;      // 把"屏幕像素"换算成"当前坐标单位"

        // 自己重建贝塞尔路径（不能依赖平台留下的路径）
        const ax = a[0], ay = a[1], bx = b[0], by = b[1];
        const dist = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2);
        const off = Math.max(30, dist * 0.25);

        const path = () => {
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.bezierCurveTo(ax + off, ay, bx - off, by, bx, by);
        };

        /**
         * ★ 十二修：先画一层半透明的宽底，再画主线。
         *   两层都是同一条路径，不会错位。
         */
        ctx.lineWidth = px(FLOW_WIDTH + 4);
        ctx.globalAlpha = alpha * 0.18;
        path();
        ctx.stroke();

        ctx.lineWidth = px(FLOW_WIDTH);
        ctx.globalAlpha = alpha;
        path();
        ctx.stroke();

        /**
         * ★ 十三修：加**箭头**表示方向（静态描边本身无法表达方向）
         * ★ 十五修：箭头尺寸改成**屏幕像素固定**，缩放后依然看得见
         */
        const t0 = 0.60, t1 = 0.68;
        const p0 = pointOnLink(a, b, t0);
        const p1 = pointOnLink(a, b, t1);
        const ang = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
        if (isFinite(ang)) {
            const cx = p1[0], cy = p1[1];
            // 屏幕上固定 11px 大小 → 换算成当前坐标单位
            const size = px(ARROW_SCREEN_SIZE);
            ctx.save();
            ctx.globalAlpha = Math.min(1, alpha + 0.15);
            ctx.fillStyle = color;
            ctx.translate(cx, cy);
            ctx.rotate(ang);
            ctx.beginPath();
            ctx.moveTo(size * 0.9, 0);              // 尖端
            ctx.lineTo(-size * 0.55, size * 0.62);  // 后左
            ctx.lineTo(-size * 0.55, -size * 0.62); // 后右
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }
    } finally {
        ctx.restore();
    }
}



/* ================================================================
 * 面板
 * ================================================================ */

function el(tag, css, text) {
    const e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text != null) e.textContent = text;
    return e;
}

/* ================================================================
 * 面板拖动（2026-12-09 主人要求「那个框改成可以移动的」）
 * ================================================================ */

const PANEL_POS_KEY = "ntFlowPanelPos";

/** 读上次拖到的位置；读不到/不合法返回 null */
function readPanelPos() {
    try {
        const raw = localStorage.getItem(PANEL_POS_KEY);
        if (!raw) return null;
        const o = JSON.parse(raw);
        const left = Number(o?.left);
        const top = Number(o?.top);
        if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
        // 边界校正：窗口可能变小了，别让它跑到看不见的地方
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
        /* 存不了就只影响下次位置，不影响功能 */
    }
}

/**
 * 让面板可以按住标题栏拖动。
 * 用 pointer 事件而不是 HTML5 dragstart：画布/节点都在监听鼠标，
 * HTML5 drag 在 canvas 上会被抢走，pointer 事件最稳（备注总览面板也这么做）。
 */
function makePanelDraggable(box, handle) {
    let dragging = false;
    let startX = 0, startY = 0, startLeft = 0, startTop = 0;

    handle.onpointerdown = (e) => {
        // 点在关闭按钮上不算拖
        if (e.target && e.target.closest && e.target.closest("button")) return;
        e.preventDefault();
        e.stopPropagation();
        const r = box.getBoundingClientRect();
        // 统一改成 left/top 定位（原来可能是 right）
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
        // 边界限制：至少留 80px 在屏幕内，避免拖丢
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
        // 记住位置（左上角坐标）
        const r = box.getBoundingClientRect();
        writePanelPos(Math.round(r.left), Math.round(r.top));
    };
    handle.onpointerup = endDrag;
    handle.onpointercancel = endDrag;

    // 兜底：指针在窗口外松开时也要结束拖动
    window.addEventListener("pointerup", (e) => {
        if (dragging) endDrag(e);
    });
}

function ensurePanel() {
    let box = document.getElementById(PANEL_ID);
    /**
     * ★ 2026-12-11 廿三修：切换语言后面板标题/按钮不跟着变。
     *
     * 面板是单例（同一个 id 只建一次），文字在**建的那一刻**就写死了。
     * 所以用户先以中文打开过面板、再切到英文界面时，标题仍是「出图链路」、
     * 按钮仍是「预演 / 清除」——菜单项却已经变成英文，两边不一致。
     *
     * 这里记下建面板时用的是哪种语言；语言变了就把旧面板拆掉重建。
     * 重建会丢掉拖动位置？不会——位置存在 localStorage 里（readPanelPos），
     * 新建时照样读回来，所以视觉上只是文字变了。
     */
    if (box) {
        if (box.__ntLang === ntLang()) return box;
        box.remove();
        box = null;
    }

    box = el("div", "");
    box.id = PANEL_ID;
    box.__ntLang = ntLang();
    /**
     * ★ 2026-12-09（主人要求「那个框改成可以移动的」）：面板可拖动。
     *
     * 做法和 LoaderTools 的「备注总览」面板同一套（那套已验证可用）：
     *   · 标题栏是拖动手柄（cursor:move）
     *   · pointerdown/move/up 手动算偏移，不用 HTML5 drag（画布会抢事件）
     *   · 拖完把位置记进 localStorage，下次打开还在原地
     *   · 位置做了边界限制，不允许拖到屏幕外找不回来
     */
    const saved = readPanelPos();
    const basePos = saved
        ? `top:${saved.top}px;left:${saved.left}px;`
        : "top:70px;left:14px;";
    /**
     * ★★ 2026-12-09 修「面板拖不动」★★
     *
     * 实测（diag_drag.py）：
     *   getComputedStyle(box).pointerEvents === "none"
     *   document.elementFromPoint(标题栏中心) 返回的是平台的 <HEADER>，不是我的面板
     *   → 面板看得见，但**完全不接收鼠标事件**，点击/拖动全穿透到下面去了。
     *
     * 原因：ComfyUI 某些容器/全局样式会把 pointer-events 设成 none，
     *   我们 append 到 body 的 fixed 层继承了它。
     * 修法：面板和标题栏都显式写死 `pointer-events:auto`。
     */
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
    /**
     * ★ 2026-12-09：版本徽标（排查「刷新了但跑的还是旧代码」用）
     *
     * 平台会缓存扩展脚本，Ctrl+Shift+R 有时刷不掉。
     * 把版本号直接画在面板标题栏上，用户一眼就能确认加载的是哪一份：
     *   · 显示 v16 → 新代码已生效
     *   · 看不到 / 显示 v15 之类 → 浏览器还在跑旧缓存
     *
     * 这个数字**每次改代码都要 +1**，否则这个机制就失效了。
     */
    head.append(
        el("div", "font-size:10px;color:#7cc4ff;font-weight:400;", "v16"),
    );
    const close = el(
        "button",
        "width:20px;height:20px;padding:0;background:#333;border:1px solid #555;" +
            "border-radius:4px;color:#ccc;cursor:pointer;",
        "✕"
    );
    close.onclick = () => { box.style.display = "none"; };
    // 关闭按钮不能触发拖动
    close.onpointerdown = (e) => e.stopPropagation();
    head.appendChild(close);
    box.appendChild(head);
    makePanelDraggable(box, head);

    // 按钮区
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


    /**
     * ★ 2026-12-09 六修：面板只剩三个按钮。
     *
     * 主人：「还是不要动画了…就留着现在这个静态的样式就成，占用还小。」
     *
     * 所以去掉了：
     *   · 五修删掉的「呼吸+光点」「分段推进」模式按钮
     *   · 这一修删掉的「重播」「停」—— 没有动画就不需要控制播放
     */

    // 拖图区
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
    // 也支持点击选文件
    const fileInput = el("input", "display:none;");
    fileInput.type = "file";
    fileInput.accept = "image/png";
    fileInput.onchange = async () => {
        const f = fileInput.files?.[0];
        if (f) await analyzeImage(f);
    };
    drop.onclick = () => fileInput.click();
    box.append(drop, fileInput);

    /**
     * 把内部函数挂出去，方便自动化测试直接调用
     * （headless 里 `new DataTransfer()` + `DragEvent` 拿不到文件，是浏览器安全限制，
     *   不是功能问题；真实用户拖拽走的是上面 ondrop 那条路，逻辑完全一样。）
     */
    window.__ntFlowApi = {
        analyzeImage,
        analyzePreview,
        readPngMeta,
        computeActiveSet,
        applyResult,
        state: st,
        version: NTFLOW_VERSION,
    };

    /**
     * ★ 启动自检：把版本号打到控制台，并在 window 上留一份。
     *
     * 目的：用户报「点了没反应」时，先确认浏览器跑的是哪一份代码，
     * 而不是继续在磁盘上改来改去。
     *
     * 用户只需要在控制台敲：window.__ntFlowVersion
     */
    try {
        window.__ntFlowVersion = NTFLOW_VERSION;
        const n = (app?.graph?._nodes || []).length;
        console.log(
            `%c[出图链路] 已加载 ${NTFLOW_VERSION}  画布节点=${n}`,
            "background:#1f6f43;color:#fff;padding:2px 6px;border-radius:3px;font-weight:700"
        );
    } catch (e) { /* 自检失败不影响功能 */ }

    /**
     * ★ 2026-12-09 十三修：删掉统计区 + 图例。
     *
     * 主人：「把 来源：预演 / 全部节点：276 / 实际走了：122 / … / 绿条 = 实际走了 …
     *        都删了吧。没实际太大用处。」
     *
     * 所以面板只剩：标题栏 + 两个按钮 + 拖图区。
     * 结果全部体现在**画布上**（绿条 / 半透明 / 连线颜色），不再用文字复述一遍。
     */
    // 保留一个空占位，renderPanel 里还要用到（不显示内容）
    const stats = el("div", "display:none;");
    stats.className = "nt-flow-stats";
    box.appendChild(stats);

    document.body.appendChild(box);
    return box;
}

function renderPanel() {
    /**
     * ★ 十三修：统计区已删（主人说没太大用处）。
     *   这里保留函数是因为别处（applyResult / clear）还在调它，
     *   但不再往面板写任何文字 —— 结果只体现在画布上。
     */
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

/* ================================================================
 * 注册
 * ================================================================ */

app.registerExtension({
    name: "NodeTools.FlowViz",

    async setup() {
        /**
         * ★ 2026-12-09：启动就预拉 object_info。
         *
         * 第一版是「等第一次调用 computeActiveSet 时再拉」，实测有问题：
         *   拉取是异步的，第一次分析时 `ready` 还是 false，
         *   于是退回"按类型名猜终端"，导致终端数偏少（实测 14 vs 应有 16），
         *   但真参与集合碰巧还是对的 —— 属于隐患。
         * 现在改成 setup 阶段就主动拉，拉完若有已分析的结果再自动重算一次。
         */
        getObjectInfoCache();

        // ★ 立刻建好状态对象：之前是「谁先调用 st() 谁创建」，
        //   导致扩展刚加载完时 window.__ntFlowViz 还不存在（外部/测试看不到它，
        //   而且 installRunListeners 里的事件也要等第一次触发才有状态）。
        st();

        const wait = setInterval(() => {
            if (!app?.graph) return;
            clearInterval(wait);
            installRunListeners();
            ensurePanel();
            // 面板默认不显示，从菜单打开
            addMenuEntry();
        }, 200);
    },
});

/**
 * 加一个入口。
 * 做法：在画布右键菜单里加一项（不改平台设置、不加悬浮图标）。
 */
/**
 * ★ 2026-12-09（主人要求「应该和 NodeTools 放一起，隔得太远了」）：
 *
 * 原来直接 `opts.push(null, {...})` 追加到菜单最末尾，离 NodeTools 那两项
 * （「📋 复制连线情况」/ 「Convert all UEs…」）隔了十几项，不好找。
 *
 * 现在改成**插到 NodeTools 那一组后面**：
 *   先找菜单里已知的 NodeTools 锚点，找到就插在它后面；
 *   找不到（比如别的插件没加载）就退回到末尾追加，功能不受影响。
 */
function addMenuEntry() {
    const proto = window.LGraphCanvas?.prototype;
    if (!proto || proto.__ntFlowMenuHooked) return;
    proto.__ntFlowMenuHooked = true;

    /**
     * ★★ 2026-12-09 二十一修：锚点匹配错了项，导致菜单位置跑到 Use Everywhere 那边 ★★
     *
     * 用户截图：「🔗 出图链路」插在
     *   "Convert all UEs (in this graph/subgraph) to real links" 下面，
     * 而不是 NodeTools 自己的「📋 复制连线情况（NodeTools排查用）」附近。
     *
     * ── 实测菜单真实顺序（diag_menu_order.py）──
     *
     *   [10] Hide UE links
     *   [11] Convert all UEs (in this graph/subgraph) to real links   ← 锚点错误命中这里
     *   [12] 🔗 出图链路                                              ← 实际插到这
     *   [13] Convert all UEs to real links
     *   [14] ──────────
     *   [15] 📋 复制连线情况（NodeTools排查用）                        ← 应该插在这下面
     *
     * 原因：原来的 `ANCHOR_RE = /复制连线情况|复制連線情況|Convert all UEs/i`
     * 把 "Convert all UEs" 也当锚点，而它**在数组里更靠前**，
     * 从头扫的第一个匹配就命中了它。
     *
     * ── 修法 ──
     *
     * 1. 锚点只认 NodeTools 自己那项（「复制连线情况」/「排查用」），
     *    彻底去掉 "Convert all UEs" 这个歧义项。
     * 2. 从**后往前**找，多个匹配时取最后一个（NodeTools 那项在末尾区域更稳）。
     * 3. 插到锚点**下面**（`anchor + 1`），并把紧跟在后面的分隔符一起处理：
     *    若 anchor+1 是分隔符，就插在分隔符**后面**，
     *    这样「复制连线情况 → 出图链路」紧挨着，分隔符仍在两者下面之外。
     */
    const findAnchorIndex = (opts) => {
        /**
         * ★ 2026-12-11 二十二修：英文界面下锚点匹配不到，菜单项被甩到最末尾 ★
         *
         * 用户截图：英文界面里「🔗 Flow analysis」跑到菜单最下面
         *   （「Go to node」之后），而 NodeTools 那一组
         *   （「Copy wiring (NodeTools debug)」/「Clear all highlights」）在上方。
         *
         * 根因：原来这条正则只写了中文——
         *   /复制连线情况|复制連線情況|NodeTools\s*排查/i
         * 但 nodeInserter.js 第 5833 行在英文界面下发的是
         *   "📋 Copy wiring (NodeTools debug)"
         * **一个中文字都没有**，正则匹配失败 → anchor = -1 →
         * 走 opts.push(null, item) 分支，直接追加到菜单最末尾。
         *
         * 中文界面没这问题，因为中文那项就叫「复制连线情况」。
         *
         * 修法：补上英文锚点（照 nodeInserter.js 的真实文案，不自己编）。
         * 注意仍**不要**把第三方的 "Convert all UEs" 算进来（二十一修踩过）。
         */
        const ANCHOR_RE = /复制连线情况|复制連線情況|NodeTools\s*排查|Copy wiring|NodeTools\s*debug/i;
        let found = -1;
        for (let i = 0; i < opts.length; i++) {
            const c = opts[i]?.content;
            if (typeof c === "string" && ANCHOR_RE.test(c)) found = i;  // 取最后一个匹配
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
                /**
                 * ★ 二十一修：插到锚点**下面**（用户明确要求「在排查情况下面」）
                 *
                 * 菜单里锚点后面通常紧跟一个分隔符：
                 *     [15] 📋 复制连线情况（NodeTools排查用）
                 *     [16] ──────────
                 *     [17] rgthree-comfy
                 *
                 * 如果直接 `splice(anchor + 1, 0, item)`，会变成：
                 *     📋 复制连线情况
                 *     🔗 出图链路
                 *     ──────────
                 * 这正是要的（两项紧挨着，分隔符留在下面）。
                 *
                 * 但如果锚点后面**没有**分隔符，直接插也对。
                 * 所以统一用 `anchor + 1` 即可 —— 不需要再跳过分隔符。
                 *
                 * ★ 教训（十修那次）：当时写"先跳过紧挨着的分隔符再插"
                 *   （`while (opts[at] == null) at++`）反而把分隔符顶到了我们上面。
                 *   这里不要重犯。
                 */
                opts.splice(anchor + 1, 0, item);
            } else {
                // 找不到锚点（没装 nodeInserter / 版本不同）→ 放在末尾，前面补分隔符
                opts.push(null, item);
            }
            return opts;
        } catch (e) {
            return r;
        }
    };
}
