import { describe, expect, it, vi, beforeEach } from "vitest";

const state = { native: true, plugins: true, shareCalls: [], writeCalls: [] };
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => state.native, isPluginAvailable: () => state.plugins },
}));
vi.mock("@capacitor/share", () => ({ Share: { share: async (o) => { state.shareCalls.push(o); } } }));
vi.mock("@capacitor/filesystem", () => ({
  Directory: { Cache: "CACHE" },
  Filesystem: { writeFile: async (o) => { state.writeCalls.push(o); return { uri: `file:///cache/${o.path}` }; } },
}));

describe("compartir archivos", () => {
  beforeEach(() => { state.native = true; state.plugins = true; state.shareCalls = []; state.writeCalls = []; });

  it("en la app nativa escribe en caché y abre la hoja del sistema", async () => {
    const { shareBlobOrDownload } = await import("./shareCard.js");
    const r = await shareBlobOrDownload(new Blob(["hola"], { type: "video/mp4" }), "entreno.mp4", "Mi entreno");
    expect(r).toBe("shared");
    expect(state.writeCalls[0]).toMatchObject({ path: "entreno.mp4", directory: "CACHE", data: btoa("hola") });
    expect(state.shareCalls[0].files).toEqual(["file:///cache/entreno.mp4"]);
  });

  it("app vieja sin los plugins: avisa que hay que actualizar", async () => {
    state.plugins = false;
    const { shareBlobOrDownload } = await import("./shareCard.js");
    expect(await shareBlobOrDownload(new Blob(["x"]), "a.png")).toBe("needs_update");
  });
});
