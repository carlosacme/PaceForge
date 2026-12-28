import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const platform = vi.hoisted(() => ({ current: "ios" }));
vi.mock("@capacitor/core", () => ({ Capacitor: { getPlatform: () => platform.current, isNativePlatform: () => true } }));
vi.mock("./lib/supabase", () => ({ supabase: {} }));

import AthleteChatDock from "./components/Athletes/AthleteChatDock";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const chat = { chatMessages: [], chatDraft: "", setChatDraft() {}, sendCoachChat() {}, clearCoachChat() {} };
let root; let host; let vv;

const focusChat = async () => {
  await act(async () => { root.render(<AthleteChatDock athlete={{ id: 1, name: "Ana" }} coachId="c" open chat={chat} />); });
  await act(async () => {
    host.querySelector("textarea").focus();
    await new Promise((r) => setTimeout(r, 40));
  });
  return host.querySelector(".raf-chat").classList.contains("has-ios-bar");
};

describe("barra del teclado de iOS en el chat del coach", () => {
  beforeEach(() => {
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    vv = Object.assign(new EventTarget(), { offsetTop: 0, height: window.innerHeight });
    vi.stubGlobal("visualViewport", vv);
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

  it("reserva espacio con teclado físico y lo quita al salir del cuadro", async () => {
    platform.current = "ios";
    expect(await focusChat()).toBe(true);
    await act(async () => { host.querySelector("textarea").blur(); await new Promise((r) => setTimeout(r, 40)); });
    expect(host.querySelector(".raf-chat").classList.contains("has-ios-bar")).toBe(false);
  });

  it("no añade hueco con el teclado en pantalla ni en Android", async () => {
    platform.current = "ios";
    vv.height = window.innerHeight - 336;
    expect(await focusChat()).toBe(false);
    expect(host.querySelector(".raf-chat").classList.contains("has-ios-keyboard")).toBe(true);
    platform.current = "android";
    act(() => root.unmount());
    root = createRoot(host);
    expect(await focusChat()).toBe(false);
    expect(host.querySelector(".raf-chat").classList.contains("has-ios-keyboard")).toBe(false);
  });
});
