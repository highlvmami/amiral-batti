import { createSocket, type Socket } from "node:dgram";
import { hostname } from "node:os";

/** UDP port every game server announces itself on, so others on the same network can find it. */
export const DISCOVERY_PORT = 41234;
const ANNOUNCE_MS = 2000;
const STALE_MS = 7000;

export interface LanGame {
  address: string;
  port: number;
  host: string;
  online: number;
}

interface Beacon {
  app: "amiral-batti";
  id: string;
  port: number;
  host: string;
  online: number;
}

export function parseBeacon(text: string): Beacon | null {
  try {
    const b = JSON.parse(text) as Partial<Beacon>;
    if (b.app !== "amiral-batti" || typeof b.id !== "string" || typeof b.port !== "number") return null;
    return { app: b.app, id: b.id, port: b.port, host: String(b.host ?? "").slice(0, 40), online: Number(b.online) || 0 };
  } catch {
    return null;
  }
}

/** Announces this server on the LAN and keeps a list of the other servers it hears. */
export class Discovery {
  private socket: Socket | null = null;
  private peers = new Map<string, LanGame & { seen: number }>();

  constructor(
    private readonly id: string,
    private readonly port: number,
    private readonly online: () => number,
  ) {}

  start(): void {
    const socket = createSocket({ type: "udp4", reuseAddr: true });
    this.socket = socket;
    socket.on("error", () => this.stop());
    socket.on("message", (data, rinfo) => {
      const b = parseBeacon(data.toString());
      if (!b || b.id === this.id) return;
      this.peers.set(`${rinfo.address}:${b.port}`, { address: rinfo.address, port: b.port, host: b.host, online: b.online, seen: Date.now() });
    });
    socket.bind(DISCOVERY_PORT, () => {
      socket.setBroadcast(true);
      const announce = () => {
        const beacon: Beacon = { app: "amiral-batti", id: this.id, port: this.port, host: hostname(), online: this.online() };
        socket.send(JSON.stringify(beacon), DISCOVERY_PORT, "255.255.255.255", () => {});
      };
      announce();
      setInterval(announce, ANNOUNCE_MS).unref();
    });
    socket.unref();
  }

  stop(): void {
    this.socket?.close();
    this.socket = null;
  }

  list(): LanGame[] {
    const now = Date.now();
    const out: LanGame[] = [];
    for (const [k, p] of this.peers) {
      if (now - p.seen > STALE_MS) this.peers.delete(k);
      else out.push({ address: p.address, port: p.port, host: p.host, online: p.online });
    }
    return out;
  }
}
