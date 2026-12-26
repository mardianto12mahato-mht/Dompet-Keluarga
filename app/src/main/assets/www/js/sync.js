/**
 * Klien Sinkronisasi Dua Arah ke Google Apps Script (GAS) Pure REST API.
 * Wajib memakai Content-Type: text/plain;charset=utf-8 pada POST untuk bebas CORS preflight.
 */
'use strict';

window.SyncService = (function () {
  let _isSyncing = false;

  function isConfigured() {
    const db = window.StorageService.loadDb();
    return Boolean(db.syncConfig && db.syncConfig.gasUrl && db.syncConfig.syncKey);
  }

  function isSyncing() {
    return _isSyncing;
  }

  async function postGas(gasUrl, bodyObj) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch(gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(bodyObj),
        signal: controller.signal
      });
      const text = await res.text();
      try {
        return JSON.parse(text);
      } catch (parseErr) {
        throw new Error('Respons server GAS bukan JSON valid. Pastikan Web App sudah di-deploy dengan akses "Anyone".');
      }
    } finally {
      clearTimeout(timer);
    }
  }

  async function syncNow() {
    const db = window.StorageService.loadDb();
    const gasUrl = (db.syncConfig && db.syncConfig.gasUrl || '').trim();
    const syncKey = (db.syncConfig && db.syncConfig.syncKey || '').trim();

    if (!gasUrl || !syncKey) {
      return { ok: false, offline: true, message: 'Sinkronisasi belum diatur. Aplikasi berjalan dalam Mode Offline.' };
    }
    if (!navigator.onLine) {
      return { ok: false, offline: true, message: 'Tidak ada koneksi internet. Data tetap tersimpan aman di HP.' };
    }
    if (_isSyncing) {
      return { ok: false, busy: true, message: 'Sinkronisasi sedang berjalan...' };
    }

    _isSyncing = true;
    try {
      const payload = {
        action: 'syncAll',
        syncKey: syncKey,
        data: {
          familyName: db.familyName,
          children: db.children,
          transactions: db.transactions
        }
      };

      const result = await postGas(gasUrl, payload);
      if (!result || !result.success) {
        return {
          ok: false,
          message: (result && result.message) || 'Sinkronisasi ditolak oleh server Google Sheets.'
        };
      }

      if (result.data) {
        window.StorageService.mergeRemotePayload(result.data);
      }

      return {
        ok: true,
        message: 'Data berhasil tersinkronisasi dengan Google Sheets!'
      };
    } catch (err) {
      const msg = err && err.name === 'AbortError'
        ? 'Koneksi ke Google Sheets timeout. Data lokal tetap aman.'
        : 'Gagal terhubung ke Google Sheets: ' + (err && err.message ? err.message : 'Jaringan bermasalah');
      return { ok: false, message: msg };
    } finally {
      _isSyncing = false;
    }
  }

  return {
    isConfigured,
    isSyncing,
    syncNow
  };
})();
