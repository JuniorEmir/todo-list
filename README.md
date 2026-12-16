# Yapılacaklar Listem

Kurulum gerektirmeyen bir yapılacaklar uygulaması. `index.html` dosyasını tarayıcıda açman yeterli.

## Özellikler

- **Bugün / Gelecek / Rutinler** sekmeleri
- **Tarihli görevler:** Günü gelene kadar Gelecek'te bekler, o gün Bugün'e geçer.
- **Rutinler:** Haftanın istediğin günlerinde ya da her gün tekrar eder.
- **Günlük miktar:** İsteğe bağlı, örneğin 8 bardak su ya da 300 sayfa. Miktarı yazarak eklersin, kaç gündür aralıksız yaptığın ve son 7 gün görünür.
- **Sürükle-bırak:** Görevleri ve rutinleri sürükleyerek sıralayabilirsin.
- **İlerleme göstergesi:** Hiç bitmemişken kırmızı, yarımken sarı, hepsi bitince yeşil olur ve konfeti patlar.
- **Takvime ekle:** Tarihli görevler için `.ics` dosyası ya da Google Takvim bağlantısı.
- **Gün başlangıcı:** Yeni gün gece yarısı yerine istediğin saatte başlar (varsayılan 02:00).
- **Tema:** Açık ve koyu tema, mobil uyumlu.
- **Eşitleme:** İsteğe bağlı. Giriş yaparsan liste bütün cihazlarında aynı olur.
- **Geri al:** Silinen görev ve rutin, altta çıkan düğmeyle geri gelir.
- **Özet:** Son 7 günde biten görevler ve rutinler.
- **Yedek:** Liste dosya olarak indirilir ve geri yüklenir.
- **İnternetsiz:** Bir kez açıldıktan sonra internet yokken de açılır, değişiklikler bağlantı gelince eşitlenir.
- **Günlük bildirim:** İsteğe bağlı. Seçtiğin saatte bugünden kalan işleri bildirir (iPhone'da site ana ekrana eklenmiş olmalı).

## Kullanım

Siteyi aç: https://junioremir.github.io/todo-list/

- **iPhone:** Safari'de aç, **Paylaş → Ana Ekrana Ekle**.
- **Android:** Chrome'da aç, **⋮ → Ana ekrana ekle**.

## Windows widget'ı

Masaüstünde duran küçük pencere: üstte **Yapılacaklar**, altında yalnızca bugünün işleri. Başlığa basınca site açılır. Sitede hesap gerekir.

1. Bu sayfada **Code → Download ZIP** ile indir ve bir klasöre çıkar.
2. `bilgisayar-widget` klasöründeki `baslat.cmd` dosyasına çift tıkla.
3. Sitede giriş yap, en altta **Widget bağla**'ya bas ve widget'ta çıkan 6 haneli kodu yaz.

Widget'a sağ tıklayınca hep üstte durma ve bilgisayar açılınca başlama seçenekleri çıkar. Klasörü sonradan taşırsan bu ikinci seçeneği kapatıp yeniden aç.

## Nasıl çalışır

- **Site** GitHub Pages'te durur ve tarayıcıda çalışır. Liste önce cihaza kaydedilir, bu yüzden hesap açmadan da kullanılabilir.
- **Supabase** giriş işlemini yapar ve ortak listeyi saklar. Veritabanı kuralları herkesin yalnızca kendi kayıtlarını görmesini sağlar.
- **Eşitleme:** Her görev ve rutin ayrı bir kayıttır. Açık sayfa yaklaşık 30 saniyede bir sunucuya bakar ve iki cihazdaki değişiklikleri birleştirir.
- **Widget'lar** şifre istemez. Gösterdikleri kod sitede onaylanır, sonra yalnızca bugünün listesini görüp işaretleyebilirler.
- **Bildirim:** Veritabanındaki zamanlayıcı 10 dakikada bir sunucu işlevini çağırır. Saati gelen cihazlara, kalan iş varsa günde bir bildirim gider.

## Dosyalar

| Dosya | Görevi |
| --- | --- |
| `index.html` | Uygulamanın kendisi: görünüm, görevler, rutinler, özet |
| `sync.js` | Giriş, şifre işlemleri ve cihazlar arası eşitleme |
| `araclar.js` | Yedek alma, geri yükleme ve bildirim ayarı |
| `sw.js` | İnternetsiz açılma ve gelen bildirimi gösterme |
| `manifest.webmanifest`, `icons/` | Ana ekrana eklenince görünen ad ve simge |
| `bilgisayar-widget/` | Windows masaüstü widget'ı |
| `supabase.sql` | Ortak listenin tablosu ve erişim kuralları |
| `widget.sql` | Widget bağlama, bugünün listesi ve işaretleme |
| `widget-guncelleme-1.sql` | Yalnızca `widget.sql`in eski halini kuranlar için güncelleme |
| `bildirim.sql` | Bildirim kayıtları ve zamanlayıcı |
| `bildirim-sunucu.js` | Bildirimi şifreleyip gönderen sunucu işlevi |

## Bildirim kurulumu

Yalnızca kendi veritabanını kuran kişi bir kez yapar:

1. Supabase'de **Edge Functions** bölümünde adı `bildirim` olan bir işlev aç, içine `bildirim-sunucu.js` dosyasını yapıştır ve yayımla.
2. İşlevin ayarlarında **Verify JWT** seçeneğini kapat.
3. **SQL Editor**'de `bildirim.sql` dosyasını çalıştır.

Bildirim metni cihaza şifreli gider. Kendi projende `bildirim.sql` sonundaki adresi de değiştir.

## Veriler

Giriş yapmazsan liste yalnızca tarayıcının `localStorage` alanında durur. Giriş yaparsan görevlerin ayrıca bir Supabase veritabanında saklanır. Kendi veritabanını kullanmak için `supabase.sql` ve ardından `widget.sql` dosyasını Supabase'de çalıştır; `sync.js` ile `bilgisayar-widget/yapilacaklar-widget.ps1` başındaki adresleri ve anahtarı değiştir.
