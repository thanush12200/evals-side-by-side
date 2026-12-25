/** The time, and a way to wait. Tests bring their own. */
export interface Clock {
  /** Milliseconds, only useful for measuring how long something took. */
  now(): number;
  date(): Date;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
}

/** Raised instead of making a call once a service has no allowance left for the day. */
export class Closed extends Error {}

/** Spaces out the calls to one allowance, and remembers when it is used up for the day. */
export class Gate {
  /** Why no more calls will be made today. */
  closed?: string;
  /** Time spent waiting, so that it can be left out of how long the answers took. */
  waitedMs = 0;
  private nextAt = -Infinity;

  constructor(
    private readonly perMinute: number,
    private readonly clock: Clock,
  ) {}

  /** Wait for the next turn. */
  async pass(signal: AbortSignal): Promise<void> {
    if (this.closed) throw new Closed(this.closed);
    const now = this.clock.now();
    const turn = Math.max(now, this.nextAt);
    this.nextAt = turn + 60_000 / this.perMinute;
    if (turn > now) await this.wait(turn - now, signal);
  }

  async wait(ms: number, signal: AbortSignal): Promise<void> {
    const before = this.clock.now();
    await this.clock.sleep(ms, signal);
    this.waitedMs += this.clock.now() - before;
  }
}
