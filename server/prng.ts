/**
 * Deterministic seeded PRNG (Mulberry32) so seed-based parameter and
 * scenario generation remain reproducible across runs.
 */
export class SeededRandom {
  private state: number;

  constructor(seed: number | null | undefined) {
    const normalized =
      typeof seed === "number" && Number.isFinite(seed)
        ? Math.trunc(seed) >>> 0
        : (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    this.state = normalized || 1;
  }

  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  uniform(low: number, high: number): number {
    return low + this.next() * (high - low);
  }

  randint(low: number, high: number): number {
    return Math.floor(this.uniform(low, high + 1));
  }

  choice<T>(items: readonly T[]): T {
    return items[Math.floor(this.next() * items.length)];
  }

  shuffle<T>(items: readonly T[]): T[] {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(this.next() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }
}
