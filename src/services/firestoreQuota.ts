export function isFirestoreQuotaError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === "object" && err !== null && "message" in err
        ? String((err as { message: unknown }).message)
        : String(err);
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code: unknown }).code)
      : "";
  const lower = `${code} ${msg}`.toLowerCase();
  return (
    lower.includes("resource-exhausted") ||
    lower.includes("quota exceeded") ||
    lower.includes("quota metric") ||
    lower.includes("free daily") ||
    lower.includes("quota limit")
  );
}
