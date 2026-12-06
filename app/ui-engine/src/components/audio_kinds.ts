import type { Node } from "../renderer/types";
import { handlerOf } from "../renderer/events";
import { defaultDeviceSource, openMediaStream } from "../platform/capture/devices";
import type { KindRegistry, RenderContext } from "../renderer/types";
import { clock, playQuietly, setHandler, stopTracks } from "./media_shared";
import { waveformKind } from "./waveform_kind";

/**
 * 音频组 kind：audio（播放按钮）与 waveform。
 *
 * audio 按需从 media 服务取字节，全局只留一路播放；waveform 在 waveform_kind.ts，
 * 这里只在注册表里带上。
 */

/** 全局只留一路音频：点第二条时把上一条停掉（legacy 行为）。 */
let currentAudio: HTMLAudioElement | null = null;

/* --------------------------------------------------------------------- audio */

class AudioController {
  private node: Node;
  private readonly el: HTMLButtonElement;
  private readonly ctx: RenderContext;
  private readonly listeners = new AbortController();
  private audio: HTMLAudioElement | null = null;
  private disposed = false;

  constructor(el: HTMLButtonElement, node: Node, ctx: RenderContext) {
    this.el = el;
    this.node = node;
    this.ctx = ctx;
    this.el.addEventListener(
      "click",
      () => {
        this.play();
      },
      { signal: this.listeners.signal },
    );
    this.render();
  }

  update(node: Node): void {
    this.node = node;
    this.render();
  }

  dispose(): void {
    this.disposed = true;
    this.listeners.abort();
    const playing = this.audio;
    if (playing !== null && currentAudio === playing) {
      playing.pause();
      currentAudio = null;
    }
    this.audio = null;
  }

  private render(): void {
    const media = this.node.props["media"];
    const value = typeof media === "string" ? media : undefined;
    setHandler(this.el, value);
    this.el.disabled = value === undefined || value.length === 0;
  }

  private play(): void {
    const media = this.node.props["media"];
    const value = typeof media === "string" ? media : undefined;
    if (value === undefined || value.length === 0) {
      return;
    }
    void this.ctx
      .loadMedia(value)
      .then(({ mime, data }) => {
        if (this.disposed) {
          return;
        }
        currentAudio?.pause();
        const next = new window.Audio("data:" + mime + ";base64," + data);
        currentAudio = next;
        this.audio = next;
        playQuietly(next);
      })
      .catch((error: unknown) => {
        console.error("[omora] 取媒体失败:", error);
      });
  }
}

/* ----------------------------------------------------------------------- map */

export const audioKinds: KindRegistry = {
  audio: {
    create(node, ctx) {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "omora-audio";
      el.dataset.type = "audio";
      el.setAttribute("aria-label", "播放");
      el.textContent = "▶";
      const controller = new AudioController(el, node, ctx);
      controllers.set(el, controller);
      ctx.cleanup(() => {
        controllers.delete(el);
        controller.dispose();
      });
      return el;
    },
    update(el, node) {
      updateNode(el, node);
    },
    childrenHosts() {
      return null;
    },
  },
  waveform: waveformKind,
};

const controllers = new WeakMap<HTMLElement, AudioController>();

function updateNode(el: HTMLElement, node: Node): void {
  controllers.get(el)?.update(node);
}
