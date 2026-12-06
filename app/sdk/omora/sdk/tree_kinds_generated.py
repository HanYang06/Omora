"""生成物：V1 kind → settings 的 JSON 类型。不要手改。

来源：omora.sdk.ui / omora.sdk.controls 的 Node 子类；重新生成：
    uv run python scripts/kind_schema.py
"""

from __future__ import annotations

# kind → settings 名 → JSON 类型（string / boolean / integer / number / any）。
TREE_KIND_SETTINGS: dict[str, dict[str, str]] = {
    "accordion": {"open": "integer"},
    "audio": {"media": "string"},
    "audio_capture": {"autostart": "boolean", "max_seconds": "integer", "noise_reduction": "boolean", "pausable": "boolean", "quality": "string", "upload_url": "string"},
    "button": {"text": "string", "variant": "string"},
    "button_group": {},
    "card": {"meta": "string", "text": "string", "title": "string"},
    "checkbox": {"checked": "boolean", "disabled": "boolean", "text": "string"},
    "chip": {"active": "boolean", "text": "string"},
    "column": {},
    "dialog": {"label": "string", "open": "boolean"},
    "empty": {"hint": "string", "title": "string"},
    "field": {"hint": "string", "label": "string"},
    "hotkey": {"key": "string"},
    "icon": {"name": "string", "path": "string"},
    "input": {"placeholder": "string", "value": "string"},
    "item": {"meta": "string", "title": "string"},
    "list": {},
    "number_input": {"disabled": "boolean", "max": "number", "min": "number", "step": "number", "value": "number"},
    "panel": {},
    "progress": {"max": "number", "text": "string", "value": "number"},
    "radio": {"checked": "boolean", "disabled": "boolean", "name": "string", "text": "string", "value": "string"},
    "rail": {"title": "string"},
    "recorder": {},
    "result": {"highlight": "string", "meta": "string", "snippet": "string", "title": "string"},
    "row": {"spread": "boolean"},
    "search": {"placeholder": "string", "value": "string"},
    "select": {"disabled": "boolean", "placeholder": "string", "value": "string"},
    "slider": {"disabled": "boolean", "max": "number", "min": "number", "step": "number", "value": "number"},
    "slot": {"key": "string"},
    "split": {},
    "suggestion": {"highlight": "string", "meta": "string", "title": "string", "value": "string"},
    "switch": {"checked": "boolean", "disabled": "boolean", "text": "string"},
    "tabs": {},
    "text": {"kind": "string", "text": "string", "value": "string"},
    "textarea": {"disabled": "boolean", "placeholder": "string", "rows": "integer", "value": "string"},
    "tile": {"icon": "string", "path": "string", "title": "string"},
    "video": {"media": "string", "src": "string"},
    "video_capture": {"max_seconds": "integer", "pausable": "boolean", "quality": "string", "upload_url": "string"},
    "waveform": {"src": "string"},
}

__all__ = ["TREE_KIND_SETTINGS"]
