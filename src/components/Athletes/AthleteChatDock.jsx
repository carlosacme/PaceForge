import React, { useEffect, useMemo, useRef, useState } from "react";
import QuickReplies from "../shared/QuickReplies";
import Icon from "../shared/Icon";
import { chatRows } from "../../lib/chatView";
import { isIosApp } from "../../lib/platform";
import { AthleteListAvatar } from "./listBadges";
import "./AthleteChatDock.css";

const isPhone = () => typeof window !== "undefined" && window.matchMedia?.("(max-width: 767px)")?.matches === true;

/** Por debajo de esto no hay teclado en pantalla (solo la barra ^ v ✓ de iOS). */
const KEYBOARD_MIN_PX = 120;

/**
 * Chat coach↔atleta flotante: cerrado es un botón; abierto es un panel que
 * convive con el calendario (en celular ocupa la pantalla). Sigue al atleta
 * seleccionado y el borrador es de cada conversación.
 */
export default function AthleteChatDock({ athlete, coachId, open, onOpen, onClose, unread = 0, chat }) {
  const { chatMessages, chatLoading, chatDraft, setChatDraft, chatSending, chatClearing, sendCoachChat, clearCoachChat } = chat;
  const [quickOpen, setQuickOpen] = useState(false);
  const rootRef = useRef(null);
  const bodyRef = useRef(null);
  const inputRef = useRef(null);
  const fabRef = useRef(null);
  const wasOpen = useRef(false);
  const name = athlete?.name || "";
  const firstName = name.split(" ")[0] || "atleta";
  const rows = useMemo(() => chatRows(chatMessages), [chatMessages]);

  useEffect(() => {
    if (open) {
      // En celular no se enfoca solo: el teclado taparía la conversación.
      if (!isPhone()) inputRef.current?.focus();
    } else if (wasOpen.current) {
      fabRef.current?.focus();
    }
    wasOpen.current = open;
  }, [open]);

  useEffect(() => {
    const el = bodyRef.current;
    if (!open || !el) return undefined;
    const id = requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
    return () => cancelAnimationFrame(id);
  }, [open, rows]);

  // El cuadro crece con el texto (hasta 120 px).
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(120, el.scrollHeight + 2)}px`;
    const body = bodyRef.current;
    if (body && body.scrollHeight - body.scrollTop - body.clientHeight < 140) body.scrollTop = body.scrollHeight;
  }, [chatDraft, open]);

  // Teclado del celular: el panel se ajusta al área visible.
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    const el = rootRef.current;
    if (!open || !vv || !el || !isPhone()) return undefined;
    const sync = () => {
      el.style.top = `${vv.offsetTop}px`;
      el.style.bottom = "auto";
      el.style.height = `${vv.height}px`;
      // Con teclado físico, iOS pone su barra ^ v ✓ encima del cuadro y no la
      // descuenta de visualViewport: se le reserva espacio (ver CSS).
      const typing = isIosApp() && document.activeElement === inputRef.current;
      const keyboardOnScreen = window.innerHeight - vv.height >= KEYBOARD_MIN_PX;
      el.classList.toggle("has-ios-bar", typing && !keyboardOnScreen);
      el.classList.toggle("has-ios-keyboard", isIosApp() && keyboardOnScreen);
      if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    };
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    const onFocusChange = () => requestAnimationFrame(sync);
    el.addEventListener("focusin", onFocusChange);
    el.addEventListener("focusout", onFocusChange);
    return () => {
      el.removeEventListener("focusin", onFocusChange);
      el.removeEventListener("focusout", onFocusChange);
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
      el.style.top = ""; el.style.bottom = ""; el.style.height = "";
      el.classList.remove("has-ios-bar", "has-ios-keyboard");
    };
  }, [open]);

  if (!athlete) return null;

  if (!open) {
    return (
      <button
        ref={fabRef}
        type="button"
        className="raf-chat-fab"
        onClick={onOpen}
        aria-label={`Abrir chat con ${name}${unread ? `, ${unread} sin leer` : ""}`}
      >
        <Icon name="chat" size={19} /> Chat con {firstName}
        {unread > 0 ? <b>{unread > 99 ? "99+" : unread}</b> : null}
      </button>
    );
  }

  const canSend = Boolean(chatDraft.trim()) && Boolean(coachId) && !chatSending;
  return (
    <section
      ref={rootRef}
      className="raf-chat"
      role="dialog"
      aria-label={`Chat con ${name}`}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}
    >
      <header className="raf-chat-head">
        <AthleteListAvatar url={athlete.avatar_url} fallback={athlete.avatar} />
        <div className="raf-chat-who">{name}</div>
        <button type="button" onClick={clearCoachChat} disabled={chatClearing || !coachId || chatMessages.length === 0} aria-label="Limpiar chat" title="Limpiar chat">
          <Icon name="trash" size={17} />
        </button>
        <button type="button" onClick={onClose} aria-label="Cerrar chat" title="Cerrar">
          <Icon name="x" size={20} />
        </button>
      </header>
      <div className="raf-chat-body" ref={bodyRef} aria-live="polite">
        {rows.length === 0 ? (
          <div className="raf-chat-empty">{chatLoading ? "Cargando mensajes…" : `Aún no hay mensajes. Escríbele a ${firstName}.`}</div>
        ) : rows.map((r) => (r.type === "day" ? (
          <div key={r.key} className="raf-chat-day">{r.label}</div>
        ) : (
          <div
            key={r.key}
            className={`raf-chat-msg${r.m.sender_role === "coach" ? " is-mine" : ""}${r.joined ? " is-joined" : ""}${r.m._pending ? " is-pending" : ""}`}
          >
            {r.m.body}
            {r.last ? <time>{r.m._pending ? "Enviando…" : r.time}</time> : null}
          </div>
        )))}
      </div>
      <div className="raf-chat-foot">
        {quickOpen ? (
          <QuickReplies
            athleteName={name}
            draft={chatDraft}
            onPick={(t) => { setChatDraft(t); setQuickOpen(false); inputRef.current?.focus(); }}
          />
        ) : null}
        <div className="raf-chat-compose">
          <button type="button" className="raf-chat-quick" aria-expanded={quickOpen} aria-label="Respuestas rápidas" title="Respuestas rápidas" onClick={() => setQuickOpen((v) => !v)}>
            <Icon name="bolt" size={18} />
          </button>
          <textarea
            ref={inputRef}
            rows={1}
            value={chatDraft}
            onChange={(e) => setChatDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent?.isComposing) {
                e.preventDefault();
                sendCoachChat();
              }
            }}
            placeholder="Escribe un mensaje…"
            aria-label={`Mensaje para ${name}`}
          />
          <button type="button" className="raf-chat-send" onClick={sendCoachChat} disabled={!canSend} aria-label="Enviar mensaje" title="Enviar">
            <Icon name="send" size={19} />
          </button>
        </div>
      </div>
    </section>
  );
}
