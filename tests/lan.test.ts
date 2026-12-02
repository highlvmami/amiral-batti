import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const lan = require("../electron/lan.cjs");

describe("Ağdaki oyunu seçme", () => {
  it("duyuruyu okur, başka paketleri yok sayar", () => {
    const b = lan.parseBeacon(JSON.stringify({ app: "amiral-batti", id: "a1", port: 3000, host: "PC", online: 2 }), "192.168.1.5");
    expect(b).toEqual({ id: "a1", address: "192.168.1.5", port: 3000, host: "PC", online: 2 });
    expect(lan.parseBeacon("selam", "1.1.1.1")).toBeNull();
  });

  it("en kalabalık lobiyi, eşitlikte en küçük kimliği seçer", () => {
    const pick = lan.pickHost([
      { id: "b", address: "10.0.0.2", port: 3000, host: "B", online: 1 },
      { id: "a", address: "10.0.0.1", port: 3000, host: "A", online: 1 },
      { id: "c", address: "10.0.0.3", port: 3000, host: "C", online: 3 },
    ]);
    expect(pick.id).toBe("c");
    expect(lan.pickHost([
      { id: "b", address: "x", port: 3000, host: "B", online: 0 },
      { id: "a", address: "y", port: 3000, host: "A", online: 0 },
    ]).id).toBe("a");
    expect(lan.pickHost([])).toBeNull();
  });

  it("ağda duyuru yapan sunucuyu duyar", async () => {
    const dgram = await import("node:dgram");
    const sender = dgram.createSocket({ type: "udp4", reuseAddr: true });
    const listening = lan.listen(800);
    await new Promise((r) => setTimeout(r, 200));
    const msg = JSON.stringify({ app: "amiral-batti", id: "z", port: 3000, host: "T", online: 0 });
    await new Promise((r) => sender.send(msg, lan.DISCOVERY_PORT, "127.0.0.1", r));
    sender.close();
    const heard = await listening;
    expect(heard.map((h: { id: string }) => h.id)).toContain("z");
  });
});
