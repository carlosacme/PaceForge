import { beforeEach, describe, expect, it, vi } from "vitest";

const platform = vi.hoisted(() => ({ current: "ios" }));
vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: () => platform.current },
  CapacitorHttp: { request: vi.fn() },
}));

import { installBundledIosApi, nativeApiFetch, toRemoteApiUrl } from "./lib/iosBundledApi";
import { publicOrigin } from "./lib/platform";

const BUNDLED = { protocol: "capacitor:", origin: "capacitor://localhost" };
const SITE = { protocol: "https:", origin: "https://www.runningapexflow.com" };
const http = { request: vi.fn() };
const target = (location) => ({ location, fetch: vi.fn(async () => "web") });

describe("iOS empaquetado", () => {
  beforeEach(() => {
    platform.current = "ios";
    http.request.mockReset().mockResolvedValue({ status: 200, headers: { "content-type": "application/json" }, data: { ok: true } });
  });

  it("desvía solo /api y deja el resto en fetch", async () => {
    const t = target(BUNDLED);
    const web = t.fetch;
    expect(installBundledIosApi(t, http)).toBe(true);
    const res = await t.fetch("/api/integrations", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer x" },
      body: '{"a":1}',
    });
    expect(await res.json()).toEqual({ ok: true });
    expect(http.request).toHaveBeenCalledWith({
      url: "https://www.runningapexflow.com/api/integrations",
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer x" },
      responseType: "text",
      data: '{"a":1}',
    });
    await t.fetch("/build-id.txt");
    await t.fetch("https://x.supabase.co/rest");
    expect(web).toHaveBeenCalledTimes(2);
    expect(installBundledIosApi(t, http)).toBe(false);
  });

  it("no instala nada en web, Android ni iOS cargado del sitio", () => {
    expect(installBundledIosApi(target(SITE), http)).toBe(false);
    for (const p of ["android", "web"]) {
      platform.current = p;
      expect(installBundledIosApi(target(p === "web" ? SITE : BUNDLED), http)).toBe(false);
    }
  });

  it("conserva errores HTTP, fallos de red y cancelación", async () => {
    http.request.mockResolvedValueOnce({ status: 429, headers: {}, data: { error: "limite" } });
    const res = await nativeApiFetch("https://s/api/x", {}, http);
    expect([res.ok, res.status, (await res.json()).error]).toEqual([false, 429, "limite"]);
    http.request.mockResolvedValueOnce({ status: 204, headers: {}, data: "" });
    expect((await nativeApiFetch("https://s/api/x", {}, http)).status).toBe(204);
    http.request.mockRejectedValueOnce(new Error("offline"));
    await expect(nativeApiFetch("https://s/api/x", {}, http)).rejects.toBeInstanceOf(TypeError);
    http.request.mockReturnValueOnce(new Promise(() => {}));
    const ac = new AbortController();
    const pending = nativeApiFetch("https://s/api/x", { signal: ac.signal }, http);
    ac.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  it("los enlaces de correo usan el sitio solo en iOS empaquetado", () => {
    expect(publicOrigin(BUNDLED)).toBe("https://www.runningapexflow.com");
    expect(publicOrigin({ protocol: "http:", origin: "http://localhost:5173" })).toBe("http://localhost:5173");
    platform.current = "android";
    expect(publicOrigin(SITE)).toBe(SITE.origin);
    expect(toRemoteApiUrl("/apix")).toBe(null);
  });
});
