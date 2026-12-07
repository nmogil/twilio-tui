import type { Tunnel } from "./tunnel";

const NGROK_API_URL = "http://127.0.0.1:4040/api/tunnels";

interface NgrokTunnelEntry {
  public_url: string;
  proto: string;
}

interface NgrokApiResponse {
  tunnels: NgrokTunnelEntry[];
}

export function createNgrokTunnel(): Tunnel {
  let proc: ReturnType<typeof Bun.spawn> | null = null;
  let currentUrl: string | null = null;
  const listeners: Record<string, Set<(...args: unknown[]) => void>> = {
    urlChanged: new Set(),
    error: new Set(),
    exit: new Set(),
  };

  const emit = (ev: string, ...args: unknown[]) => {
    for (const cb of listeners[ev] ?? []) {
      try {
        cb(...args);
      } catch {
        /* ignore */
      }
    }
  };

  async function pollForUrl(deadline: number): Promise<string> {
    while (Date.now() < deadline) {
      try {
        const resp = await fetch(NGROK_API_URL);
        if (resp.ok) {
          const data = (await resp.json()) as NgrokApiResponse;
          const https = data.tunnels.find((t) => t.proto === "https");
          if (https) return https.public_url;
        }
      } catch {
        // ngrok API not ready yet
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error("ngrok did not produce a public URL within 15s");
  }

  return {
    async start(localPort: number): Promise<string> {
      if (currentUrl) return currentUrl;

      const domain = process.env.TWILIO_TUI_NGROK_DOMAIN;
      const cmd = ["ngrok", "http", String(localPort)];
      if (domain) {
        cmd.splice(2, 0, `--domain=${domain}`);
      }

      try {
        proc = Bun.spawn({
          cmd,
          stdout: "pipe",
          stderr: "pipe",
        });
      } catch (err) {
        throw new Error(
          `failed to spawn ngrok (is it installed? brew install ngrok): ${(err as Error).message}`
        );
      }

      void proc.exited.then((code) => {
        proc = null;
        currentUrl = null;
        emit("exit", code);
      });

      const deadline = Date.now() + 15_000;
      try {
        currentUrl = await pollForUrl(deadline);
      } catch (err) {
        try {
          proc?.kill();
        } catch {
          /* ignore */
        }
        throw err;
      }

      emit("urlChanged", currentUrl);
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

    on(ev, cb): void {
      if (!listeners[ev]) listeners[ev] = new Set();
      listeners[ev].add(cb);
    },
  };
}
