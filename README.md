# ⚓ Amiral Battı

WebSocket ile gerçek zamanlı, tarayıcıda iki kişilik Amiral Battı.

**Windows için indir:** [AmiralBatti.exe](https://github.com/highlvmami/amiral-batti/releases/latest/download/AmiralBatti.exe) (tek dosya, kurulum gerektirmez)

**Canlı demo:** https://amiral-batti-h2mx.onrender.com (kurulum gerekmez; ücretsiz planda bir süre kullanılmayınca uyur, ilk açılış yarım dakika sürebilir)

![Maç ekranı](docs/screenshots/mac.png)

## Özellikler

- 10x10 tahta, 4 gemi: Uçak Gemisi (5), Muhrip (4), Denizaltı (3), Hücumbot (2)
- **Bilgisayara karşı mod, 3 zorluk:** Lobide "Bilgisayara karşı oyna" altından seçilir. Bilgisayar yalnızca kendi gördüklerine göre oynar, rakibin gemilerine bakmaz.
  - *Kolay:* rastgele atar, isabetin peşine yalnızca bazen düşer, radar/torpido kullanmaz
  - *Orta:* isabet aldığı geminin çevresini hedefler, dama deseninde arar, radar ve torpidoyu kullanır
  - *Zor:* kalan gemilerin sığabileceği tüm yerleşimleri sayıp en olası kareye ateş eder (olasılık haritası), radarı en olası 4x4 alana kullanır
- **Hamle süresi:** her hamle için 30 saniye; süre dolunca sıra rakibe geçer, son 10 saniyede sayaç kırmızıya döner
- **Maç sonu istatistikleri:** iki taraf için atış, isabet, isabet oranı, kullanılan radar ve torpido
- **Ağ üzerinden insana karşı mod:** WebSocket soketi üzerinden, oda kodu / davet linki veya LAN lobisi ile
- **Özel silahlar:** her oyuncunun her turda 3 **radar** (4x4 alanı tarar, gemi olan kareleri gösterir) ve 2 **torpido** (3x3 alandaki tüm karelere ateş eder) hakkı vardır. Atış, radar ve torpido hamle sayılır; hamleden sonra sıra rakibe geçer
- Gemileri elle yerleştirme (tıkla, R ile döndür, yerleşmiş gemiye tıklayıp taşı) veya **rastgele diz**
- Oda kodu ve davet linki (`?oda=KOD`) ile arkadaşınla oyna
- **LAN lobisi:** Aynı ağdaki oyuncular lobide "Çevrimiçi oyuncular" listesinde görünür (müsait / maçta), birbirine **meydan okuyup** eşleşir. Davetler 30 saniye geçerlidir; iptal edilebilir veya reddedilebilir
- Tahta üstü durum yazıları: "Sıra sende! Ateş et", "Rakip nişan alıyor…", maç sonunda tahtanın üstünde sonuç kartı
- Oyun içi sohbet
- İki oyuncu arasında skor tablosu (rövanşlarda korunur)
- Maç sonu **rövanş**: iki oyuncu da isterse yeni tur başlar, ilk atış sırası değişir
- **Ayarlar** sekmesi: 3 tema (açık renkli Sis varsayılan, Deniz, Gece) ve ses açma/kapama
- Sayfa yenilense de oyuna geri dönme; 60 saniye dönmeyen oyuncu hükmen kaybeder
- Sunucu otoriter: rakibin gemileri oyun bitene kadar tarayıcıya hiç gönderilmez

## Ekran görüntüleri

| Giriş | Lobi |
| --- | --- |
| ![Giriş ekranı](docs/screenshots/giris.png) | ![Lobi ve çevrimiçi oyuncular](docs/screenshots/lobi.png) |

| Gemi dizme | Maç sonu |
| --- | --- |
| ![Gemi dizme](docs/screenshots/dizme.png) | ![Maç sonu ve rövanş](docs/screenshots/mac-sonu.png) |

| Deniz teması | Gece teması |
| --- | --- |
| ![Deniz teması](docs/screenshots/mac-deniz.png) | ![Gece teması](docs/screenshots/mac-gece.png) |

| Ayarlar | Telefonda giriş |
| --- | --- |
| ![Ayarlar sekmesi](docs/screenshots/ayarlar.png) | <img src="docs/screenshots/giris-mobil.png" alt="Telefonda giriş ekranı" width="260"> |

## Masaüstü (Windows .exe)

`AmiralBatti.exe` açıldığında oyun sunucusunu kendi içinde başlatır ve oyunu pencerede açar.

- **Bilgisayara karşı:** isim gir, "Bilgisayara karşı oyna".
- **Aynı bilgisayarda iki kişi:** menüden *Oyun > Yeni oyuncu penceresi* (Ctrl+N) ile ikinci oyuncu penceresi aç.
- **Aynı Wi-Fi'da oynama:** exe'yi açan her bilgisayar ağa birkaç saniyede bir duyuru yapar (UDP 41234, her ağ kartının yayın adresine) ve diğerlerini dinler. Ağdaki uygulamalar aynı kuralla tek bir lobi seçip oraya bağlanır, böylece açık olan herkes **"Çevrimiçi oyuncular"** listesinde görünür ve **Meydan oku** ile davet gönderilir. Liste sürekli güncellenir; sonradan açılan da birkaç saniye içinde listeye düşer, lobiyi tutan bilgisayar kapanırsa diğerleri kendiliğinden yeni lobide buluşur. Maçtaki oyuncular maç bitene kadar taşınmaz. İlk açılışta Windows güvenlik duvarı için izin istenir (yalnızca TCP 3000 ve UDP 41234 açılır); izin verilmezse diğer bilgisayarlar seni göremez. Gerekirse `AmiralBatti.exe --sunucu 192.168.x.x` ile belirli bir bilgisayara bağlanılabilir.

**Otomatik güncelleme:** exe her açılışta GitHub Releases'taki son sürüme bakar. Daha yeni bir sürüm varsa oyun beklemeden açılır, yeni sürüm arka planda iner (ilerleme pencere başlığında görünür) ve oyun kapatılınca kurulur; bir sonraki açılış yeni sürümle olur. İnternet yoksa ya da bir hata olursa oyun normal şekilde açılır (günlük: `%APPDATA%\Amiral Battı\logs\guncelleme.log`). Ayarlar sekmesinde çalışan sürüm görünür.

Exe, `main` dalına her push'ta GitHub Actions (`.github/workflows/windows.yml`) ile Windows'ta derlenir, testlerden ve açılış kontrolünden geçer, Releases'a yüklenir. Yerelde: `npm run dist:win`.

## Test dokümanı

`docs/AmiralBatti_Test_Senaryolari.docx`: radar, torpido ve bilgisayara karşı mod için 3 test case.

## Çalıştırma

```bash
npm install
npm run dev        # sunucu :3000, istemci http://localhost:5173
```

İki farklı sekmede açıp kendinle oynayabilirsin (her sekme ayrı oyuncudur).

### Aynı ağdan (LAN) oynama

Sunucu tüm ağ arayüzlerini dinler. Başlarken konsola `Aynı ağdaki cihazlar için: http://192.168.x.x:3000` gibi adresler yazılır, lobide de aynı adres görünür. Aynı Wi-Fi/ağdaki arkadaşların bu adresi tarayıcıda açıp isim girince listede görünür. `npm run dev` ile açtıysan adres `:5173` portuyla gelir. Güvenlik duvarı bağlantıyı engelliyorsa 3000 (ve dev için 5173) portuna izin ver.

Üretim:

```bash
npm run build
npm start          # http://localhost:3000 hem sayfayı hem WebSocket'i sunar
```

### Telefondan deneme

- **Aynı Wi-Fi:** Bilgisayarında `npm run build && npm start` çalıştır, konsolda yazan `http://192.168.x.x:3000` adresini telefonda aç.
- **İnternetten:** Repoyu [Render](https://render.com)'a bağla (New, Blueprint). `render.yaml` hazır; ücretsiz planda WebSocket çalışır, oda durumu sunucu belleğinde tutulur.

## Komutlar

| Komut | Açıklama |
| --- | --- |
| `npm run dev` | Geliştirme sunucusu (sıcak yenileme) |
| `npm run build` | İstemciyi `dist/client` içine derler |
| `npm start` | Derlenmiş oyunu `PORT` (varsayılan 3000) üzerinde sunar |
| `npm test` | Oyun kuralları ve oda testleri (Vitest) |
| `npm run typecheck` | TypeScript tip kontrolü |
| `npm run desktop` | Masaüstü sürümünü (Electron) çalıştırır |
| `npm run dist:win` | Windows için `release/AmiralBatti.exe` üretir |

## Yapı

```
shared/   Kurallar (gemiler, yerleştirme, atış) ve WebSocket protokolü (Zod)
server/   HTTP + WebSocket sunucusu, oda/oyun durumu, bilgisayar rakip (bot.ts)
electron/ Masaüstü (Windows .exe) kabuğu
client/   Vite ile derlenen arayüz (TypeScript, framework yok)
tests/    Birim testleri
docs/     README ekran görüntüleri
```
