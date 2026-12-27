"""
ComfyUI-NodeTools
=================

Frontend extension. Every .js under WEB_DIRECTORY is loaded by ComfyUI
as a web extension.

    web/nodeInserter.js   insert a node into a link / detach nodes from links
    web/nodeReplacer.js   replace a node / swap the order of two nodes
    web/flow_viz.js       show which nodes actually produced the output
    web/group_pick.js     prefer the inner group when groups are nested
    web/effect_mask_fix.js  optional all-zero effect_mask helper for ControlNet
    web/size_tools.js      copy / paste node width & height (right-click menu)
    web/node_menu_position.js  where the NodeTools group sits in the node right-click menu

The only backend node is the helper NodeToolsEffectMaskEmptyAsFull.
"""

import logging

from .effect_mask_fix import NODE_CLASS_MAPPINGS as _EFFECT_MASK_MAPPINGS
from .effect_mask_fix import NODE_DISPLAY_NAME_MAPPINGS as _EFFECT_MASK_NAMES

LOGGER = logging.getLogger(__name__)

WEB_DIRECTORY = "./web"

NODE_CLASS_MAPPINGS = dict(_EFFECT_MASK_MAPPINGS)
NODE_DISPLAY_NAME_MAPPINGS = dict(_EFFECT_MASK_NAMES)

__all__ = ["WEB_DIRECTORY", "NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]

LOGGER.info(
    "[NodeTools] loaded: nodeInserter.js, nodeReplacer.js, flow_viz.js, group_pick.js, effect_mask_fix.js, size_tools.js, node_menu_position.js"
)
