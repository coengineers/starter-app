// While joining, the stored hash carries the claim's expiry and a unique request id.
// Only a completed join sets used_at.
export function availableHash(stored: string) {
  const [hash, until] = stored.split(":");
  return !until || Number(until) <= Date.now() ? hash : null;
}
