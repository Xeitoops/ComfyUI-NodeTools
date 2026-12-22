import { app } from "../../scripts/app.js";

const EXT_NAME = "NodeTools.EffectMaskFix";
const SETTING_ID = "NodeTools.ControlNet.EffectMaskWhenEmpty";
const HELPER_CLASS = "NodeToolsEffectMaskEmptyAsFull";
const TARGET_TYPES = [
  "ACN_AdvancedControlNetApply_v2",
  "ACN_AdvancedControlNetApplySingle_v2",
  "ACN_AdvancedControlNetApply",
  "ACN_AdvancedControlNetApplySingle",
];

function settingOn() {
  try {
    return app?.ui?.settings?.getSettingValue?.(SETTING_ID) === true;
  } catch (err) {
    return false;
  }
}

function addSetting() {
  try {
    const s = app?.ui?.settings;
    if (!s?.addSetting) return false;
    s.addSetting({
      id: SETTING_ID,
      category: ["NodeTools", "controlnet空遮罩视为全满", "空遮罩按全满处理（effect_mask）"],
      name: "只对 ControlNet 节点的 effect_mask（mask_optional）输入生效",
      type: "boolean",
      defaultValue: false,
      tooltip: "如果接进来的遮罩全为 0（例如图片没有涂过遮罩），就当作全 1（全涂满）再交给它，等于不接遮罩时的全程生效。其它遮罩节点、以及同一个节点的 inpaint_mask 都不受影响。默认关闭。",
    });
    return true;
  } catch (err) {
    return false;
  }
}

function patchOutput(output) {
  if (!output || typeof output !== "object") return 0;
  let changed = 0;
  const keys = Object.keys(output);
  for (const id of keys) {
    const node = output[id];
    if (!node || TARGET_TYPES.indexOf(node.class_type) < 0) continue;
    const inputs = node.inputs;
    if (!inputs) continue;
    const link = inputs.mask_optional;
    if (!Array.isArray(link) || link.length !== 2) continue;
    let hid = "nt_effect_mask_" + id;
    while (Object.prototype.hasOwnProperty.call(output, hid)) hid += "_";
    output[hid] = {
      class_type: HELPER_CLASS,
      inputs: { mask: [link[0], link[1]] },
    };
    inputs.mask_optional = [hid, 0];
    changed++;
  }
  return changed;
}

function installHook() {
  if (app.__ntEffectMaskHooked) return true;
  if (typeof app.graphToPrompt !== "function") return false;
  const orig = app.graphToPrompt.bind(app);
  app.graphToPrompt = async function (...args) {
    const result = await orig(...args);
    try {
      if (settingOn() && result && result.output) patchOutput(result.output);
    } catch (err) {
      console.warn("[NodeTools] effect_mask patch failed", err);
    }
    return result;
  };
  app.__ntEffectMaskHooked = true;
  return true;
}

app.registerExtension({
  name: EXT_NAME,

  async setup() {
    globalThis.ntEffectMaskFix = {
      settingOn,
      patchOutput,
      installHook,
      SETTING_ID,
      HELPER_CLASS,
    };
    if (!installHook()) {
      let tries = 0;
      const hookTimer = setInterval(() => {
        tries++;
        if (installHook() || tries >= 40) clearInterval(hookTimer);
      }, 500);
    }
    if (!addSetting()) {
      let tries = 0;
      const timer = setInterval(() => {
        tries++;
        if (addSetting() || tries >= 40) clearInterval(timer);
      }, 500);
    }
  },
});
