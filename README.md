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

## Veriler

Giriş yapmazsan liste yalnızca tarayıcının `localStorage` alanında durur. Giriş yaparsan görevlerin ayrıca bir Supabase veritabanında saklanır. Kendi veritabanını kullanmak için `supabase.sql` dosyasını Supabase'de çalıştır ve `sync.js` başındaki adres ile anahtarı değiştir.
