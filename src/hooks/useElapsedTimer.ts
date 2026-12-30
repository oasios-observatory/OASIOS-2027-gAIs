import { useEffect, useState } from "react";

/**
 * Formats an elapsed duration in seconds cleanly for in-button timers.
 * Examples: 0 -> "0s", 42 -> "42s", 75 -> "1m 15s"
 */
export function formatElapsedSeconds(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  if (whole < 60) return `${whole}s`;
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

/**
 * Tracks elapsed seconds while `active` is true, resetting to 0 whenever
 * `active` turns false (or when `resetKey` changes).
 */
export function useElapsedTimer(active: boolean, resetKey?: string | null): number {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!active) {
      setElapsedSec(0);
      return;
    }
    const startedAt = Date.now();
    setElapsedSec(0);
    const id = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [active, resetKey]);

  return elapsedSec;
}
