type Release = () => void;

/** Counting semaphore with FIFO hand-off. */
export class Semaphore {
  private active = 0;
  private readonly waiters: Array<(release: Release) => void> = [];

  constructor(readonly max: number) {
    if (!Number.isInteger(max) || max < 1) throw new Error(`Semaphore max must be >= 1, got ${max}`);
  }

  get idle(): boolean {
    return this.active === 0 && this.waiters.length === 0;
  }

  acquire(): Promise<Release> {
    if (this.active < this.max) {
      this.active++;
      return Promise.resolve(this.makeRelease());
    }
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    const release = await this.acquire();
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private makeRelease(): Release {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.waiters.shift();
      // Hand the slot straight to the next waiter (active count unchanged).
      if (next) next(this.makeRelease());
      else this.active--;
    };
  }
}

/** One semaphore per key (e.g. per host); idle semaphores are dropped. */
export class KeyedLimiter {
  private readonly byKey = new Map<string, Semaphore>();

  constructor(private readonly maxPerKey: number) {}

  async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    let sem = this.byKey.get(key);
    if (!sem) {
      sem = new Semaphore(this.maxPerKey);
      this.byKey.set(key, sem);
    }
    try {
      return await sem.run(fn);
    } finally {
      if (sem.idle) this.byKey.delete(key);
    }
  }
}
