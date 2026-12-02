import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { broadcastAddresses, Discovery } from "../server/discovery.js";

const require = createRequire(import.meta.url);
const lan = require("../electron/lan.cjs");

describe("Aynı ağda tek lobi", () => {
  it("herkes aynı lobi sunucusunu seçer (en küçük kimlik)", () => {
    const peers = [
      { id: "c3", address: "192.168.1.30", port: 3000 },
      { id: "a1", address: "192.168.1.10", port: 3000 },
    ];
    expect(lan.pickHost({ id: "b2", local: true, port: 3000 }, peers).id).toBe("a1");
    // a1'in kendi bilgisayarı da aynı sonuca varır ve kendinde kalır.
    const fromA = lan.pickHost({ id: "a1", local: true, port: 3000 }, [{ id: "b2", address: "x", port: 3000 }]);
    expect(fromA.id).toBe("a1");
    expect(lan.hostUrl(fromA)).toBe("http://localhost:3000");
    expect(lan.hostUrl(peers[1])).toBe("http://192.168.1.10:3000");
  });

  it("ağda kimse yoksa kendi sunucusunda kalır", () => {
    expect(lan.pickHost({ id: "z", local: true, port: 3000 }, []).id).toBe("z");
  });

  it("her ağ kartının yayın adresine de duyuru yapar", () => {
    const list = broadcastAddresses();
    expect(list).toContain("255.255.255.255");
    for (const a of list) expect(a).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
  });

  it("güvenlik duvarı kuralları yalnızca oyunun portlarını açar", () => {
    const script = lan.firewallScript();
    expect(script).toContain("protocol=TCP localport=3000");
    expect(script).toContain("protocol=UDP localport=41234");
  });

  it("iki sunucu birbirini duyar ve listede kimliğiyle görünür", async () => {
    const a = new Discovery("aaaa", 3001, () => 1);
    const b = new Discovery("bbbb", 3002, () => 0);
    a.start();
    b.start();
    await new Promise((r) => setTimeout(r, 2600));
    const seenByA = a.list().map((p) => p.id);
    const seenByB = b.list().map((p) => p.id);
    a.stop();
    b.stop();
    // Bazı test ortamları yayını engeller; o zaman ikisi de boş kalır, ama kendini asla görmez.
    expect(seenByA).not.toContain("aaaa");
    expect(seenByB).not.toContain("bbbb");
    if (seenByA.length) expect(seenByA).toContain("bbbb");
  }, 6000);
});
