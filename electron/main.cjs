// Masaüstü sürümü: oyun sunucusunu uygulamanın içinde başlatır ve arayüzü bir pencerede açar.
const { app, BrowserWindow, Menu, shell, dialog } = require("electron");
const fs = require("node:fs");
const { spawn } = require("node:child_process");
const updater = require("./updater.cjs");
const lan = require("./lan.cjs");
const net = require("node:net");
const path = require("node:path");

const PORT = Number(process.env.PORT || 3000);

// "--sunucu 192.168.1.5" ile başka bilgisayardaki oyuna bağlanılır (ağ üzerinden insana karşı).
function remoteHost() {
  const i = process.argv.indexOf("--sunucu");
  return i > 0 ? process.argv[i + 1] : null;
}

function portFree(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => resolve(false));
    probe.once("listening", () => probe.close(() => resolve(true)));
    probe.listen(port, "0.0.0.0");
  });
}

let ownServer = false;
process.env.LAN_DISCOVERY = "1";

async function startServer() {
  if (ownServer) return;
  // Güncellemeden sonra eski sürüm portu bırakana kadar bekle.
  if (process.argv.includes("--guncellendi")) {
    for (let i = 0; i < 20 && !(await portFree(PORT)); i++) await new Promise((r) => setTimeout(r, 500));
  }
  // Aynı bilgisayarda ikinci pencere açılırsa çalışan sunucu kullanılır.
  if (!(await portFree(PORT))) return;
  process.env.PORT = String(PORT);
  process.env.APP_VERSION = app.getVersion();
  process.env.STATIC_DIR = path.join(__dirname, "..", "dist", "client") + path.sep;
  require(path.join(__dirname, "..", "dist", "server", "server.cjs"));
  ownServer = true;
}

const LOCAL = `http://localhost:${PORT}`;

async function getJson(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** Pencere bir maçın içindeyse (oda ekranı açık) onu başka sunucuya taşımayız. */
async function inMatch(win) {
  try {
    return await win.webContents.executeJavaScript(`(() => { const r = document.getElementById("screen-room"); return !!r && !r.hidden; })()`);
  } catch {
    return false;
  }
}

async function playerName(win) {
  try {
    return (await win.webContents.executeJavaScript(`localStorage.getItem("ab-name") || ""`)) || "";
  } catch {
    return "";
  }
}

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

/**
 * Birkaç saniyede bir: bu bilgisayardaki sunucudan kendi kimliğini ve ağda duyulan sunucuları
 * alır, lobi sunucusunu seçer ve maçta olmayan pencereleri oraya taşır. Lobi sunucusu kapanırsa
 * listeden düşer ve herkes bir sonrakinde buluşur.
 */
function followLobby() {
  setInterval(async () => {
    if (remoteHost()) return;
    const info = await getJson(`${LOCAL}/api/info`);
    if (!info || !info.serverId) return;
    const peers = (await getJson(`${LOCAL}/api/lan`)) || [];
    const host = lan.pickHost({ id: info.serverId, local: true, port: PORT }, peers);
    if (!host) return;
    const target = lan.hostUrl(host);
    baseUrl = target;
    for (const win of BrowserWindow.getAllWindows()) {
      const current = originOf(win.webContents.getURL());
      if (current === originOf(target) || !current.startsWith("http")) continue;
      // Bağlı olduğumuz sunucu hâlâ ayaktaysa ve maçtaysak bekle.
      if ((await getJson(`${current}/api/info`)) && (await inMatch(win))) continue;
      const name = await playerName(win);
      win.loadURL(name ? `${target}/?isim=${encodeURIComponent(name)}` : target);
    }
  }, 3000).unref();
}

/** İlk açılışta Windows güvenlik duvarına ağ oyunu için izin ister (bir kez, "Bir daha sorma" ile). */
async function ensureFirewall(win) {
  if (process.platform !== "win32" || !app.isPackaged || process.env.AB_TEST_VERSION) return;
  const flag = path.join(app.getPath("userData"), "guvenlik-duvari-sorma");
  if (fs.existsSync(flag) || (await lan.firewallRulesExist())) return;
  const r = await dialog.showMessageBox(win, {
    type: "question",
    title: "Ağ üzerinden oyun",
    message: "Aynı Wi-Fi'daki oyuncuların seni görebilmesi için Windows güvenlik duvarına izin verilsin mi?",
    detail: "Yönetici izni istenecek. Yalnızca oyunun portları açılır (TCP 3000, UDP 41234).",
    buttons: ["İzin ver", "Şimdi değil"],
    defaultId: 0,
    cancelId: 1,
    checkboxLabel: "Bir daha sorma",
  });
  if (r.checkboxChecked) {
    try {
      fs.mkdirSync(path.dirname(flag), { recursive: true });
      fs.writeFileSync(flag, "1");
    } catch {
      // önemli değil
    }
  }
  if (r.response === 0) await lan.addFirewallRules();
}


let baseUrl = `http://localhost:${PORT}`;

const LOADING_PAGE =
  "data:text/html;charset=utf-8," +
  encodeURIComponent(
    `<body style="font-family:Segoe UI,sans-serif;background:#e8efee;color:#0e4f56;display:grid;place-items:center;height:100vh;margin:0">` +
      `<div style="text-align:center"><h2>Amiral Battı</h2><p>Aynı ağdaki oyuncular aranıyor…</p></div></body>`,
  );

function openWindow(url = baseUrl) {
  const win = new BrowserWindow({
    width: 1320,
    height: 900,
    minWidth: 760,
    minHeight: 600,
    title: "Amiral Battı",
    backgroundColor: "#e8efee",
    autoHideMenuBar: true,
    icon: path.join(__dirname, "..", "build", "icon.png"),
  });
  win.loadURL(url);
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
  return win;
}

Menu.setApplicationMenu(
  Menu.buildFromTemplate([
    {
      label: "Oyun",
      submenu: [
        { label: "Yeni oyuncu penceresi", accelerator: "CmdOrCtrl+N", click: () => openWindow() },
        { type: "separator" },
        { role: "reload", label: "Yenile" },
        { role: "togglefullscreen", label: "Tam ekran" },
        { type: "separator" },
        { role: "quit", label: "Çıkış" },
      ],
    },
  ]),
);

/** İndirilmiş ve kapanışta kurulacak yeni sürüm. */
let pendingUpdate = null;

function setTitles(suffix) {
  for (const w of BrowserWindow.getAllWindows()) w.setTitle(suffix ? `Amiral Battı · ${suffix}` : "Amiral Battı");
}

/**
 * Açılışta sürüm kontrolü. Oyun beklemeden açılır; yeni sürüm varsa arka planda indirilir
 * (ilerleme pencere başlığında görünür) ve oyun kapatılınca kurulur. Bir sonraki açılış yeni
 * sürümle olur. Hata olursa sessizce vazgeçilir. Yalnızca paketlenmiş (taşınabilir) exe'de çalışır.
 */
async function checkForUpdate() {
  const exePath = process.env.PORTABLE_EXECUTABLE_FILE;
  if (!app.isPackaged || !exePath) return;
  const logDir = path.join(app.getPath("userData"), "logs");
  updater.cleanupOld(exePath);
  // AB_TEST_VERSION yalnızca CI'daki güncelleme testinde eski bir sürümü taklit etmek için kullanılır.
  const current = process.env.AB_TEST_VERSION || app.getVersion();
  const latest = await updater.latestRelease();
  updater.logLine(logDir, `kontrol: bu sürüm ${current}, son sürüm ${latest ? latest.version : "alınamadı"}`);
  if (!latest || !updater.isNewer(current, latest.version)) return;
  updater.logLine(logDir, `${current} -> ${latest.version} arka planda indiriliyor`);
  try {
    const dest = path.join(path.dirname(exePath), `AmiralBatti-${latest.version}.exe`);
    let last = -1;
    await updater.download(latest.url, dest, (p) => {
      const pct = Math.floor(p * 100);
      if (pct >= last + 5) {
        last = pct;
        setTitles(`v${latest.version} indiriliyor %${pct}`);
      }
    });
    pendingUpdate = { exePath, dest, version: latest.version, logFile: path.join(logDir, "guncelleme.log") };
    setTitles(`v${latest.version} hazır, oyunu kapatınca kurulacak`);
    updater.logLine(logDir, `${latest.version} indirildi, uygulama kapanınca kurulacak`);
  } catch (err) {
    setTitles("");
    updater.logLine(logDir, `güncelleme başarısız: ${err && err.message}`);
  }
}

/** Kapanışta indirilmiş sürümü kurar: değiştirme betiği uygulama kapandıktan sonra exe'yi değiştirir. */
function applyPendingUpdate() {
  if (!pendingUpdate) return;
  const { exePath, dest, logFile } = pendingUpdate;
  pendingUpdate = null;
  try {
    const launcher = updater.launcherScript(updater.swapScript(exePath, dest, logFile, false));
    require("node:child_process").execFileSync(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", updater.encodePowerShell(launcher)],
      { windowsHide: true, stdio: "ignore", timeout: 15000 },
    );
  } catch (err) {
    updater.logLine(path.dirname(logFile), `kurulum başlatılamadı: ${err && err.message}`);
  }
}

app.on("will-quit", applyPendingUpdate);

app.whenReady().then(async () => {
  const remote = remoteHost();
  if (remote) baseUrl = `http://${remote}:${PORT}`;
  else await startServer();
  const win = openWindow(LOADING_PAGE);
  win.loadURL(baseUrl);
  followLobby();
  ensureFirewall(win);
  checkForUpdate();
});

app.on("window-all-closed", () => app.quit());
