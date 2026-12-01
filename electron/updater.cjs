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

/** Önceki güncellemeden kalan ".old" dosyasını siler (artık kilitli değil). */
function cleanupOld(exePath) {
  try {
    fs.rmSync(`${exePath}.old`, { force: true });
  } catch {
    // Eski süreç hâlâ kapanıyor olabilir; bir sonraki açılışta silinir.
  }
}

function logLine(dir, text) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, "guncelleme.log"), `${new Date().toISOString()} ${text}\n`, "utf-8");
  } catch {
    // Günlük yazılamazsa güncellemeyi engellemesin.
  }
}

module.exports = { isNewer, latestRelease, download, swapExe, cleanupOld, logLine, REPO, ASSET };
