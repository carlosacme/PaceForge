/** Como Promise.all(items.map(fn)), pero con un máximo de `limit` a la vez. */
export async function mapLimit(items, limit, fn, { shouldStop = () => false } = {}) {
  const out = new Array(items.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < items.length && !shouldStop()) {
      const i = next;
      next += 1;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
  return out;
}
