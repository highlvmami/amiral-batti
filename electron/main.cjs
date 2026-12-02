// Masaüstü sürümü: oyun sunucusunu uygulamanın içinde başlatır ve arayüzü bir pencerede açar.
const { app, BrowserWindow, Menu, shell } = require("electron");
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

/** Ağda çalışan bir oyun varsa onun adresini, yoksa null döner. */
async function findLanGame() {
  if (!(await portFree(PORT))) return null; // bu bilgisayarda zaten açık: localhost'a bağlan
  const heard = await lan.listen(2500 + Math.floor(Math.random() * 1000));
  const host = lan.pickHost(heard);
  return host ? `http://${host.address}:${host.port}` : null;
}

/** Bağlanılacak yeri seçer: ağdaki oyun, yoksa kendi sunucumuz. */
async function chooseServer() {
  const remote = remoteHost();
  if (remote) return `http://${remote}:${PORT}`;
  const found = await findLanGame();
  if (found) return found;
  await startServer();
  return `http://localhost:${PORT}`;
}

async function reachable(url) {
  try {
    const res = await fetch(`${url}/api/info`, { signal: AbortSignal.timeout(2500) });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Başka bilgisayardaki sunucuya bağlıyken o bilgisayar oyunu kapatırsa yeni bir sunucu seçilir
 * (gerekirse bu bilgisayar sunucu olur) ve pencereler oraya yeniden bağlanır.
 */
function watchServer() {
  let misses = 0;
  setInterval(async () => {
    if (ownServer || remoteHost()) return;
    if (await reachable(baseUrl)) {
      misses = 0;
      return;
    }
    if (++misses < 2) return;
    misses = 0;
    baseUrl = await chooseServer();
    for (const w of BrowserWindow.getAllWindows()) w.loadURL(baseUrl);
  }, 4000).unref();
}

/** Güncelleme penceresi kapanırken uygulamanın kapanmasını önler. */
let updating = false;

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

/**
 * Açılışta sürüm kontrolü. Yeni sürüm varsa küçük bir pencerede ilerlemeyi gösterip indirir,
 * exe'yi değiştirir ve yeni sürümü başlatır. Herhangi bir hata olursa oyun normal açılır.
 * Yalnızca paketlenmiş (taşınabilir) exe'de çalışır.
 */
async function checkForUpdate() {
  const exePath = process.env.PORTABLE_EXECUTABLE_FILE;
  if (!app.isPackaged || !exePath) return false;
  const logDir = path.join(app.getPath("userData"), "logs");
  updater.cleanupOld(exePath);
  // AB_TEST_VERSION yalnızca CI'daki güncelleme testinde eski bir sürümü taklit etmek için kullanılır.
  const current = process.env.AB_TEST_VERSION || app.getVersion();
  const latest = await updater.latestRelease();
  updater.logLine(logDir, `kontrol: bu sürüm ${current}, son sürüm ${latest ? latest.version : "alınamadı"}`);
  if (!latest || !updater.isNewer(current, latest.version)) return false;
  updater.logLine(logDir, `${current} -> ${latest.version} indiriliyor`);
  updating = true;

  const win = new BrowserWindow({
    width: 420,
    height: 170,
    resizable: false,
    title: "Amiral Battı güncelleniyor",
    autoHideMenuBar: true,
    icon: path.join(__dirname, "..", "build", "icon.png"),
  });
  const show = (pct) =>
    win.loadURL(
      "data:text/html;charset=utf-8," +
        encodeURIComponent(
          `<body style="font-family:Segoe UI,sans-serif;background:#e8efee;color:#123;padding:18px">` +
            `<b>Yeni sürüm bulundu: v${latest.version}</b><p>Güncelleniyor… %${pct}</p>` +
            `<div style="height:10px;background:#cfdcdc;border-radius:5px"><div style="height:10px;width:${pct}%;background:#0e7c86;border-radius:5px"></div></div></body>`,
        ),
    );
  show(0);
  try {
    const dest = path.join(path.dirname(exePath), `AmiralBatti-${latest.version}.exe`);
    let last = -1;
    await updater.download(latest.url, dest, (p) => {
      const pct = Math.floor(p * 100);
      if (pct >= last + 5) {
        last = pct;
        show(pct);
      }
    });
    updater.logLine(logDir, `${latest.version} indirildi, uygulama kapanınca kurulacak`);
    const logFile = path.join(logDir, "guncelleme.log");
    const launcher = updater.launcherScript(updater.swapScript(exePath, dest, logFile));
    const code = await new Promise((resolve) => {
      const child = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", updater.encodePowerShell(launcher)], {
        stdio: "ignore",
        windowsHide: true,
      });
      child.on("error", () => resolve(-1));
      child.on("exit", (c) => resolve(c));
    });
    if (code !== 0) throw new Error(`değiştirme betiği başlatılamadı (${code})`);
    app.exit(0);
    return true;
  } catch (err) {
    updater.logLine(logDir, `güncelleme başarısız: ${err && err.message}`);
    win.destroy();
    return false;
  }
}

app.whenReady().then(async () => {
  if (await checkForUpdate()) return;
  const win = openWindow(LOADING_PAGE);
  baseUrl = await chooseServer();
  win.loadURL(baseUrl);
  watchServer();
  updating = false;
});

app.on("window-all-closed", () => {
  if (!updating) app.quit();
});
