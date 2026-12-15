import { app } from "../../scripts/app.js";

const EXT_NAME = "NodeTools.GroupPick";
const VERSION = "1.0.0";
const SETTING_ID = "NodeTools.GroupPick.InnerFirst";

function LG() {
  return (
    window.LiteGraph ||
    window.comfyAPI?.litegraph?.LiteGraph ||
    window.comfyAPI?.LiteGraph ||
    null
  );
}

function groupBounds(g) {
  const b = g?.boundingRect || g?._bounding || g?.bounding;
  if (b && b.length >= 4) return b;
  return null;
}

function areaOf(g) {
  const b = groupBounds(g);
  if (!b) return Number.MAX_SAFE_INTEGER;
  return Math.abs(Number(b[2] || 0) * Number(b[3] || 0));
}

function containsRect(outer, inner) {
  if (!outer || !inner || outer.length < 4 || inner.length < 4) return false;
  const tol = 1;
  return (
    inner[0] >= outer[0] - tol &&
    inner[1] >= outer[1] - tol &&
    inner[0] + inner[2] <= outer[0] + outer[2] + tol &&
    inner[1] + inner[3] <= outer[1] + outer[3] + tol
  );
}

function pickInnermost(groups, x, y, test) {
  const hits = [];
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (!g) continue;
    let hit = false;
    try {
      hit = test(g, x, y);
    } catch (err) {
      hit = false;
    }
    if (hit) hits.push({ g, i, b: groupBounds(g), area: areaOf(g) });
  }
  if (hits.length < 2) return hits[0]?.g || null;
  const nested = hits.filter((a) =>
    hits.some((b) => b !== a && containsRect(b.b, a.b))
  );
  if (!nested.length) return null;
  let best = nested[0];
  for (const cur of nested) {
    if (cur.area < best.area || (cur.area === best.area && cur.i > best.i)) best = cur;
  }
  return best.g;
}

function settingEnabled() {
  try {
    const v = app?.ui?.settings?.getSettingValue?.(SETTING_ID);
    return v !== false;
  } catch (err) {
    return true;
  }
}

function addSetting() {
  try {
    const s = app?.ui?.settings;
    if (!s?.addSetting) return false;
    s.addSetting({
      id: SETTING_ID,
      category: ["NodeTools", "画布", "嵌套框点击"],
      name: "嵌套分组：优先选中内层分组",
      type: "boolean",
      defaultValue: true,
      tooltip:
        "指针同时位于多层嵌套分组范围内时，优先选中范围最小的内层分组；关闭后恢复 ComfyUI 默认命中规则。",
    });
    return true;
  } catch (err) {
    return false;
  }
}

function install() {
  const proto = LG()?.LGraph?.prototype;
  if (!proto || proto.__ntGroupPickInstalled) return !!proto;
  if (typeof proto.getGroupOnPos !== "function") return false;

  const origGroup = proto.getGroupOnPos;
  const origTitle = proto.getGroupTitlebarOnPos;

  proto.getGroupOnPos = function (x, y) {
    if (!settingEnabled()) return origGroup.call(this, x, y);
    const groups = this?._groups;
    if (!Array.isArray(groups) || groups.length < 2) return origGroup.call(this, x, y);
    const found = pickInnermost(groups, x, y, (g, px, py) =>
      typeof g.isPointInside === "function" ? g.isPointInside(px, py) : false
    );
    return found || origGroup.call(this, x, y);
  };

  if (typeof origTitle === "function") {
    proto.getGroupTitlebarOnPos = function (x, y) {
      if (!settingEnabled()) return origTitle.call(this, x, y);
      const groups = this?._groups;
      if (!Array.isArray(groups) || groups.length < 2) {
        return origTitle.call(this, x, y);
      }
      const found = pickInnermost(groups, x, y, (g, px, py) =>
        typeof g.isPointInTitlebar === "function" ? g.isPointInTitlebar(px, py) : false
      );
      return found || origTitle.call(this, x, y);
    };
  }

  proto.__ntGroupPickInstalled = true;
  return true;
}

function setEnabled(on) {
  try {
    app?.ui?.settings?.setSettingValue?.(SETTING_ID, !!on);
  } catch (err) {}
  return settingEnabled();
}

app.registerExtension({
  name: EXT_NAME,

  async setup() {
    install();

    if (!addSetting()) {
      let tries = 0;
      const timer = setInterval(() => {
        tries++;
        if (addSetting() || tries >= 40) clearInterval(timer);
      }, 500);
    }

    globalThis.ntGroupPick = {
      version: VERSION,
      enabled: settingEnabled,
      setEnabled,
      install,
    };
  },
});
