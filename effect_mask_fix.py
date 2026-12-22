import torch


class NodeToolsEffectMaskEmptyAsFull:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"mask": ("MASK",)}}

    RETURN_TYPES = ("MASK",)
    RETURN_NAMES = ("mask",)
    FUNCTION = "apply"
    CATEGORY = "NodeTools"

    def apply(self, mask):
        if mask.count_nonzero().item() == 0:
            return (torch.ones_like(mask),)
        return (mask,)


NODE_CLASS_MAPPINGS = {
    "NodeToolsEffectMaskEmptyAsFull": NodeToolsEffectMaskEmptyAsFull,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "NodeToolsEffectMaskEmptyAsFull": "NodeTools effect_mask: empty to full",
}
