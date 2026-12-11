"""
ComfyUI-NodeTools
=================

Frontend extension (plus one read-only backend route for the flow analysis).

    web/nodeInserter.js   insert a node into a link / detach nodes from links
    web/nodeReplacer.js   replace a node / swap the order of two nodes
    web/flow_viz.js       工作流流向分析（哪些节点真的会跑）

No backend nodes: NODE_CLASS_MAPPINGS is empty. Every .js under
WEB_DIRECTORY is loaded by ComfyUI as a web extension.

The one backend addition is `/nodetools/flow/resolve` — see below.
"""

import logging

LOGGER = logging.getLogger(__name__)

# Tell ComfyUI to load the frontend scripts under ./web (every .js is loaded)
WEB_DIRECTORY = "./web"

# No backend nodes in this extension
NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}

__all__ = ["WEB_DIRECTORY", "NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]


# ======================================================================
# 只读接口：把「前端导出的 prompt」过一遍所有 on_prompt 钩子
# ======================================================================
#
# 为什么需要这个东西（这是「流向分析」通用性的关键）
# --------------------------------------------------
# 前端 `graphToPrompt()` 导出的 `output` **是未裁剪的**：一个 ImpactSwitch
# 有 input1~input4，四条分支的连接全都写在里面。
#
# 真正把「没选中的分支」删掉的是**后端**——各插件注册的 `on_prompt` 钩子。
# 例如 ComfyUI-Impact-Pack/modules/impact/impact_server.py:518-531：
#
#     if k in onprompt_switch_info:
#         selected_slot_name = f"input{onprompt_switch_info[k]}"
#         for kk in v['inputs']:
#             if kk != selected_slot_name and kk.startswith('input'):
#                 disable_targets.add(kk)
#     for kk in disable_targets:
#         del v['inputs'][kk]
#
# 也就是说：**处理完之后的 prompt，才是「真正会跑什么」的权威答案。**
#
# 本机实测注册了钩子的有：
#     comfyui-easy-use            → onprompt
#     ComfyUI-Impact-Pack         → onprompt      ← 开关裁剪就在这
#     ComfyUI-Inspire-Pack        → onprompt
#
# 所以前端不再自己猜"哪个开关该走哪路"（那样只认写死的类型名，换个插件就失效），
# 而是把这个只读接口拿到的结果当作唯一依据 → **对任何插件都通用**。
#
# 安全性：这个接口只读，不执行任何节点、不写文件、不碰队列。
# 传进来的 prompt 只在内存里过一遍钩子，返回处理后的副本。

import copy

try:
    from aiohttp import web
    from server import PromptServer
except Exception:  # pragma: no cover - 理论上不会发生
    web = None
    PromptServer = None


if PromptServer is not None and web is not None:

    @PromptServer.instance.routes.post("/nodetools/flow/resolve")
    async def nodetools_flow_resolve(request):
        """接收 {prompt: {...}}，返回 {prompt: {...裁完的...}}。

        只在内存里处理，不执行、不入队。
        """
        try:
            body = await request.json()
        except Exception as e:
            return web.json_response(
                {"error": "bad json", "detail": str(e)}, status=400
            )

        prompt = body.get("prompt")
        if not isinstance(prompt, dict) or not prompt:
            return web.json_response(
                {"error": "missing prompt"}, status=400
            )

        # ★ 深拷贝：钩子是**就地修改**传入 dict 的
        #   （Impact Pack 里是 del v['inputs'][kk]），
        #   直接传原对象会污染调用方，也可能被后续钩子互相影响。
        payload = {
            "prompt": copy.deepcopy(prompt),
            # 有些钩子会读 extra_pnginfo（比如取节点的 label / title）
            "extra_data": body.get("extra_data") or {},
        }
        # 少数钩子会碰 extra_pnginfo.workflow，缺了会抛异常（被 try 吞掉，
        # 但会导致该钩子白跑）。给个最小骨架。
        payload.setdefault("extra_data", {}).setdefault("extra_pnginfo", {}).setdefault(
            "workflow", {"nodes": [], "links": []}
        )

        try:
            resolved = PromptServer.instance.trigger_on_prompt(payload)
            out_prompt = resolved.get("prompt", payload.get("prompt"))
        except Exception as e:
            LOGGER.warning("[NodeTools] flow resolve 失败: %s", e, exc_info=True)
            return web.json_response(
                {"error": "resolve failed", "detail": str(e)}, status=500
            )

        return web.json_response({"prompt": out_prompt})


LOGGER.info(
    "[NodeTools] loaded: nodeInserter.js, nodeReplacer.js, flow_viz.js "
    "(+ /nodetools/flow/resolve)"
)
