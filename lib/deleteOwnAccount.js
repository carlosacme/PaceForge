/**
 * Borrado de cuenta. La revocación OAuth ocurre ANTES del RPC
 * delete_own_account. Ese RPC es SQL y no puede llamar a intervals.icu;
 * si la revocación falla, no se llama y la fila local sigue en
 * pending_revocation para un reintento.
 */
export async function deleteOwnAccountFlow({ prepare, rpc, remember, signOut }) {
  const prep = await prepare();
  if (!prep?.ok) {
    throw new Error(prep?.error || "No se pudo revocar el permiso de intervals.icu. La cuenta no se borró.");
  }
  const { data, error: rpcError } = await rpc();
  if (rpcError) throw rpcError;
  if (data && data.ok === false) {
    throw new Error(data.error || "No se pudo eliminar la cuenta");
  }
  remember?.();
  const signedOut = await signOut();
  if (signedOut?.error) {
    console.warn("[delete-account] signOut:", signedOut.error);
  }
  return { ok: true };
}
