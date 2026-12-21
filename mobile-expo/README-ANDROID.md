# HYPERBOOST Finance — Android APK (Expo)

Aplikasi Android modern dengan tema **Orange & Biru** yang terhubung langsung ke backend server Debian Anda (`/api/auth/login`, `/api/finance/snapshot`, `/api/transactions`, `/api/mikrotik/realtime`).

## Fitur Tersedia
1. **Dasbor Saldo & Mutasi** — Kartu saldo hero Orange-Biru, ringkasan pemasukan, pengeluaran, sisa hutang, rasio arus kas, dan mutasi terbaru.
2. **Mutasi Kas** — Pencarian, filter jenis transaksi (`Masuk`, `Keluar`, `Gaji Karyawan`, `Kirim Token Listrik PLN`), dan tambah mutasi baru langsung ke MySQL.
3. **Data Karyawan** — Ringkasan karyawan aktif, estimasi total gaji, pencarian, kontak WhatsApp, gapok & komisi.
4. **MikroTik Session** — Indikator per router dengan **Uptime koneksi ke server monitoring**, tombol **Off/On maintenance**, data usage per cabang, dan daftar sesi aktif PPPoE / IP Static.

## Cara Build `.APK` Menggunakan `.BAT` (1x Klik Otomatis)
1. Download / salin folder **`mobile-expo`** ke komputer Windows Anda.
2. Pastikan sudah terpasang **Node.js LTS** dan **Android Studio (Android SDK Platform 34)**.
3. **Klik 2x `build-apk.bat`** — script akan otomatis:
   - Mendeteksi **JDK 17** (dan memasang otomatis via `winget` bila belum ada) & **Android SDK**.
   - Memeriksa semua versi paket **Expo SDK 51** (via `check-sdk51.js`) dan membersihkan otomatis bila ada paket SDK 52+ (`expo-font` 13+/14+).
   - Menjalankan `expo prebuild --platform android --clean`.
   - Menulis `android\local.properties` dan `android\gradle.properties` (SDK 34, JDK 17, RAM 2GB).
   - Meng-compile **APK Release** hingga selesai dan langsung membuka folder hasilnya di Explorer:
     `mobile-expo\android\app\build\outputs\apk\release\app-release.apk`
4. Alternatif tanpa Android SDK/JDK lokal (Cloud Build): jalankan `npx eas-cli build -p android --profile preview`.
5. Install file `.apk` di HP Android, masukkan URL server (default `https://hyperboost.my.id/keuangan`), lalu login dengan akun cabang Anda.

## Troubleshooting
- **`Plugin [id: 'expo-module-gradle-plugin'] was not found` (di `expo-font`)**: Terjadi karena `@expo/vector-icons` sempat menarik `expo-font` versi 13+/14+ (milik Expo SDK 52+). Sekarang seluruh paket SDK 51 termasuk `expo-font: 12.0.10` dan `@expo/vector-icons: 14.0.2` sudah dikunci di `package.json` (`dependencies`, `overrides`, `resolutions`) dan diverifikasi otomatis oleh `check-sdk51.js` setiap kali `build-apk.bat` dijalankan.
- **`Unsupported class file major version 69`**: Sudah ditangani otomatis dengan memprioritaskan **JDK 17** dan menuliskannya ke `org.gradle.java.home` di `android\gradle.properties`.
- **Gagal lainnya**: `build-apk.bat` otomatis menyimpan ringkasan & log lengkap ke `mobile-expo\build-error.log`.
