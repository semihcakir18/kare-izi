# Kare İzi

Satranç yayınlarında yüz ve iris noktalarını video üzerinde gösteren, tahmini bakış bölgelerini tahta üzerinde görselleştiren deneysel bir analiz masası. Arayüz Türkçedir.

## Yerelde çalıştırma

Python 3, FFmpeg ve yt-dlp kurulu olmalı. `ffmpeg` ve `yt-dlp` komutlarını PATH üzerinden erişilebilir yapıp depo klasöründe çalıştırın:

    python live_server.py

Tarayıcıdan http://127.0.0.1:8946/ adresini açın. Sunucu yalnızca yerel bağlantıları dinler. Tarayıcı chess.js ve MediaPipe bağımlılıklarını internetten yükler.

## Kullanım

- **Örnek tekrar:** Opera Partisi’nin gerçek hamleleri üzerinde sentetik bakış izlerini inceleyin.
- **Maç kamerası:** Kendi kaydınızı açın veya erişilebilir bir YouTube canlı yayın adresi girin. Her iki oyuncuyu birer kez tanıtın. Uygulama kıyafet ve konum sürekliliğiyle eşleşme arar. Baktığı kareyi bildiğiniz beş farklı anda oyuncu ve kamera açısı için kalibrasyon yapın. PGN ile tahta konumunu seçin.
- **Hamle adayı:** Yerel iki yarım hamlelik arama, yasal hamleleri puanlar. Bakış sinyali mevcutken kaynak ve hedef kareye yakınlık bu sıralamayı etkiler. Doğruluk ve olasılık kalibrasyonu ölçülmemiştir.

## Cenevre testi

7 Aralık 2026 tarihli Sindarov–Gukesh partisinden kısa bir yakın planla test edildi. Bu testte oyuncu ve konum elle tanımlandı. Özel tekrar düğmesi için kendi kullanım hakkınız olan kaynak klibin 640×360 sürümünden şu kesiti hazırlayabilirsiniz:

    ffmpeg -ss 21 -i kaynak.mp4 -t 13 -vf "crop=232:130:390:48,scale=696:390" -an -c:v libx264 -pix_fmt yuv420p -movflags +faststart dist/geneva-gukesh.mp4

[Kaynak klip · Chess.com News](https://x.com/ChesscomNews/status/2129948715234349508)

## Kaynak kod

`live_server.py` yayın adresini çözümler ve video akışını sunar. `dist/gaze.js` yüz işaretleri ve kalibrasyonu, `dist/tracking.js` oyuncu eşleştirmesini, `dist/engine.js` hamle değerlendirmesini, `dist/app.js` oynatmayı ve görselleştirmeyi yönetir.
