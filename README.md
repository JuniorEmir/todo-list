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

## Veriler

Giriş yapmazsan liste yalnızca tarayıcının `localStorage` alanında durur. Giriş yaparsan görevlerin ayrıca bir Supabase veritabanında saklanır. Kendi veritabanını kullanmak için `supabase.sql` ve ardından `widget.sql` dosyasını Supabase'de çalıştır; `sync.js` ile `bilgisayar-widget/yapilacaklar-widget.ps1` başındaki adresleri ve anahtarı değiştir.
