# Portal sunucusu (IIS)

Fastify backend hazır olana kadar portal, IIS altında küçük bir Node sunucusuyla çalışır.
Sunucu frontend build'ini sunar, `/api` isteklerini ERP ara katmanına (`dev-tools/erpDevProxy.js`) verir.
IIS, Node'u HttpPlatformHandler ile başlatır ve kapanırsa yeniden açar, bu yüzden açık bir PowerShell penceresi gerekmez.

- Giriş her zaman canlıdır. Her kullanıcı yalnızca giriş yaptığı firmanın verisini görür.
- Ham `/__erp` uçları bu modda kapalıdır.
- Hangi ekranların gerçek veri kullanacağı `.env.server` içindeki `VITE_LIVE_ENDPOINTS` ile belirlenir.
- Oturumlar bellekte tutulur. Node yeniden başlarsa (güncelleme, uygulama havuzu geri dönüşümü) kullanıcıların tekrar giriş yapması gerekir.

## Paket

Mac'te `npm run pack:server` komutu `release/sanayi-portali.zip` dosyasını üretir:

```
web.config          HttpPlatformHandler ayarı
portal-server.mjs   sunucu (bağımlılık yok, npm install gerekmez)
app/                frontend build'i
```

`portal.env` pakette yoktur. ERP adresini ve anahtarını içerdiği için sunucuda bir kez oluşturulur ve güncellemelerde silinmez.

## İlk kurulum

Gerekenler: Node.js 20.12 veya üstü (`C:\Program Files\nodejs\node.exe`), IIS için [HttpPlatformHandler v1.2](https://www.iis.net/downloads/microsoft/httpplatformhandler) (x64).

PowerShell'i yönetici olarak açın:

```powershell
Test-Path 'C:\Windows\System32\inetsrv\httpPlatformHandler.dll'
where.exe node
```

İlk komut `False` dönerse önce HttpPlatformHandler kurulur. Node başka bir klasördeyse `web.config` içindeki `processPath` değiştirilir.

Site klasöründe başka veriler de durur (ör. `Faturalar\pathPDF`, Saed Bey'in günlük aktarımı). Bu yüzden klasör hiçbir zaman `\*` ile boşaltılmaz. Eski statik sürümden kalan dosyalar zararsızdır, Node yalnızca `app\` klasörünü sunar.

```powershell
Expand-Archive '\\tsclient\release\sanayi-portali.zip' -DestinationPath 'C:\inetpub\sanayi-portali' -Force
Copy-Item 'C:\dev\sanayi-portali\.env.development.local' 'C:\inetpub\sanayi-portali\portal.env'
New-Item 'C:\inetpub\sanayi-portali\logs' -ItemType Directory -Force
icacls 'C:\inetpub\sanayi-portali\logs' /grant 'IIS_IUSRS:(OI)(CI)M'
Start-Website -Name 'SanayiPortali'
```

`portal.env` dosyasında en az `ERP_DEV_URL` ve `ERP_DEV_KEY` olmalıdır. Diğer satırlar (test firmaları, `VITE_` değişkenleri) bu modda kullanılmaz.

Evrak gönderimi ERP'de gerçek kayıt açtığı için yalnızca `ERP_SUBMIT_FIRMS` satırındaki vergi numaralarına açıktır (virgülle ayrılmış, `*` herkese açar). Satır yoksa gönderim kapalıdır ve form "Başvuru gönderimi henüz açılmadı" hatası verir. `portal.env` değişince sitenin yeniden başlatılması gerekir.

Girişte IP başına sınır `portal.env`'de `PORTAL_IP_LIMIT=true` ile açılır (varsayılan kapalı). Açıkken bir adresten 15 dakikada 20 başarısız giriş olursa o adresten girişler 15 dakika durur (doğru girişler sayılmaz). OSB'nin firmalara verdiği internet tek dış IP'den çıkıyorsa bu adresler `PORTAL_IP_LIMIT_EXEMPT` satırına virgülle yazılır, yoksa canlıya alma günü yanlış şifreler bütün ağı kilitleyebilir. Logdaki `giriş IP sınırı etkin (ilk adres: …)` satırı, sunucunun gerçek istemci adresini gördüğünü gösterir.

Şifremi unuttum (kodla yeni şifre e-postası) `portal.env`'de `PORTAL_PASSWORD_RESET=true` ile açılır; satır yoksa uçlar kapalıdır. Satır, paket açılmadan önce eklenirse ayrıca yeniden başlatmaya gerek kalmaz.

HTTPS açıldıktan sonra `portal.env` dosyasına `PORTAL_COOKIE_SECURE=true` eklenir ve site yeniden başlatılır; oturum cookie'si böylece yalnızca HTTPS ile gönderilir. **HTTPS'ten önce eklenmemelidir, `http` adresinden giriş çalışmaz.**

Giriş denemeleri sınırlıdır: bir kod en fazla 5 kez denenebilir, vergi numarası başına 5 dakikada en fazla 10 giriş ve 10 kod denemesi yapılabilir. Başarılı giriş sayaçları sıfırlar. Sınır dolunca `logs` içine "deneme sınırı doldu" yazılır (vergi numarasının yalnızca son 4 hanesi).

Site IIS'te `SanayiPortali` adıyla 82 portunda yayınlanır (9 Aralık'a kadar 8080; dış adres güvenlik duvarından bu porta yönlendirilir). Node'un portunu IIS verir, kodda port yazmaz. Kontrol için sunucuda `http://localhost:82` açılır. Hata olursa `C:\inetpub\sanayi-portali\logs` içindeki son dosyaya bakılır.

Girişler ayrıca `logs\girisler-YYYY-AA.csv` dosyasına yazılır (her ay yeni dosya, Excel'de açılır): Türkiye saatiyle tarih, olay (giriş, çıkış, hatalı vergi no veya şifre, hatalı kod, deneme sınırı, şifre değişikliği), vergi numarasının son 4 hanesi, firma unvanı, kayıt (parsel) sayısı ve IP. Kod ve şifre yazılmaz. Süresi dolan oturumlar kaydedilmez. Dosyalar kendiliğinden silinmez; saklama süresi KVKK'ya göre belirlenip eski aylar elle silinir.

ERP'nin giriş raporu (rapor ekranı ve ayın ilk günü OSB'ye giden e-posta) bu kayıtları `GET /api/rapor/girisler?baslangic=YYYY-AA-GG&bitis=YYYY-AA-GG` ucundan alır; iki gün de dahildir, aralık en çok 366 gündür. İstek `Authorization: Bearer <anahtar>` başlığıyla yapılır. Anahtar `portal.env`'de `PORTAL_REPORT_KEY` satırındadır (en az 32 karakter, ERP'ye ayrıca iletilir, repoya yazılmaz); satır yoksa uç kapalıdır. `PORTAL_REPORT_IPS` satırına ERP sunucusunun adresleri virgülle yazılırsa uç yalnızca bu adreslerden açılır. Yanıt `{ baslangic, bitis, ozet, kayitlar }` biçimindedir: `ozet` firma bazında başarılı giriş sayısını, ilk ve son girişi; `kayitlar` bütün satırları (`tarih` ISO, `olay`, `vergiNo` son 4 hane, `firma`, `kayitSayisi`, `ip`) içerir. Anahtar üretmek için:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## Güncelleme

Arayüzde değişiklik varsa paketten önce `package.json` içindeki sürüm artırılır: `npm version patch --no-git-tag-version` (2.0.1 → 2.0.2). Son hane 9 olunca bir üst haneye geçilir, 2.0.9'dan sonra 2.1.0 gelir: `npm version minor --no-git-tag-version`. Ana sürüm 2'dir: 1 eski portal sayılır, bu portal sıfırdan yazılan yeni hali. Sürüm ve derleme zamanı giriş ekranının altında ve panelin alt bilgisinde görünür; kullanıcı sayfasının güncel olup olmadığını buradan anlar. Kurulumdan sonra açık kalan sekmelerde "yeni sürüm yayınlandı, sayfayı yenileyiniz" bildirimi çıkar (10 dakika içinde ya da sekmeye dönüldüğünde).

Yalnızca sunucu tarafı değiştiyse (ara katman, `portal-server.mjs`) sürüm artırılmaz ve `app` klasörüne dokunulmaz: test edilmiş paketten yalnızca `portal-server.mjs` ile `web.config` site köküne kopyalanır. `web.config` değişince IIS Node'u yeniden başlatır. Sürüm yalnızca arayüzdedir (`app\version.json`), açık sekmelere yenileme bildirimi gitmez.

`portal.env`, `logs` ve `Faturalar` korunur, yalnızca uygulama klasörü yenilenir. Zip önce sunucuya kopyalanır: `\\tsclient` üzerinden doğrudan açarken bağlantı kesilirse `Expand-Archive` yarıda kalıp açtıklarını geri siliyor ve `app` klasörü boş kalıyordu (7 Aralık). Kopyalama başarısız olursa sonraki satırlar çalıştırılmaz, site eski sürümle açık kalır:

```powershell
Copy-Item '\\tsclient\release\sanayi-portali.zip' 'C:\inetpub\sanayi-portali.zip' -Force
Remove-Item 'C:\inetpub\sanayi-portali\app' -Recurse -Force
Expand-Archive 'C:\inetpub\sanayi-portali.zip' -DestinationPath 'C:\inetpub\sanayi-portali' -Force
```

`app` klasörü eksikken sunucu çökmez, sayfalar "Portal güncelleniyor" mesajıyla 503 döner.

`web.config` yeniden yazıldığı için IIS Node'u yeniden başlatır. Eski sürüm görünmeye devam ederse sitenin uygulama havuzu IIS Yöneticisi'nden geri dönüştürülür (Recycle).

## Yerelde deneme

```sh
npm run build:server
cp -R dist dist-server/app
PORT=3000 PORTAL_ENV_FILE=.env.development.local node dist-server/portal-server.mjs
```
