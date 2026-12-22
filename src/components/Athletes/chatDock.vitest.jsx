import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/supabase", () => ({ supabase: {} }));

import AthleteChatDock from "./AthleteChatDock";
import { chatRows } from "../../lib/chatView";
import { mapLimit } from "../../lib/mapLimit";
import { consumeChatOpen, requestChatOpen, subscribeChatOpen } from "../../lib/chatOpenRequest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const now = new Date(2026, 11, 21, 18, 0);
const msg = (id, role, date, extra = {}) => ({ id, sender_role: role, body: `m${id}`, created_at: date.toISOString(), ...extra });

describe("chatRows", () => {
  it("separa por día y agrupa mensajes seguidos del mismo autor", () => {
    const rows = chatRows([
      msg(1, "athlete", new Date(2026, 11, 20, 9, 0)),
      msg(2, "coach", new Date(2026, 11, 21, 10, 0)),
      msg(3, "coach", new Date(2026, 11, 21, 10, 2)),
      msg(4, "coach", new Date(2026, 11, 21, 10, 30)),
    ], now);
    expect(rows.filter((r) => r.type === "day").map((r) => r.label)).toEqual(["Ayer", "Hoy"]);
    const m = rows.filter((r) => r.type === "msg");
    expect(m.map((r) => r.joined)).toEqual([false, false, true, false]);
    expect(m.map((r) => r.last)).toEqual([true, false, true, true]);
    expect(m[1].time).toBe("10:00");
  });
});

describe("mapLimit", () => {
  it("respeta el máximo simultáneo, el orden y la cancelación", async () => {
    let active = 0; let peak = 0;
    const fn = async (x) => { active += 1; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 2)); active -= 1; return x * 2; };
    expect(await mapLimit([1, 2, 3, 4, 5], 2, fn)).toEqual([2, 4, 6, 8, 10]);
    expect(peak).toBe(2);
    expect(await mapLimit([1, 2], 2, fn, { shouldStop: () => true })).toEqual([null, null]);
  });
});

describe("chatOpenRequest", () => {
  it("se consume una vez y solo para su atleta", () => {
    const fn = vi.fn();
    const off = subscribeChatOpen(fn);
    requestChatOpen(85);
    off();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(consumeChatOpen("79")).toBe(false);
    expect(consumeChatOpen("85")).toBe(true);
    expect(consumeChatOpen("85")).toBe(false);
  });
});

describe("AthleteChatDock", () => {
  let root; let host;
  afterEach(() => { act(() => root.unmount()); host.remove(); });
  const chat = { chatMessages: [], chatLoading: false, chatDraft: "Hola", setChatDraft: vi.fn(), chatSending: false, chatClearing: false, sendCoachChat: vi.fn(), clearCoachChat: vi.fn() };
  const show = (props) => {
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    act(() => root.render(<AthleteChatDock athlete={{ id: 1, name: "Ana Prueba" }} coachId="c" chat={chat} onOpen={() => {}} onClose={() => {}} {...props} />));
  };
  it("cerrado es solo un botón con los sin leer", () => {
    show({ open: false, unread: 3 });
    expect(host.querySelector(".raf-chat")).toBeNull();
    expect(host.querySelector("button").getAttribute("aria-label")).toBe("Abrir chat con Ana Prueba, 3 sin leer");
  });
  it("Enter envía y Mayús+Enter no", () => {
    show({ open: true });
    const ta = host.querySelector("textarea");
    const press = (shiftKey) => act(() => { ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey, bubbles: true, cancelable: true })); });
    press(true);
    expect(chat.sendCoachChat).not.toHaveBeenCalled();
    press(false);
    expect(chat.sendCoachChat).toHaveBeenCalledTimes(1);
  });
});
