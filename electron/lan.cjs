// Aynı ağdaki oyuncuların tek lobide buluşması için: açılışta ağda çalışan bir oyun sunucusu
// aranır, varsa ona bağlanılır; yoksa bu bilgisayar sunucu olur. Böylece ağdaki herkes aynı
// "Çevrimiçi oyuncular" listesinde görünür ve birbirine davet gönderebilir.
const dgram = require("node:dgram");

const DISCOVERY_PORT = 41234;

/** Duyuru paketini okur; Amiral Battı'ya ait değilse null. */
function parseBeacon(text, address) {
  try {
    const b = JSON.parse(text);
    if (!b || b.app !== "amiral-batti" || typeof b.id !== "string" || typeof b.port !== "number") return null;
    return { id: b.id, address, port: b.port, host: String(b.host || ""), online: Number(b.online) || 0 };
  } catch {
    return null;
  }
}

/**
 * Bağlanılacak sunucuyu seçer: en kalabalık lobi, eşitlikte en küçük kimlik. Herkes aynı kuralı
 * kullandığı için iki sunucu aynı anda açılmış olsa bile yeni gelenler hep aynı lobiye gider.
 */
function pickHost(beacons) {
  const unique = new Map();
  for (const b of beacons) unique.set(b.id, b);
  const list = [...unique.values()];
  list.sort((a, b) => b.online - a.online || (a.id < b.id ? -1 : 1));
  return list[0] || null;
}

/** `ms` boyunca ağı dinler ve duyulan sunucuları döner. */
function listen(ms) {
  return new Promise((resolve) => {
    const heard = [];
    let socket;
    try {
      socket = dgram.createSocket({ type: "udp4", reuseAddr: true });
    } catch {
      resolve(heard);
      return;
    }
    const done = () => {
      try {
        socket.close();
      } catch {
        // zaten kapalı
      }
      resolve(heard);
    };
    socket.on("error", done);
    socket.on("message", (data, rinfo) => {
      const b = parseBeacon(data.toString(), rinfo.address);
      if (b) heard.push(b);
    });
    socket.bind(DISCOVERY_PORT, () => setTimeout(done, ms));
  });
}

module.exports = { parseBeacon, pickHost, listen, DISCOVERY_PORT };
