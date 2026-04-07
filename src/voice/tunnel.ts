// Spawns `cloudflared tunnel --url http://localhost:<port>` and parses
// the public URL out of stderr (cloudflared writes its logs to stderr).
// On the free tier the URL rotates every session.

type TunnelEvent = "urlChanged" | "error" | "exit";
type Listener = (...args: unknown[]) => void;

export interface Tunnel {
  start(localPort: number): Promise<string>;
  stop(): Promise<void>;
  url(): string | null;
  on(ev: TunnelEvent, cb: Listener): void;
}

const URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;

export function createCloudflaredTunnel(): Tunnel {
  let proc: ReturnType<typeof Bun.spawn> | null = null;
  let currentUrl: string | null = null;
  const listeners: Record<TunnelEvent, Set<Listener>> = {
    urlChanged: new Set(),
    error: new Set(),
    exit: new Set(),
  };

  const emit = (ev: TunnelEvent, ...args: unknown[]) => {
    for (const cb of listeners[ev]) {
      try {
        cb(...args);
      } catch {
        /* ignore */
      }
    }
  };

  const drainStderr = async () => {
    if (!proc || !proc.stderr) return;
    const stream = proc.stderr as ReadableStream<Uint8Array>;
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        const text = decoder.decode(value, { stream: true });
        const m = text.match(URL_RE);
        if (m) {
          const next = m[0];
          if (next !== currentUrl) {
            currentUrl = next;
            emit("urlChanged", next);
          }
        }
      }
    } catch (err) {
      emit("error", err);
    } finally {
      try {
        reader.releaseLock();
      } catch {
        /* ignore */
      }
    }
  };

  return {
    async start(localPort: number): Promise<string> {
      if (currentUrl) return currentUrl;
      try {
        proc = Bun.spawn({
          cmd: [
            "cloudflared",
            "tunnel",
            "--no-autoupdate",
            "--url",
            `http://localhost:${localPort}`,
          ],
          stdout: "pipe",
          stderr: "pipe",
        });
      } catch (err) {
        throw new Error(
          `failed to spawn cloudflared (is it installed? brew install cloudflared): ${(err as Error).message}`
        );
      }

      void drainStderr();
      void proc.exited.then((code) => {
        proc = null;
        currentUrl = null;
        emit("exit", code);
      });

      // Wait up to 30s for the URL to appear in stderr.
      const deadline = Date.now() + 30_000;
      while (!currentUrl && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 100));
      }
      if (!currentUrl) {
        try {
          proc?.kill();
        } catch {
          /* ignore */
        }
        throw new Error(
          "cloudflared did not produce a public URL within 30s"
        );
      }
      return currentUrl;
    },
    async stop(): Promise<void> {
      const p = proc;
      proc = null;
      currentUrl = null;
      try {
        p?.kill();
      } catch {
        /* ignore */
      }
      if (p) {
        await p.exited.catch(() => {});
      }
    },
    url(): string | null {
      return currentUrl;
    },
    on(ev: TunnelEvent, cb: Listener): void {
      listeners[ev].add(cb);
    },
  };
}
