export function pct(x: number | undefined): string {
  return x === undefined ? "–" : `${Math.round(x * 100)}%`;
}

export function ms(x: number | undefined): string {
  if (x === undefined) return "–";
  return x < 1000 ? `${Math.round(x)} ms` : `${(x / 1000).toFixed(1)} s`;
}

export function usd(x: number | undefined): string {
  if (x === undefined) return "–";
  if (x === 0) return "$0";
  if (x < 0.01) return `$${x.toFixed(4)}`;
  return `$${x.toFixed(2)}`;
}

/** The size of one file, or of the smallest and the largest of several. A number stays on one line with its unit. */
export function gb(...bytes: number[]): string {
  const sizes = [Math.min(...bytes), Math.max(...bytes)].map((n) => (n / 1e9).toFixed(1));
  return `${[...new Set(sizes)].join(" to ")}\u00a0GB`;
}

/** "1 case", "40 cases". */
export function count(n: number, thing: string): string {
  return `${n} ${thing}${n === 1 ? "" : "s"}`;
}
