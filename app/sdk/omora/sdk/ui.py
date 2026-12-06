"""界面节点：插件用 Python 写，TS 负责画。

内核不认识这些；sdk 只保证它们能变成一串纯数据。
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass, fields
from typing import Any, ClassVar

Handler = Callable[[dict[str, Any]], None]


@dataclass(frozen=True)
class Node:
    """所有组件的共同底座。"""

    type: ClassVar[str] = ""


@dataclass(frozen=True, init=False)
class Column(Node):
    type: ClassVar[str] = "column"
    children: tuple[Node, ...]

    def __init__(self, *children: Node) -> None:
        object.__setattr__(self, "children", tuple(children))


@dataclass(frozen=True, init=False)
class Row(Node):
    """横向排列；spread 把两头分开（一头一个，中间留空）。"""

    type: ClassVar[str] = "row"
    children: tuple[Node, ...]
    spread: bool = False

    def __init__(self, *children: Node, spread: bool = False) -> None:
        object.__setattr__(self, "children", tuple(children))
        object.__setattr__(self, "spread", spread)


@dataclass(frozen=True, init=False)
class List(Node):
    """一条一条的清单。账本行的容器。"""

    type: ClassVar[str] = "list"
    children: tuple[Node, ...]

    def __init__(self, *items: Node) -> None:
        object.__setattr__(self, "children", tuple(items))


@dataclass(frozen=True, init=False)
class Item(Node):
    """清单里的一行：标题在前，左栏的 meta 可选，子节点是这一行的动作。

    on_click 让整行可点（索引栏用）；不给就是一个静态行。
    """

    type: ClassVar[str] = "item"
    meta: str
    title: str
    on_click: Handler | None
    children: tuple[Node, ...]

    def __init__(
        self, title: str, *actions: Node, meta: str = "", on_click: Handler | None = None
    ) -> None:
        object.__setattr__(self, "meta", meta)
        object.__setattr__(self, "title", title)
        object.__setattr__(self, "on_click", on_click)
        object.__setattr__(self, "children", tuple(actions))


@dataclass(frozen=True)
class Text(Node):
    type: ClassVar[str] = "text"
    text: str = ""
    kind: str | None = None


@dataclass(frozen=True)
class Button(Node):
    type: ClassVar[str] = "button"
    text: str = ""
    on_click: Handler | None = None
    variant: str | None = None


@dataclass(frozen=True)
class Input(Node):
    """一行输入：回车把值交回去。value 用来预填（改名、回填）。"""

    type: ClassVar[str] = "input"
    placeholder: str = ""
    value: str | None = None
    on_submit: Handler | None = None


@dataclass(frozen=True, init=False)
class Search(Node):
    """搜索框：打字（防抖）交回 on_query，回车或按钮交回 on_submit。

    子节点是建议；怎么搜、怎么排全在插件里，引擎只管防抖和键盘。
    """

    type: ClassVar[str] = "search"
    placeholder: str
    value: str
    on_query: Handler | None
    on_submit: Handler | None
    children: tuple[Node, ...]

    def __init__(
        self,
        *suggestions: Node,
        placeholder: str = "",
        value: str = "",
        on_query: Handler | None = None,
        on_submit: Handler | None = None,
    ) -> None:
        object.__setattr__(self, "placeholder", placeholder)
        object.__setattr__(self, "value", value)
        object.__setattr__(self, "on_query", on_query)
        object.__setattr__(self, "on_submit", on_submit)
        object.__setattr__(self, "children", tuple(suggestions))


@dataclass(frozen=True)
class Suggestion(Node):
    """下拉里的一条建议：value 是选中后提交的查询，title 是给人看的。"""

    type: ClassVar[str] = "suggestion"
    value: str = ""
    title: str = ""
    meta: str | None = None
    highlight: str | None = None
    on_pick: Handler | None = None


@dataclass(frozen=True)
class Result(Node):
    """一条搜索结果：标题可点，snippet 里 highlight 那几个字标出来。"""

    type: ClassVar[str] = "result"
    title: str = ""
    snippet: str = ""
    meta: str = ""
    highlight: str | None = None
    on_click: Handler | None = None


@dataclass(frozen=True)
class Empty(Node):
    type: ClassVar[str] = "empty"
    title: str = ""
    hint: str | None = None


@dataclass(frozen=True)
class Recorder(Node):
    """录音条：录完把音频交给 on_submit。"""

    type: ClassVar[str] = "recorder"
    on_submit: Handler | None = None


@dataclass(frozen=True)
class Audio(Node):
    """一条音频：media 是 media 插件给的 id。"""

    type: ClassVar[str] = "audio"
    media: str = ""


@dataclass(frozen=True)
class AudioCapture(Node):
    """录音主体：录完先 POST 到媒体通道，再把 media id 交给 on_submit。

    设备、权限、热插拔、波形、暂停都由客户端管。
    upload_url 没有就出不了节点；max_seconds=0 不限时；autostart 一挂上就录；pausable 给暂停。
    """

    type: ClassVar[str] = "audio_capture"
    on_submit: Handler | None = None
    upload_url: str | None = None
    quality: str | None = None
    noise_reduction: bool | None = None
    max_seconds: int | None = None
    autostart: bool | None = None
    pausable: bool | None = None


@dataclass(frozen=True)
class VideoCapture(Node):
    """视频捕捉条：录完先传 HTTP 媒体通道，再把 media id 交给 on_submit。"""

    type: ClassVar[str] = "video_capture"
    on_submit: Handler | None = None
    upload_url: str | None = None
    quality: str | None = None
    max_seconds: int | None = None
    pausable: bool | None = None


@dataclass(frozen=True)
class Video(Node):
    """一条视频：media 是 media 插件给的 id，src 是 HTTP 媒体通道的播放地址。"""

    type: ClassVar[str] = "video"
    media: str = ""
    src: str | None = None


@dataclass(frozen=True, init=False)
class Split(Node):
    """两栏：先侧栏后主区。侧栏宽度固定，主区吃剩下的。"""

    type: ClassVar[str] = "split"
    children: tuple[Node, ...]

    def __init__(self, side: Node, main: Node) -> None:
        object.__setattr__(self, "children", (side, main))


@dataclass(frozen=True, init=False)
class Rail(Node):
    """索引栏：一个标题加一串条目，自己滚动。"""

    type: ClassVar[str] = "rail"
    title: str
    children: tuple[Node, ...]

    def __init__(self, title: str, *items: Node) -> None:
        object.__setattr__(self, "title", title)
        object.__setattr__(self, "children", tuple(items))


@dataclass(frozen=True, init=False)
class Collection(Node):
    """集合槽：按 data source 的 items 展开 templates 里的模板。

    条目是一条数据，不是页面节点：模板只写一次，实例由运行时按 key 展开，所以
    列表多长都不影响这一页的节点数。模板里用 `bound()` 把条目字段投影到 settings，
    `select` 指定条目用哪个字段选模板（缺省 `template`）。
    """

    type: ClassVar[str] = "column"
    source: str
    key: str
    select: str
    templates: tuple[tuple[str, Node], ...]

    def __init__(
        self,
        source: str,
        key: str,
        templates: Mapping[str, Node],
        *,
        select: str = "template",
    ) -> None:
        for name, value in (("source", source), ("key", key), ("select", select)):
            if not isinstance(value, str) or value.strip() == "":
                raise ValueError(f"Collection.{name} 必须是非空字符串")
        if not templates:
            raise ValueError("Collection 至少要有一个模板")
        for name, template in templates.items():
            if not isinstance(name, str) or name.strip() == "":
                raise ValueError("Collection 模板名必须是非空字符串")
            if not isinstance(template, Node):
                raise TypeError("Collection 模板必须是 omora.sdk.ui.Node")
        object.__setattr__(self, "source", source)
        object.__setattr__(self, "key", key)
        object.__setattr__(self, "select", select)
        object.__setattr__(self, "templates", tuple(templates.items()))


@dataclass(frozen=True)
class Icon(Node):
    """一个图标：name 是词表词，path 给了就画这串路径——插件自带图标，不改引擎。"""

    type: ClassVar[str] = "icon"
    name: str = ""
    path: str | None = None


@dataclass(frozen=True)
class Tile(Node):
    """捕捉大按钮：图标 + 标题。不写说明文字——那是说明书，不是按钮。"""

    type: ClassVar[str] = "tile"
    icon: str = ""
    path: str | None = None
    title: str = ""
    on_click: Handler | None = None


@dataclass(frozen=True)
class Chip(Node):
    """工具条上的小按钮；active 只是样子。"""

    type: ClassVar[str] = "chip"
    text: str = ""
    active: bool = False
    on_click: Handler | None = None


@dataclass(frozen=True, init=False)
class Card(Node):
    """推荐卡片：标题 + 一句正文 + 时间；子节点是可选的媒体。"""

    type: ClassVar[str] = "card"
    title: str
    text: str
    meta: str
    on_click: Handler | None
    children: tuple[Node, ...]

    def __init__(
        self,
        title: str,
        text: str = "",
        meta: str = "",
        *,
        on_click: Handler | None = None,
        children: tuple[Node, ...] = (),
    ) -> None:
        object.__setattr__(self, "title", title)
        object.__setattr__(self, "text", text)
        object.__setattr__(self, "meta", meta)
        object.__setattr__(self, "on_click", on_click)
        object.__setattr__(self, "children", tuple(children))


@dataclass(frozen=True)
class Hotkey(Node):
    """一个快捷键：按下发 on_press，松开发 on_release；引擎只挂监听，不画。

    按键名用 KeyboardEvent.code 的小写形式（"space"、"keyr"）；压着不放只发一次按下。
    """

    type: ClassVar[str] = "hotkey"
    key: str = ""
    on_press: Handler | None = None
    on_release: Handler | None = None


@dataclass(frozen=True)
class Waveform(Node):
    """一条静态波形：src 是媒体通道里那条音频的地址，渲染引擎自己去取。

    它只负责看，不负责播（播放是 Audio）；要画多高、什么颜色由引擎定。
    """

    type: ClassVar[str] = "waveform"
    src: str = ""


@dataclass(frozen=True)
class Slot(Node):
    """一个可被别的插件挂东西的位置：key 是全限定键，别人按它挂。"""

    type: ClassVar[str] = "slot"
    key: str = ""


@dataclass(frozen=True, init=False)
class Panel(Node):
    """内嵌面板：一块 inset 面，装工具条和行。子节点通常是一行工具条 + 内容。"""

    type: ClassVar[str] = "panel"
    children: tuple[Node, ...]

    def __init__(self, *children: Node) -> None:
        object.__setattr__(self, "children", tuple(children))


@dataclass(frozen=True, init=False)
class Dialog(Node):
    """原生模态对话框：open 为真时以模态打开，焦点 / Esc 交给平台。

    children 是对话框内容；关闭（Esc / 程序关闭）回 close 事件，插件据此改 open。
    """

    type: ClassVar[str] = "dialog"
    open: bool
    label: str | None
    on_close: Handler | None
    children: tuple[Node, ...]

    def __init__(
        self,
        *children: Node,
        open: bool = False,
        label: str | None = None,
        on_close: Handler | None = None,
    ) -> None:
        object.__setattr__(self, "open", open)
        object.__setattr__(self, "label", label)
        object.__setattr__(self, "on_close", on_close)
        object.__setattr__(self, "children", tuple(children))


@dataclass(frozen=True)
class Page:
    """一页：内容 + 标题旁的那句话（比如“12 条”）。标题用登记页面时的标签。"""

    content: Node
    meta: str = ""


def serialize(node: Node, register: Callable[[Handler], str]) -> dict[str, Any]:
    """节点 → `{type, props, children}`。回调交给 register 换成 id。"""
    props: dict[str, Any] = {}
    children: list[dict[str, Any]] = []

    for field in fields(node):
        value: Any = getattr(node, field.name)
        if field.name == "children":
            children = [serialize(child, register) for child in value]
        elif callable(value):
            props[field.name] = register(value)
        elif value is not None:
            props[field.name] = value

    return {"type": node.type, "props": props, "children": children}


__all__ = [
    "Audio",
    "AudioCapture",
    "Button",
    "Card",
    "Chip",
    "Column",
    "Dialog",
    "Empty",
    "Handler",
    "Hotkey",
    "Icon",
    "Input",
    "Item",
    "List",
    "Node",
    "Page",
    "Panel",
    "Rail",
    "Recorder",
    "Result",
    "Row",
    "Search",
    "Slot",
    "Split",
    "Suggestion",
    "Text",
    "Tile",
    "Video",
    "VideoCapture",
    "Waveform",
    "serialize",
]
