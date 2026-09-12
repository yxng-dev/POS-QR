type RefreshOptions = {
  isVisible: () => boolean;
  connectedIntervalMs?: number;
  fallbackIntervalMs?: number;
  debounceMs?: number;
};

// Coalesce bursts, serialize reads, and retain a refresh requested during a read.
export function createLiveRefresh(load: () => Promise<void>, {
  isVisible, connectedIntervalMs = 60_000, fallbackIntervalMs = 10_000, debounceMs = 150,
}: RefreshOptions) {
  let disposed = false;
  let connected = false;
  let pending = false;
  let running: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let debounce: ReturnType<typeof setTimeout> | undefined;

  function pollLater() {
    clearTimeout(timer);
    if (disposed) return;
    timer = setTimeout(() => {
      if (isVisible()) void refresh();
      else pollLater();
    }, connected ? connectedIntervalMs : fallbackIntervalMs);
  }

  function refresh(): Promise<void> {
    if (disposed) return Promise.resolve();
    clearTimeout(debounce);
    debounce = undefined;
    clearTimeout(timer);
    pending = true;
    if (running) return running;
    running = Promise.resolve().then(async () => {
      while (pending && !disposed) {
        pending = false;
        // Loaders display their own errors. Keep the recovery timer alive even
        // if a transport throws instead of returning an error response.
        try { await load(); } catch { /* retry on the next event or poll */ }
      }
    }).finally(() => { running = null; pollLater(); });
    return running;
  }

  function schedule() {
    if (disposed || !isVisible() || debounce) return;
    // Leading fixed window avoids starvation during a continuous event stream.
    debounce = setTimeout(() => {
      debounce = undefined;
      if (isVisible()) void refresh();
    }, debounceMs);
  }

  return {
    refresh,
    schedule,
    setConnected(value: boolean) {
      if (connected === value) return;
      const reconnecting = value && !connected;
      connected = value;
      pollLater();
      if (reconnecting) schedule();
    },
    dispose() {
      disposed = true;
      pending = false;
      clearTimeout(timer);
      clearTimeout(debounce);
    },
  };
}
