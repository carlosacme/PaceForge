-- Comentario del coach sobre un entreno YA EJECUTADO (lo ve el atleta en su
-- registro). Solo ADD COLUMN IF NOT EXISTS: no toca filas existentes.
BEGIN;

ALTER TABLE public.workouts
  ADD COLUMN IF NOT EXISTS coach_feedback text,
  ADD COLUMN IF NOT EXISTS coach_feedback_at timestamptz;

COMMENT ON COLUMN public.workouts.coach_feedback IS
  'Comentario del coach sobre la ejecución del entreno. NULL = sin comentario.';
COMMENT ON COLUMN public.workouts.coach_feedback_at IS
  'Última vez que el coach guardó coach_feedback.';

NOTIFY pgrst, 'reload schema';

COMMIT;
