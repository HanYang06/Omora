// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "./testing";
import {
  FakeAudio,
  mediaNode,
  stubMediaDevices,
  trackMount,
  installMediaTestEnv,
} from "./media_test_support";

/** waveform kind 按需动态加载 wavesurfer；这里钉住生命周期。 */
const waveSurferMock = vi.hoisted(() => ({
  create: vi.fn<(options: Record<string, unknown>) => { destroy(): void }>(),
  destroy: vi.fn(),
}));

vi.mock("wavesurfer.js", () => ({
  default: { create: waveSurferMock.create },
}));

installMediaTestEnv();

beforeEach(() => {
  waveSurferMock.create.mockReset();
  waveSurferMock.destroy.mockReset();
  waveSurferMock.create.mockImplementation(() => ({ destroy: waveSurferMock.destroy }));
});

describe("audio", () => {
  it("按 media 出播放按钮；没有 media 就禁用", () => {
    const ready = trackMount(mount(mediaNode("audio", { media: "m-1" })));
    const button = ready.root.querySelector<HTMLButtonElement>("button.omora-audio");
    expect(button?.getAttribute("data-type")).toBe("audio");
    expect(button?.getAttribute("data-handler")).toBe("m-1");
    expect(button?.getAttribute("aria-label")).toBe("播放");
    expect(button?.textContent).toBe("▶");
    expect(button?.disabled).toBe(false);

    const missing = trackMount(mount(mediaNode("audio", {})));
    const disabled = missing.root.querySelector<HTMLButtonElement>("button.omora-audio");
    expect(disabled?.disabled).toBe(true);
    expect(disabled?.hasAttribute("data-handler")).toBe(false);
  });

  it("点播放：从 media 服务取字节，用 data URL 播", async () => {
    vi.stubGlobal("Audio", FakeAudio);
    const mounted = trackMount(mount(mediaNode("audio", { media: "m-1" })));
    mounted.root.querySelector<HTMLButtonElement>("button.omora-audio")?.click();

    await vi.waitFor(() => {
      expect(FakeAudio.instances).toHaveLength(1);
    });
    const audio = FakeAudio.instances[0];
    expect(audio?.src.startsWith("data:")).toBe(true);
    expect(audio?.src.endsWith(";base64,")).toBe(true);
    expect(audio?.play).toHaveBeenCalledTimes(1);
  });

  it("同 id 更新原地换 media；卸载时停掉自己那条", async () => {
    vi.stubGlobal("Audio", FakeAudio);
    const mounted = trackMount(mount(mediaNode("audio", { media: "m-1" }, { id: "a" })));
    const before = mounted.root.querySelector("button.omora-audio");
    mounted.render(mediaNode("audio", { media: "m-2" }, { id: "a" }));
    const after = mounted.root.querySelector<HTMLButtonElement>("button.omora-audio");
    expect(after).toBe(before);
    expect(after?.getAttribute("data-handler")).toBe("m-2");

    after?.click();
    await vi.waitFor(() => {
      expect(FakeAudio.instances).toHaveLength(1);
    });
    mounted.destroy();
    expect(FakeAudio.instances[0]?.pause).toHaveBeenCalledTimes(1);
  });
});

describe("waveform", () => {
  it("没有 src 只出空盒子，不去加载 wavesurfer", () => {
    const mounted = trackMount(mount(mediaNode("waveform", {})));
    const el = mounted.root.querySelector(".omora-waveform");
    expect(el?.getAttribute("data-type")).toBe("waveform");
    expect(el?.getAttribute("data-src")).toBe("");
    expect(waveSurferMock.create).not.toHaveBeenCalled();
  });

  it("有 src 时按 legacy 参数建 wavesurfer，卸载时销毁", async () => {
    const mounted = trackMount(mount(mediaNode("waveform", { src: "http://127.0.0.1:1/media/a" })));
    const el = mounted.root.querySelector(".omora-waveform");
    await vi.waitFor(() => {
      expect(waveSurferMock.create).toHaveBeenCalledTimes(1);
    });
    const options = waveSurferMock.create.mock.calls[0]?.[0];
    expect(options?.container).toBe(el);
    expect(options?.url).toBe("http://127.0.0.1:1/media/a");
    expect(options?.interact).toBe(false);
    expect(options?.height).toBe(32);

    mounted.destroy();
    expect(waveSurferMock.destroy).toHaveBeenCalledTimes(1);
  });

  it("同 src 更新不重建；src 变了销毁旧的再建新的", async () => {
    const mounted = trackMount(mount(mediaNode("waveform", { src: "http://x/a" }, { id: "w" })));
    const el = mounted.root.querySelector(".omora-waveform");
    await vi.waitFor(() => {
      expect(waveSurferMock.create).toHaveBeenCalledTimes(1);
    });

    mounted.render(mediaNode("waveform", { src: "http://x/a" }, { id: "w" }));
    expect(waveSurferMock.create).toHaveBeenCalledTimes(1);

    mounted.render(mediaNode("waveform", { src: "http://x/b" }, { id: "w" }));
    await vi.waitFor(() => {
      expect(waveSurferMock.create).toHaveBeenCalledTimes(2);
    });
    expect(mounted.root.querySelector(".omora-waveform")).toBe(el);
    expect(el?.getAttribute("data-src")).toBe("http://x/b");
    expect(waveSurferMock.destroy).toHaveBeenCalledTimes(1);
    expect(waveSurferMock.create.mock.calls[1]?.[0]?.url).toBe("http://x/b");
  });
});
