# ComfyUI-NodeTools

[中文](README.zh-CN.md)

<img src="docs/menu-en.png" width="189">

<img src="docs/link-menu-en.png" width="111">

<img src="docs/mark-link-en.png" width="117">

<img src="docs/mark-port-en.png" width="208">

<img src="docs/mark-all-en.png" width="324">

Select a node, then right-click.
Multiple selection is supported.
Insert / Detach / Replace.
Written by AI.
The English translation was written by AI.
I made this plugin only because I didn't want to use a pile of keyboard shortcuts.

- 1.0.16:
  - Added group width & height copy/paste (group only or with node layout)
  - Added node position swapping
  - Added link-chain tracing
  - Added "Merge groups"
  - Added follow bindings for nodes and groups
  - Added node float: fixed screen / temporary move
- 1.0.15: Added "Node right-click menu order" option in Settings
- 1.0.14: Fixed not being able to select the inner group when groups partially overlap
- 1.0.13: Bug fixes
- 1.0.12: Fixed the missing "Disconnect link" / "Highlight this link" items in the link right-click menu on newer ComfyUI frontends
- 1.0.11: Added "Copy node width & height (right-click)" / "Paste node width & height" / "Copy node width & height (click)" features
- 1.0.10: Added the "controlnet empty mask counts as full" option (only applies to the effect_mask (mask_optional) input of ControlNet nodes), off by default
- 1.0.9: Fixed multi-select / chain issues
- 1.0.8: Added "Nested groups: prefer inner group" (Settings → Other → NodeTools; enabled by default)
- 1.0.6:
  - Added "Highlight all input links" / "Highlight all output links"
  - Added "Output chain" (beta)
- 1.0.5: Added a "Highlight all links on this port" feature (right-click a port)
- 1.0.3:
  - Added a preview mode for "Insert into link" / "Replace node": you can freely drag the canvas and nodes during the preview
  - Added a "Highlight this link" feature (works with link animations; only tested with DDnodes links)
  - Added a "Clear all highlights" feature (right-click an empty area of the canvas)
  - Added support for switch-type nodes (only tested with Impact-Pack)
- 1.0.2: Added "Disconnect link" to the link right-click menu
- 1.0.1: Bug fixes

## Install

Pick one of the following:

- **ComfyUI-Manager**: Manager → "Install via Git URL", paste `https://github.com/Xeitoops/ComfyUI-NodeTools`
- **git**: in `ComfyUI/custom_nodes/`, run

  ```
  git clone https://github.com/Xeitoops/ComfyUI-NodeTools
  ```

- **Manual**: download the ZIP from GitHub (Code → Download ZIP), unzip it and put the folder into `ComfyUI/custom_nodes/`

Then restart ComfyUI and reload the browser tab (Ctrl+F5 for a hard reload).

> The Comfy Registry versions are currently held for manual review, so installing by name in ComfyUI-Manager may not work yet. Use one of the methods above.

## Requirements

Developed and tested on ComfyUI 0.50.0 with frontend 1.62.3. Other versions untested.

The "controlnet empty mask counts as full" option only works with the Advanced ControlNet apply nodes from comfyui-advanced-controlnet (ACN_AdvancedControlNetApply_v2, ACN_AdvancedControlNetApplySingle_v2, and the older ACN_AdvancedControlNetApply / ACN_AdvancedControlNetApplySingle).
