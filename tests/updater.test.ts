import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const updater = require("../electron/updater.cjs");

describe("Otomatik güncelleme", () => {
  it("sürümleri doğru karşılaştırır", () => {
    expect(updater.isNewer("1.1.0", "v1.2.0")).toBe(true);
    expect(updater.isNewer("1.2.0", "1.10.0")).toBe(true);
    expect(updater.isNewer("1.2.0", "1.2.0")).toBe(false);
    expect(updater.isNewer("2.0.0", "1.9.9")).toBe(false);
  });

  it("son sürümü ve exe adresini GitHub yanıtından okur", async () => {
    const fake = async () =>
      new Response(
        JSON.stringify({ tag_name: "v1.3.0", assets: [{ name: "AmiralBatti.exe", browser_download_url: "https://x/AmiralBatti.exe", size: 5 }] }),
      );
    expect(await updater.latestRelease(fake)).toEqual({ version: "1.3.0", url: "https://x/AmiralBatti.exe", size: 5 });
    expect(await updater.latestRelease(async () => new Response("", { status: 404 }))).toBeNull();
    expect(await updater.latestRelease(async () => { throw new Error("ağ yok"); })).toBeNull();
  });

  it("indirir ve Türkçe karakterli klasörde exe'yi değiştirir", async () => {
    const dir = join(mkdtempSync(join(tmpdir(), "ab-")), "Masaüstü Ödevler ğüşıç");
    mkdirSync(dir);
    const exe = join(dir, "AmiralBatti.exe");
    writeFileSync(exe, "eski", "utf-8");
    const dest = join(dir, "AmiralBatti-1.3.0.exe");
    const seen: number[] = [];
    await updater.download("https://x", dest, (p: number) => seen.push(p), async () =>
      new Response("yeni sürüm", { headers: { "content-length": String(Buffer.byteLength("yeni sürüm")) } }),
    );
    expect(seen.at(-1)).toBe(1);
    updater.swapExe(exe, dest);
    expect(readFileSync(exe, "utf-8")).toBe("yeni sürüm");
    expect(readFileSync(`${exe}.old`, "utf-8")).toBe("eski");
    updater.cleanupOld(exe);
    expect(existsSync(`${exe}.old`)).toBe(false);
  });

  it("değiştirme betiği Türkçe ve tırnaklı yolları güvenle taşır", () => {
    const script = updater.swapScript("C:\\Kullanıcılar\\Ali'nin Masaüstü\\AmiralBatti.exe", "C:\\x\\yeni.exe", "C:\\log.txt");
    expect(script).toContain("$target = 'C:\\Kullanıcılar\\Ali''nin Masaüstü\\AmiralBatti.exe'");
    expect(script).toContain("Start-Process -FilePath $target -ArgumentList '--guncellendi'");
    const decoded = Buffer.from(updater.encodePowerShell(script), "base64").toString("utf16le");
    expect(decoded).toBe(script);
  });

  it("başlatıcı betik, değiştirme betiğini iş nesnesinin dışında açar", () => {
    const launcher = updater.launcherScript("Write-Host 1");
    expect(launcher).toContain("Win32_Process -MethodName Create");
    expect(launcher).toContain(updater.encodePowerShell("Write-Host 1"));
  });

  it("kapanışta kurulumda oyunu yeniden açmaz", () => {
    const script = updater.swapScript("C:\\a\\AmiralBatti.exe", "C:\\a\\AmiralBatti-1.5.0.exe", "C:\\l.txt", false);
    expect(script).not.toContain("Start-Process");
    expect(script).toContain("Move-Item");
  });

  it("yarım kalmış güncelleme dosyalarını temizler, kendi exe'sine dokunmaz", () => {
    const dir = mkdtempSync(join(tmpdir(), "ab-"));
    const exe = join(dir, "AmiralBatti.exe");
    for (const n of ["AmiralBatti.exe", "AmiralBatti-1.4.0.exe.part", "AmiralBatti-1.3.0.exe", "AmiralBatti.exe.old", "baska.exe"]) {
      writeFileSync(join(dir, n), "x", "utf-8");
    }
    updater.cleanupOld(exe);
    expect(existsSync(exe)).toBe(true);
    expect(existsSync(join(dir, "baska.exe"))).toBe(true);
    expect(existsSync(join(dir, "AmiralBatti-1.4.0.exe.part"))).toBe(false);
    expect(existsSync(join(dir, "AmiralBatti-1.3.0.exe"))).toBe(false);
    expect(existsSync(join(dir, "AmiralBatti.exe.old"))).toBe(false);
  });
});
