/**
 * Konfigurasi Aplikasi Dompet Keluarga (Keuangan Keluarga)
 * Aturan Keamanan: Jangan menyimpan token rahasia atau password di file ini.
 */
'use strict';

window.APP_CONFIG = Object.freeze({
  APP_NAME: 'Dompet Keluarga',
  APP_SUBTITLE: 'Catatan Keuangan Keluarga',
  APP_VERSION: '1.0.0',

  // Opsional: URL Web App Google Apps Script jika sudah dideploy (juga bisa diisi langsung di Pengaturan aplikasi)
  DEFAULT_GAS_URL: '',

  // 5 Pos Utama Uang Keluar sesuai struktur yang diminta
  EXPENSE_CATEGORIES: [
    {
      id: 'dapur',
      code: 'a',
      label: 'Uang Dapur',
      shortLabel: 'Uang Dapur',
      desc: 'Belanja pasar, sembako, gas, galon & kebutuhan dapur',
      color: '#ea580c',
      softBg: 'rgba(234, 88, 12, 0.12)',
      hasChildSub: false,
      childMode: null
    },
    {
      id: 'tabungan_anak',
      code: 'b',
      label: 'Tabungan Anak',
      shortLabel: 'Tabungan Anak',
      desc: 'Setoran celengan / rekening tabungan pendidikan anak',
      color: '#059669',
      softBg: 'rgba(5, 150, 105, 0.12)',
      hasChildSub: true,
      childMode: 'tabungan'
    },
    {
      id: 'jajan_anak',
      code: 'c',
      label: 'Jajan Anak',
      shortLabel: 'Jajan Anak',
      desc: 'Uang saku sekolah dan jajan harian anak',
      color: '#d97706',
      softBg: 'rgba(217, 119, 6, 0.12)',
      hasChildSub: true,
      childMode: 'jajan'
    },
    {
      id: 'cicilan',
      code: 'd',
      label: 'Cicilan',
      shortLabel: 'Cicilan',
      desc: 'Angsuran rumah, kendaraan, arisan, atau tagihan rutin',
      color: '#dc2626',
      softBg: 'rgba(220, 38, 38, 0.12)',
      hasChildSub: false,
      childMode: null
    },
    {
      id: 'lainnya',
      code: 'e',
      label: 'Lainnya',
      shortLabel: 'Lainnya',
      desc: 'Listrik, air, kuota, kesehatan, sedekah & keperluan lain',
      color: '#6366f1',
      softBg: 'rgba(99, 102, 241, 0.12)',
      hasChildSub: false,
      childMode: null
    }
  ],

  INCOME_SOURCES: [
    'Gaji Bulanan',
    'Usaha / Dagang',
    'Bonus / Tunjangan',
    'Transfer Keluarga',
    'Hasil Sampingan',
    'Lainnya'
  ],

  PAYMENT_METHODS: [
    { id: 'tunai', label: 'Tunai' },
    { id: 'bank', label: 'Rekening Bank' },
    { id: 'ewallet', label: 'E-Wallet / QRIS' }
  ],

  // Daftar anak default: 3 anak di Tabungan Anak (1, 2, 3) & 2 anak di Jajan Anak (1, 2)
  DEFAULT_CHILDREN: [
    { id: 'anak-1', name: 'Anak 1', inTabungan: true, inJajan: true, order: 1 },
    { id: 'anak-2', name: 'Anak 2', inTabungan: true, inJajan: true, order: 2 },
    { id: 'anak-3', name: 'Anak 3', inTabungan: true, inJajan: false, order: 3 }
  ]
});
