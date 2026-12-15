-- Estado de envío al reloj POR ENTRENO (hasta ahora solo existía
-- device_connections.last_push_at, por conexión).
--   watch_pushed_at   último envío aceptado por intervals.icu
--   watch_pushed_sig  firma de lo enviado (fecha + título + estructura,
--                     src/lib/watchSync.js). Si la fila cambia después,
--                     la firma ya no coincide y la UI lo marca "por enviar".
-- Solo ADD COLUMN IF NOT EXISTS: no toca filas existentes.

BEGIN;

ALTER TABLE public.workouts
  ADD COLUMN IF NOT EXISTS watch_pushed_at timestamptz,
  ADD COLUMN IF NOT EXISTS watch_pushed_sig text;

COMMENT ON COLUMN public.workouts.watch_pushed_at IS
  'Último envío de este workout a intervals.icu aceptado (bulk upsert). NULL = nunca enviado.';
COMMENT ON COLUMN public.workouts.watch_pushed_sig IS
  'Firma (watchSync.js) de fecha+título+estructura en ese envío. Distinta a la actual = editado tras enviarse.';

NOTIFY pgrst, 'reload schema';

COMMIT;
