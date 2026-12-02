# Проверка сквозной сборки

date: 2026-12-02
status: PARTIAL

#android #build

Отдельная копия исходников без node_modules, dist и Android build собрана по lockfile. Прошли установка, TypeScript, 17 тестов, HTTP-проверка Vite и полный Android build через `npm run android:debug`. Gradle выполнил 94 задачи. Debug-подпись проверена apksigner. SHA-256 полученного APK `785114da52e01bd692aa7fdc35813527547cd24375a000f8f050a949f594ecb8`.

Установка через adb на Android 14 AOSP ATD x86_64 прошла. В авиарежиме WebView 113.0.5672.136 падал при запуске. Отдельный контрольный APK использовал обычный Android Activity с WebView и статический HTML. Он завершился с той же ошибкой процесса отрисовки и SIGTRAP в libwebviewchromium. Контрольный APK собран во временной копии и не входит в проект. Аппаратное ускорение KVM в этой среде недоступно. Открытие рабочего экрана и эталон A на Android ожидают подтверждения. [Команды и сценарий проверки](../README.md)
