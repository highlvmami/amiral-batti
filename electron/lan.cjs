// Aynı ağdaki (aynı Wi-Fi) oyuncuların tek lobide buluşması.
// Her exe kendi sunucusunu açar; sunucular UDP 41234'ten sürekli duyuru yapar ve birbirini duyar.
// Tüm uygulamalar aynı kuralla tek bir "lobi sunucusu" seçer (en küçük kimlik) ve pencerelerini
// oraya bağlar. Böylece herkes aynı "Çevrimiçi oyuncular" listesinde görünür ve davet gönderebilir.
const { execFile } = require("node:child_process");

/**
 * Lobi sunucusunu seçer: kendi sunucumuz ve duyulan sunucular arasından en küçük kimlik.
 * Herkes aynı kuralı uyguladığı için ağdaki tüm uygulamalar aynı sunucuda buluşur.
 */
function pickHost(self, peers) {
  const all = [self, ...peers].filter((s) => s && typeof s.id === "string");
  all.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return all[0] || null;
}

function hostUrl(h) {
  return h.local ? `http://localhost:${h.port}` : `http://${h.address}:${h.port}`;
}

const RULES = [
  { name: "AmiralBatti-TCP", protocol: "TCP", port: 3000 },
  { name: "AmiralBatti-UDP", protocol: "UDP", port: 41234 },
];

/** Windows güvenlik duvarında oyun kuralları var mı (yönetici gerektirmez). */
function firewallRulesExist() {
  return Promise.all(
    RULES.map(
      (r) =>
        new Promise((resolve) =>
          execFile("netsh", ["advfirewall", "firewall", "show", "rule", `name=${r.name}`], { windowsHide: true }, (err) => resolve(!err)),
        ),
    ),
  ).then((list) => list.every(Boolean));
}

/** Kuralları ekleyen PowerShell betiği (yönetici olarak çalıştırılır). Port bazlı olduğu için exe nerede çalışırsa çalışsın geçerli. */
function firewallScript() {
  return RULES.map(
    (r) =>
      `netsh advfirewall firewall delete rule name=${r.name} | Out-Null; ` +
      `netsh advfirewall firewall add rule name=${r.name} dir=in action=allow protocol=${r.protocol} localport=${r.port} profile=any | Out-Null`,
  ).join("; ");
}

/** Yönetici izni (UAC) isteyerek kuralları ekler. */
function addFirewallRules() {
  const inner = Buffer.from(firewallScript(), "utf16le").toString("base64");
  const outer = `Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-EncodedCommand','${inner}'`;
  return new Promise((resolve) =>
    execFile("powershell.exe", ["-NoProfile", "-Command", outer], { windowsHide: true }, () => resolve(firewallRulesExist())),
  );
}

module.exports = { pickHost, hostUrl, firewallRulesExist, firewallScript, addFirewallRules, RULES };
