// Otomatik güncelleme: açılışta GitHub'daki son sürüme bakar, yeniyse indirip exe'yi değiştirir ve yeniden başlatır.
const fs = require("node:fs");
const path = require("node:path");

const REPO = "highlvmami/amiral-batti";
const ASSET = "AmiralBatti.exe";

/** "v1.2.0" > "1.1.9" gibi sürüm karşılaştırması. b, a'dan yeniyse true. */
function isNewer(current, latest) {
  const parse = (v) => String(v).replace(/^v/i, "").split(/[.-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0);
  const a = parse(current);
  const b = parse(latest);
  for (let i = 0; i < 3; i++) {
    if (b[i] !== a[i]) return b[i] > a[i];
  }
  return false;
}

/** Son sürümün etiketi ve exe indirme adresi; yoksa null. */
async function latestRelease(fetchImpl = fetch, timeoutMs = 5000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { accept: "application/vnd.github+json", "user-agent": "AmiralBatti-updater" },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const rel = await res.json();
    const asset = (rel.assets || []).find((a) => a.name === ASSET);
    if (!rel.tag_name || !asset) return null;
    return { version: rel.tag_name.replace(/^v/i, ""), url: asset.browser_download_url, size: asset.size };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Dosyayı indirir; onProgress(0..1) ile ilerleme bildirir. */
async function download(url, dest, onProgress = () => {}, fetchImpl = fetch) {
  const res = await fetchImpl(url, { headers: { "user-agent": "AmiralBatti-updater" } });
  if (!res.ok || !res.body) throw new Error(`İndirme başarısız: ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 0;
  const tmp = `${dest}.part`;
  const out = fs.createWriteStream(tmp);
  let got = 0;
  for await (const chunk of res.body) {
    got += chunk.length;
    if (!out.write(chunk)) await new Promise((r) => out.once("drain", r));
    if (total) onProgress(got / total);
  }
  await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
  if (total && got !== total) throw new Error("İndirme yarım kaldı.");
  fs.renameSync(tmp, dest);
}

/**
 * Çalışan exe'yi yenisiyle değiştirir. Windows çalışan exe'nin silinmesine izin vermez ama
 * yeniden adlandırılmasına izin verir: eskisi ".old" olur, yenisi aynı ada taşınır.
 * Node'un dosya işlemleri Unicode yolları (ör. "Masaüstü", "Ödevler") sorunsuz kullanır.
 */
function swapExe(exePath, newFile) {
  const old = `${exePath}.old`;
  fs.rmSync(old, { force: true });
  fs.renameSync(exePath, old);
  try {
    fs.renameSync(newFile, exePath);
  } catch (err) {
    fs.renameSync(old, exePath); // geri al
    throw err;
  }
  return old;
}

/** Önceki güncellemelerden kalan dosyaları siler: ".old" ve yarım kalmış "AmiralBatti-x.y.z.exe(.part)". */
function cleanupOld(exePath) {
  const dir = path.dirname(exePath);
  const self = path.basename(exePath).toLowerCase();
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    const leftover = name === `${path.basename(exePath)}.old` || /^AmiralBatti-\d+\.\d+\.\d+\.exe(\.part)?$/i.test(name);
    if (!leftover || name.toLowerCase() === self) continue;
    try {
      fs.rmSync(path.join(dir, name), { force: true });
    } catch {
      // Kilitliyse bir sonraki açılışta silinir.
    }
  }
}

/** PowerShell için tek tırnaklı dize (içindeki ' iki kez yazılır). */
function psQuote(text) {
  return `'${String(text).replace(/'/g, "''")}'`;
}

/**
 * Taşınabilir exe çalışırken kilitli kalır, kendi dosyasını değiştiremez. Bu yüzden değişimi
 * uygulama kapandıktan sonra küçük bir PowerShell betiği yapar: exe serbest kalana kadar dener,
 * yeni dosyayı yerine taşır ve oyunu yeniden açar. Betik -EncodedCommand (UTF-16) ile verilir,
 * böylece Türkçe karakterli yollar kod sayfasına takılmaz.
 */
function swapScript(target, newFile, logFile, relaunch = true) {
  return [
    "$ErrorActionPreference = 'Stop'",
    `$target = ${psQuote(target)}`,
    `$new = ${psQuote(newFile)}`,
    `$log = ${psQuote(logFile)}`,
    "function Log($t) { [IO.File]::AppendAllText($log, (Get-Date).ToUniversalTime().ToString('o') + ' ' + $t + [Environment]::NewLine, [Text.Encoding]::UTF8) }",
    "Log 'değiştirme betiği başladı'",
    "$done = $false",
    "for ($i = 0; $i -lt 90 -and -not $done; $i++) {",
    "  try { Move-Item -LiteralPath $new -Destination $target -Force; $done = $true } catch { Start-Sleep -Milliseconds 700 }",
    "}",
    relaunch
      ? "if ($done) { Log 'yeni sürüm kuruldu, yeniden başlatılıyor'; Start-Process -FilePath $target -ArgumentList '--guncellendi' }"
      : "if ($done) { Log 'yeni sürüm kuruldu, bir sonraki açılışta kullanılacak' }",
    relaunch
      ? "else { Log 'güncelleme başarısız: exe serbest kalmadı'; Start-Process -FilePath $target }"
      : "else { Log 'güncelleme başarısız: exe serbest kalmadı' }",
  ].join("\n");
}

function encodePowerShell(script) {
  return Buffer.from(script, "utf16le").toString("base64");
}

/**
 * Değiştirme betiğini uygulamanın süreç ağacının dışında başlatan kısa betik. Taşınabilir exe
 * uygulamayı bir iş nesnesi (job object) içinde çalıştırabilir; uygulama kapanınca içindeki her
 * süreç de kapanır. Win32_Process.Create ile açılan süreç bu nesnenin dışında kalır.
 */
function launcherScript(swap) {
  const cmd = `powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -EncodedCommand ${encodePowerShell(swap)}`;
  return [
    "$ErrorActionPreference = 'Stop'",
    `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = ${psQuote(cmd)} }`,
    "if ($r.ReturnValue -ne 0) { exit 1 }",
  ].join("\n");
}

function logLine(dir, text) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, "guncelleme.log"), `${new Date().toISOString()} ${text}\n`, "utf-8");
  } catch {
    // Günlük yazılamazsa güncellemeyi engellemesin.
  }
}

module.exports = { isNewer, latestRelease, download, swapExe, swapScript, launcherScript, encodePowerShell, psQuote, cleanupOld, logLine, REPO, ASSET };
