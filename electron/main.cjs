// Masaüstü sürümü: oyun sunucusunu uygulamanın içinde başlatır ve arayüzü bir pencerede açar.
const { app, BrowserWindow, Menu, shell } = require("electron");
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

async function startServer() {
  // Aynı bilgisayarda ikinci pencere açılırsa çalışan sunucu kullanılır.
  if (!(await portFree(PORT))) return;
  process.env.PORT = String(PORT);
  process.env.STATIC_DIR = path.join(__dirname, "..", "dist", "client") + path.sep;
  require(path.join(__dirname, "..", "dist", "server", "server.cjs"));
}

let baseUrl = `http://localhost:${PORT}`;

function openWindow() {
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
  win.loadURL(baseUrl);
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

app.whenReady().then(async () => {
  const host = remoteHost();
  if (host) baseUrl = `http://${host}:${PORT}`;
  else await startServer();
  openWindow();
});

app.on("window-all-closed", () => app.quit());
