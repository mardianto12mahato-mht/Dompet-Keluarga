# Dompet Keluarga — Project Build APK Android

Project Android ringan (**WebViewAssetLoader + Native Android PrintManager + Download/Share Bridge**) untuk membungkus aplikasi **Dompet Keluarga** (`../keuangan-keluarga-app`) menjadi file **`.apk` Android** yang langsung bisa dipakai offline maupun sinkron online ke Google Sheets (GAS).

## Fitur Utama
- **1. Halaman Login**: Akun keluarga terpisah (**Ayah** & **Ibu**, bisa tambah akun dan ganti PIN/sandi sendiri).
- **2. Beranda**: Total saldo keluarga, tombol privasi mata, ringkasan 5 pos pengeluaran, akumulasi saldo Tabungan Anak sepanjang waktu, rekap Jajan Anak, dan transaksi terbaru.
- **3. Catatan Uang Masuk**: Input cepat nominal & sumber dana, pencarian, filter pencatat, edit & hapus.
- **4. Catatan Uang Keluar** (5 Pos Utama + Sub-Anak Dinamis):
  - **a. Uang Dapur**
  - **b. Tabungan Anak** (default 3 anak: `1. Anak 1`, `2. Anak 2`, `3. Anak 3` — bisa ubah nama & tambah/kurangi langsung di aplikasi)
  - **c. Jajan Anak** (default 2 anak: `1. Anak 1`, `2. Anak 2` — bisa ubah nama & tambah/kurangi langsung di aplikasi)
  - **d. Cicilan**
  - **e. Lainnya**
- **5. Fitur Native Android**:
  - **Cetak / Simpan PDF** laporan bulanan langsung lewat Android `PrintManager`.
  - **Ekspor Excel (`.csv`) & Backup Data (`.json`)** tersimpan otomatis ke `Download/DompetKeluarga/` + langsung buka menu Bagikan (WhatsApp / Google Drive).
  - **Opsional Sinkron Google Sheets (GAS)** agar HP Ayah & HP Ibu otomatis tersinkron.

---

## Cara 1 (Paling Mudah — Tanpa Instal Android Studio di Laptop)
Build `.apk` otomatis gratis lewat **GitHub Actions**:

1. Repository GitHub: `https://github.com/mardianto12mahato-mht/Dompet-Keluarga`.
2. Buka PowerShell di folder `c:\Users\Aqmar\Music\projek ku\keuangan-keluarga-apk`, lalu jalankan:
   ```powershell
   git init
   git branch -M main
   git add .
   git commit -m "Dompet Keluarga Android APK v1.0.0"
   git remote add origin https://github.com/mardianto12mahato-mht/Dompet-Keluarga.git
   git push -u origin main
   ```
3. Buka repository di GitHub → tab **Actions** → tunggu ±2–3 menit sampai status hijau.
4. Klik workflow **Build Dompet Keluarga Android APK** → unduh Artifact **`Dompet-Keluarga-APK`** → ekstrak **`Dompet-Keluarga-v1.0.0.apk`** → kirim ke HP Android & instal!

## Cara 2 (Build Langsung di Android Studio)
1. Buka **Android Studio** → **Open** → arahkan ke `c:\Users\Aqmar\Music\projek ku\keuangan-keluarga-apk`.
2. Klik **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
3. File APK jadi di `app\build\outputs\apk\debug\app-debug.apk`.

## Cara Update APK Setelah Mengubah Aplikasi Web
1. Klik ganda **`Sync_Web_Ke_APK.bat`** (atau jalankan `node scripts/sync-web.js`).
2. Push ulang ke GitHub Actions atau build ulang di Android Studio.
