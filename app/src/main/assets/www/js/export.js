/**
 * Modul Ekspor Laporan CSV/Excel, Cadangan JSON, dan Cetak/Simpan PDF
 * Terintegrasi langsung dengan AndroidBridge saat dijalankan di dalam APK Android.
 */
'use strict';

window.ExportService = (function () {
  function hasAndroidBridge() {
    return typeof window.AndroidBridge === 'object' && window.AndroidBridge !== null;
  }

  function toBase64Utf8(str) {
    const bytes = new TextEncoder().encode(str);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function triggerDownload(content, filename, mimeType) {
    if (hasAndroidBridge() && typeof window.AndroidBridge.saveBase64File === 'function') {
      window.AndroidBridge.saveBase64File(toBase64Utf8(content), filename, mimeType);
      return true;
    }
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 300);
    return true;
  }

  function csvEscape(v) {
    const s = String(v == null ? '' : v);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function formatRupiah(num) {
    return 'Rp ' + Math.round(Number(num) || 0).toLocaleString('id-ID');
  }

  function getCategoryLabel(tx) {
    if (tx.type === 'in') return tx.source || 'Uang Masuk';
    const cat = window.APP_CONFIG.EXPENSE_CATEGORIES.find((c) => c.id === tx.category);
    const base = cat ? cat.code + '. ' + cat.label : 'Lainnya';
    return tx.subChildName ? base + ' (' + tx.subChildName + ')' : base;
  }

  function getMethodLabel(methodId) {
    const m = window.APP_CONFIG.PAYMENT_METHODS.find((x) => x.id === methodId);
    return m ? m.label : (methodId || 'Tunai');
  }

  function exportCsv(transactions, periodLabel, familyName) {
    const header = [
      'Tanggal',
      'Jenis',
      'Kategori / Sumber',
      'Sub Anak',
      'Metode',
      'Nominal (Rp)',
      'Keterangan',
      'Dicatat Oleh'
    ];
    const rows = [header.map(csvEscape).join(',')];
    const sorted = [...transactions].sort((a, b) => String(b.date).localeCompare(String(a.date)));
    sorted.forEach((tx) => {
      const cat = tx.type === 'in'
        ? (tx.source || 'Uang Masuk')
        : (window.APP_CONFIG.EXPENSE_CATEGORIES.find((c) => c.id === tx.category)?.label || 'Lainnya');
      rows.push([
        tx.date,
        tx.type === 'in' ? 'Uang Masuk' : 'Uang Keluar',
        cat,
        tx.subChildName || '-',
        getMethodLabel(tx.method),
        tx.amount,
        tx.note || '',
        tx.recordedByName || ''
      ].map(csvEscape).join(','));
    });

    const bom = '\uFEFF';
    const slug = (periodLabel || 'Semua').replace(/[^a-zA-Z0-9]+/g, '_');
    const filename = 'Laporan_Keuangan_' + slug + '.csv';
    return triggerDownload(bom + rows.join('\r\n'), filename, 'text/csv;charset=utf-8');
  }

  function exportJsonBackup() {
    const backup = window.StorageService.exportSafeBackup();
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = 'Backup_Dompet_Keluarga_' + stamp + '.json';
    return triggerDownload(JSON.stringify(backup, null, 2), filename, 'application/json');
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function printMonthlyReport(transactions, periodLabel, familyName) {
    const container = document.getElementById('print-report');
    if (!container) return;

    const totalIn = transactions.filter((t) => t.type === 'in').reduce((s, t) => s + t.amount, 0);
    const totalOut = transactions.filter((t) => t.type === 'out').reduce((s, t) => s + t.amount, 0);
    const diff = totalIn - totalOut;

    const catRows = window.APP_CONFIG.EXPENSE_CATEGORIES.map((cat) => {
      const sum = transactions
        .filter((t) => t.type === 'out' && t.category === cat.id)
        .reduce((s, t) => s + t.amount, 0);
      return `<tr><td>${escapeHtml(cat.code + '. ' + cat.label)}</td><td class="print-num">${escapeHtml(formatRupiah(sum))}</td></tr>`;
    }).join('');

    const sorted = [...transactions].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const txRows = sorted.length === 0
      ? '<tr><td colspan="6" style="text-align:center;">Belum ada transaksi pada periode ini.</td></tr>'
      : sorted.map((tx) => `
          <tr>
            <td>${escapeHtml(tx.date)}</td>
            <td>${tx.type === 'in' ? 'Masuk' : 'Keluar'}</td>
            <td>${escapeHtml(getCategoryLabel(tx))}</td>
            <td>${escapeHtml(tx.note || '-')}</td>
            <td>${escapeHtml(tx.recordedByName || '-')}</td>
            <td class="print-num">${tx.type === 'in' ? '+' : '−'} ${escapeHtml(formatRupiah(tx.amount))}</td>
          </tr>
        `).join('');

    container.innerHTML = `
      <div class="print-head">
        <h1>Laporan ${escapeHtml(familyName || 'Keuangan Keluarga')}</h1>
        <p>Periode: <strong>${escapeHtml(periodLabel)}</strong> &bull; Dicetak: ${escapeHtml(new Date().toLocaleDateString('id-ID', { dateStyle: 'long' }))}</p>
      </div>
      <div class="print-summary-grid">
        <div class="print-summary-box"><small>Total Uang Masuk</small><strong>${escapeHtml(formatRupiah(totalIn))}</strong></div>
        <div class="print-summary-box"><small>Total Uang Keluar</small><strong>${escapeHtml(formatRupiah(totalOut))}</strong></div>
        <div class="print-summary-box"><small>Selisih Periode</small><strong>${escapeHtml((diff >= 0 ? '+ ' : '− ') + formatRupiah(Math.abs(diff)))}</strong></div>
      </div>
      <h2 style="font-size:11pt;margin:12px 0 6px;">Ringkasan 5 Pos Uang Keluar</h2>
      <table class="print-table">
        <thead><tr><th>Pos Pengeluaran</th><th class="print-num">Total</th></tr></thead>
        <tbody>${catRows}</tbody>
      </table>
      <h2 style="font-size:11pt;margin:16px 0 6px;">Rincian Transaksi (${sorted.length} catatan)</h2>
      <table class="print-table">
        <thead>
          <tr><th>Tanggal</th><th>Jenis</th><th>Pos / Sumber</th><th>Keterangan</th><th>Pencatat</th><th class="print-num">Nominal</th></tr>
        </thead>
        <tbody>${txRows}</tbody>
      </table>
    `;

    const safeJob = 'Laporan_Keuangan_' + (periodLabel || 'Periode').replace(/[^a-zA-Z0-9]+/g, '_');
    if (hasAndroidBridge() && typeof window.AndroidBridge.printCurrentPage === 'function') {
      window.AndroidBridge.printCurrentPage(safeJob, 'portrait', 'A4');
    } else {
      window.print();
    }
  }

  return {
    exportCsv,
    exportJsonBackup,
    printMonthlyReport
  };
})();
