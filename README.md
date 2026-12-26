# Dompet Keluarga — Aplikasi Android Keuangan Keluarga

Aplikasi pencatat keuangan keluarga harian untuk Android (`.apk`) dengan mode **Offline-First** dan dukungan opsional sinkronisasi **Google Sheets (Google Apps Script)** agar HP Ayah & HP Ibu dapat saling memantau.

## Menu Utama
1. **Halaman Login** — Akun keluarga (`ayah` / `ibu`, PIN awal `123456`, dapat diubah & ditambah di Pengaturan).
2. **Beranda** — Saldo keluarga, tombol privasi mata, progres 5 pos pengeluaran, akumulasi saldo Tabungan Anak, rekap Jajan Anak, dan transaksi terbaru.
3. **Catatan Uang Masuk** — Input cepat nominal & sumber dana, pencarian, filter pencatat, edit & hapus.
4. **Catatan Uang Keluar**:
   - **a. Uang Dapur**
   - **b. Tabungan Anak** (default 3 anak — dapat diedit & ditambah langsung di aplikasi)
   - **c. Jajan Anak** (default 2 anak — dapat diedit & ditambah langsung di aplikasi)
   - **d. Cicilan**
   - **e. Lainnya**
5. **Pengaturan & Laporan** — Kelola Daftar Anak, Akun & PIN, Sinkronisasi Google Sheets, Cetak/Simpan PDF, Ekspor Excel (`.csv`), Backup/Restore `.json`, dan Tema Terang/Gelap.

## Unduh APK (Build Otomatis via GitHub Actions)
Buka tab **Actions** pada repository ini → pilih workflow **Build Dompet Keluarga Android APK** yang terbaru (status hijau) → unduh artifact **`Dompet-Keluarga-APK`** → ekstrak **`Dompet-Keluarga-v1.0.0.apk`** dan instal di HP Android.

Lihat detail pengembangan dan pembaruan di [README_BUILD_APK.md](./README_BUILD_APK.md).
