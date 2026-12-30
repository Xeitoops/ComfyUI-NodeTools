# ComfyUI-NodeTools

[English](README.md)

<img src="docs/menu.png" width="222">

<img src="docs/link-menu.png" width="117">

<img src="docs/mark-link.png" width="106">

<img src="docs/mark-port.png" width="178">

<img src="docs/mark-all-zh.png" width="264">

选中节点，然后右键。
支持多选。
节点插入/节点分离/节点替换。
由AI编写。
英文翻译由AI编写。
我制作这个插件只是因为不想用各种快捷键而已。

- 1.0.16：
  - 增加分组框宽高的复制/粘贴（仅框或连同节点排版）。
  - 增加节点位置交换。
  - 增加连线链路追踪。
  - 增加「合并分组框」。
  - 增加节点/分组框「跟随绑定」。
  - 增加节点悬浮：固定屏幕 / 临时移动。
- 1.0.15：设置页增加「节点右键菜单位置」选项
- 1.0.14：修复分组部分重叠时选不中内层分组的问题
- 1.0.13：修复 bug
- 1.0.12：修复新版前端下连线右键菜单里「断开连线 / 高亮这条线」消失的问题
- 1.0.11：增加「复制节点宽高（右键） / 粘贴节点宽高 / 复制节点宽高（点击）」功能。
- 1.0.10：增加「controlnet空遮罩视为全满」功能（只对 ControlNet 节点的 effect_mask（mask_optional）输入生效），默认关闭。
- 1.0.9：修复多选/串联部分问题
- 1.0.8：增加「嵌套分组：优先选中内层分组」功能（入口：ComfyUI → 设置 → 其他 → NodeTools，默认开启）
- 1.0.6：
  - 添加「高亮所有输入端连线」「高亮所有输出端连线」功能
  - 添加「出图链路」功能（测试中）
- 1.0.5：添加「高亮这个端口的所有连线」功能（鼠标移到端口上右键）
- 1.0.3：
  - 添加「插入到连线」「替换节点」的预览模式：预览模式期间可以自由拖动画布与节点
  - 添加「高亮这条线」功能（适配连线动画，仅测试 DDnodes 连线）
  - 添加「清除全部高亮」功能（右键画布空白处）
  - 适配切换类节点（仅测试 Impact-Pack）
- 1.0.2：新增右键连线后「断开连线」功能
- 1.0.1：修复 bug

## 安装

任选一种：

- **ComfyUI-Manager**：Manager →「Install via Git URL」，粘贴 `https://github.com/Xeitoops/ComfyUI-NodeTools`
- **git**：在 `ComfyUI/custom_nodes/` 里运行

  ```
  git clone https://github.com/Xeitoops/ComfyUI-NodeTools
  ```

- **手动**：在 GitHub 页面点 Code → Download ZIP，解压后把整个文件夹放进 `ComfyUI/custom_nodes/`

装好后重启 ComfyUI，刷新浏览器标签页（Ctrl+F5 强制刷新）。

> 插件商店（Comfy Registry）上的版本目前在等人工审核，在 ComfyUI-Manager 里直接搜名字可能装不上，请先用上面的方法安装。

## 环境

开发和测试用的是 ComfyUI 0.50.0 + 前端 1.62.3。未测试其他版本。

「controlnet空遮罩视为全满」只对 comfyui-advanced-controlnet 的 Advanced ControlNet 应用节点生效（ACN_AdvancedControlNetApply_v2、ACN_AdvancedControlNetApplySingle_v2，以及旧版 ACN_AdvancedControlNetApply、ACN_AdvancedControlNetApplySingle）。
