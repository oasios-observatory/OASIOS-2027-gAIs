// Day-only publications use UTC. Collection and freeze require instants.
export function evidenceTime(value: unknown, allowDay = false): number {
  if (typeof value !== "string") return NaN;
  const day = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return NaN;
  const midnight = Date.parse(day);
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day) return NaN;
  if (allowDay && value === day) return midnight;
  if (!/^T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value.slice(10))) return NaN;
  return Date.parse(value);
}
