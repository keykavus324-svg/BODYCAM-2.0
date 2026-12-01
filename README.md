# BODYCAM // CQB

Tarayıcıda çalışan tek oyunculu, deneysel bir CQB prototipi.

## Çalıştırma

Depo kökünde `python3 -m http.server 8000` çalıştırın ve `http://localhost:8000` adresini açın. Üç boyutlu görüntü için WebGL, Three.js modülleri için internet bağlantısı gerekir. Dosyayı doğrudan `file://` ile açmayın.

## Kontroller

- **WASD** hareket · **Shift** koş · **C** eğil
- **Sol tık** ateş · **Sağ tık** nişan · **R** doldur
- **Q / E** yana yat · **F** fener · **H** arayüz · **T** yeniden başlat
- **Esc** fare kilidini bırakır ve oyunu duraklatır.

Yeni eklenen üçüncü taraf PBR varlıkların kaynakları ve lisansları [assets/ASSET_CREDITS.md](assets/ASSET_CREDITS.md) içindedir.

Görev ekranından **Performans**, **Dengeli** veya **Yüksek** grafik kalitesi seçilebilir. Performans modu, ortam gölgelendirmesini ve kenar yumuşatmayı kapatarak daha düşük çözünürlükte çalışır.

## Tarayıcı testleri

Test bağımlılıkları için `npm ci` çalıştırın. Kurulu bir Chromium/Chrome çalıştırılabilir dosyasını `CHROMIUM_PATH` ortam değişkeniyle gösterip `npm test` çalıştırın. Testler Three.js'i yerel npm paketinden sunar ve gerçek WebGL çıktısı, temel kontroller, isabet ve eksik varlık geri dönüşlerini kontrol eder.
