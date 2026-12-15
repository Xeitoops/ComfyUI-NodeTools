"""
ComfyUI-NodeTools
=================

Frontend extension. Every .js under WEB_DIRECTORY is loaded by ComfyUI
as a web extension.

    web/nodeInserter.js   insert a node into a link / detach nodes from links
    web/nodeReplacer.js   replace a node / swap the order of two nodes
    web/flow_viz.js       show which nodes actually produced the output
    web/group_pick.js     prefer the inner group when groups are nested

No backend nodes: NODE_CLASS_MAPPINGS is empty.
"""

import logging

LOGGER = logging.getLogger(__name__)

WEB_DIRECTORY = "./web"

NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}

__all__ = ["WEB_DIRECTORY", "NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]

LOGGER.info(
    "[NodeTools] loaded: nodeInserter.js, nodeReplacer.js, flow_viz.js, group_pick.js"
)
