import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "../../lib/supabase";
import {
  markConversationRead,
  sendChatPushNotification,
  PUSH_INACTIVE_REASONS,
} from "../shared/appShared";

const NO_MESSAGES = [];

/**
 * Chat coach↔atleta (`messages`).
 * Solo carga, escucha y marca leído con el chat ABIERTO (`open`): cerrado no
 * gasta consultas y el punto de sin leer sigue encendido hasta que el coach
 * lo lea de verdad.
 * Mensajes y borrador pertenecen a un atleta: al cambiar de ficha no se ven
 * los del anterior ni se le puede enviar a otro lo que quedó a medias.
 * Unread de la lista se apaga vía `onMarkedRead` (Athletes posee el badge).
 */
export function useAthleteChat({
  athleteId,
  athleteName,
  athleteUserId,
  coachId,
  open = false,
  notify,
  onMarkedRead,
}) {
  const [store, setStore] = useState({ id: null, rows: NO_MESSAGES });
  const [drafts, setDrafts] = useState({});
  const [chatSending, setChatSending] = useState(false);
  const [chatClearing, setChatClearing] = useState(false);
  const pushWarnedAthletesRef = useRef(new Set());
  const onMarkedReadRef = useRef(onMarkedRead);
  useEffect(() => { onMarkedReadRef.current = onMarkedRead; });

  const key = String(athleteId ?? "");
  const loaded = store.id === key;
  const chatMessages = loaded ? store.rows : NO_MESSAGES;
  const chatDraft = drafts[key] || "";
  const setDraftFor = useCallback((k, text) => setDrafts((prev) => ({ ...prev, [k]: text })), []);
  const setChatDraft = useCallback((text) => setDraftFor(key, text), [setDraftFor, key]);

  // Conversación en pantalla: una respuesta que llega tarde no pinta la de otro.
  const shownKeyRef = useRef(key);
  useEffect(() => { shownKeyRef.current = key; }, [key]);

  const loadCoachChat = useCallback(async () => {
    if (!athleteId || !coachId) return;
    const k = String(athleteId);
    const { data, error } = await supabase
      .from("messages")
      .select("*")
      .eq("athlete_id", athleteId)
      .eq("coach_id", coachId)
      .order("created_at", { ascending: true });
    if (error) {
      console.error("Error cargando mensajes:", error);
      return;
    }
    if (shownKeyRef.current !== k) return;
    const rows = data || [];
    // Fusiona: conserva los optimistas que aun NO tienen su fila real en la BD
    // (evita el parpadeo de duplicado entre el optimista y el reload).
    setStore((prev) => {
      const pendientes = (prev.id === k ? prev.rows : []).filter((m) => (
        m._pending && !rows.some((r) => r.body === m.body && r.sender_role === m.sender_role)
      ));
      return { id: k, rows: [...rows, ...pendientes] };
    });
  }, [athleteId, coachId]);

  useEffect(() => {
    if (open) loadCoachChat();
  }, [open, loadCoachChat]);

  const hasUnread = open && chatMessages.some((m) => m.sender_role === "athlete" && !m.read);
  const messageCount = chatMessages.length;
  useEffect(() => {
    if (!hasUnread || !athleteId || !coachId) return undefined;
    let cancelled = false;
    markConversationRead({ coachId, athleteId, readerRole: "coach" }).then((marked) => {
      if (cancelled || !marked) return;
      setStore((prev) => (prev.id === String(athleteId)
        ? { ...prev, rows: prev.rows.map((m) => (m.sender_role === "athlete" && !m.read ? { ...m, read: true } : m)) }
        : prev));
      onMarkedReadRef.current?.(athleteId);
    });
    return () => { cancelled = true; };
  }, [hasUnread, messageCount, athleteId, coachId]);

  useEffect(() => {
    if (!open || !athleteId || !coachId) return undefined;
    const channel = supabase
      .channel(`chat-coach-${coachId}-${athleteId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `athlete_id=eq.${athleteId}` },
        () => loadCoachChat(),
      )
      .subscribe();
    // Respaldo por si Realtime se cae o el navegador suspende la conexion.
    const t = setInterval(() => loadCoachChat(), 60000);
    return () => {
      clearInterval(t);
      supabase.removeChannel(channel);
    };
  }, [open, athleteId, coachId, loadCoachChat]);

  const clearCoachChat = async () => {
    if (!athleteId || !coachId) return;
    if (!window.confirm(`¿Eliminar todos los mensajes con ${athleteName || "este atleta"}? No se puede deshacer.`)) return;
    setChatClearing(true);
    try {
      const { error } = await supabase.from("messages").delete().eq("athlete_id", athleteId).eq("coach_id", coachId);
      if (error) {
        console.error(error);
        notify?.(error.message || "No se pudo limpiar el chat");
        return;
      }
      setStore((prev) => (prev.id === String(athleteId) ? { ...prev, rows: NO_MESSAGES } : prev));
      notify?.("Chat eliminado");
    } finally {
      setChatClearing(false);
    }
  };

  const sendCoachChat = async () => {
    const body = chatDraft.trim();
    if (!body || !athleteId || !coachId || chatSending) return;
    const k = String(athleteId);
    setChatSending(true);
    setDraftFor(k, "");
    const optimistic = {
      id: `tmp-${Date.now()}`,
      athlete_id: athleteId,
      coach_id: coachId,
      sender_role: "coach",
      body,
      created_at: new Date().toISOString(),
      _pending: true,
    };
    setStore((prev) => ({ id: k, rows: [...(prev.id === k ? prev.rows : []), optimistic] }));
    try {
      const { error } = await supabase.from("messages").insert({
        athlete_id: athleteId,
        coach_id: coachId,
        sender_role: "coach",
        body,
      });
      if (error) {
        console.error(error);
        setStore((prev) => (prev.id === k ? { ...prev, rows: prev.rows.filter((m) => m.id !== optimistic.id) } : prev));
        setDraftFor(k, body);
        alert(`No se pudo enviar: ${error.message}`);
        return;
      }
      sendChatPushNotification({
        toUserId: athleteUserId,
        title: "Nuevo mensaje de tu coach",
        body,
        data: { type: "athlete_chat", athlete_id: athleteId },
        logLabel: "chat coach→atleta",
      })
        .then((r) => {
          if (r.sent || !PUSH_INACTIVE_REASONS.has(r.reason)) return;
          if (pushWarnedAthletesRef.current.has(k)) return;
          pushWarnedAthletesRef.current.add(k);
          notify?.(`${athleteName || "El atleta"} no tiene las notificaciones activas: verá el mensaje al abrir la app.`);
        })
        .catch(() => {});
      loadCoachChat();
    } finally {
      setChatSending(false);
    }
  };

  return {
    chatMessages,
    chatLoading: open && !loaded,
    chatDraft,
    hasAnyDraft: Object.values(drafts).some((d) => d.trim()),
    setChatDraft,
    chatSending,
    chatClearing,
    sendCoachChat,
    clearCoachChat,
  };
}
