/**
 * Controller Utama Aplikasi Dompet Keluarga (Keuangan Keluarga)
 * Offline-First + Opsional Sinkronisasi Google Sheets (GAS)
 */
'use strict';

(function () {
  const CFG = window.APP_CONFIG;
  const Store = window.StorageService;
  const Sync = window.SyncService;
  const Exporter = window.ExportService;

  const state = {
    user: null,
    activeView: 'beranda', // beranda | masuk | keluar | pengaturan
    selectedPeriod: getCurrentMonthKey(), // 'YYYY-MM' atau 'ALL'
    privacyHidden: Store.getPrivacyHidden(),
    masukSearch: '',
    masukUserFilter: 'ALL',
    keluarCategoryFilter: 'ALL',
    keluarChildFilter: 'ALL',
    keluarSearch: '',
    keluarUserFilter: 'ALL',
    confirmResolver: null,
    pendingToasts: []
  };

  const MONTH_NAMES = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  // =========================================================================
  // Util Format & Tanggal
  // =========================================================================
  function getTodayIso() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function getCurrentMonthKey() {
    return getTodayIso().slice(0, 7);
  }

  function formatMonthLabel(key) {
    if (key === 'ALL') return 'Semua Waktu';
    const [y, m] = String(key).split('-');
    const idx = Number(m) - 1;
    if (!y || idx < 0 || idx > 11) return key;
    return `${MONTH_NAMES[idx]} ${y}`;
  }

  function shiftMonthKey(key, delta) {
    if (key === 'ALL') return getCurrentMonthKey();
    const [y, m] = key.split('-').map(Number);
    const d = new Date(y, (m - 1) + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  function formatDateHeading(isoDate) {
    if (!isoDate) return '-';
    const parts = String(isoDate).split('-').map(Number);
    if (parts.length !== 3) return isoDate;
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    return d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
  }

  function formatRupiah(num, maskable) {
    if (maskable && state.privacyHidden) return 'Rp ••••••';
    const n = Math.round(Number(num) || 0);
    return 'Rp ' + n.toLocaleString('id-ID');
  }

  function formatDigitsOnly(str) {
    return String(str || '').replace(/\D/g, '');
  }

  function formatThousandsInput(str) {
    const digits = formatDigitsOnly(str);
    if (!digits) return '';
    return Number(digits).toLocaleString('id-ID');
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getCategoryObj(catId) {
    return CFG.EXPENSE_CATEGORIES.find((c) => c.id === catId) || CFG.EXPENSE_CATEGORIES[CFG.EXPENSE_CATEGORIES.length - 1];
  }

  function getMethodLabel(methodId) {
    const m = CFG.PAYMENT_METHODS.find((x) => x.id === methodId);
    return m ? m.label : (methodId || 'Tunai');
  }

  function getActiveTransactions(db) {
    return (db.transactions || []).filter((t) => !t.deleted);
  }

  function filterByPeriod(txs, periodKey) {
    if (periodKey === 'ALL') return txs;
    return txs.filter((t) => String(t.date || '').startsWith(periodKey));
  }

  function getSortedChildren(db, mode) {
    const list = [...(db.children || [])].sort((a, b) => (a.order || 99) - (b.order || 99));
    if (mode === 'tabungan') return list.filter((c) => c.inTabungan);
    if (mode === 'jajan') return list.filter((c) => c.inJajan);
    return list;
  }

  // =========================================================================
  // Toast & Screen Reader Announcements (MWG Compliant)
  // =========================================================================
  function anyModalOpen() {
    return Boolean(document.querySelector('dialog[open]'));
  }

  function announce(text) {
    if (typeof document.ariaNotify === 'function') {
      try { document.ariaNotify(text); return; } catch (e) {}
    }
    const el = document.getElementById('sr-announcer');
    if (el) {
      el.textContent = '';
      setTimeout(() => { el.textContent = text; }, 50);
    }
  }

  function showToast(message, type) {
    if (anyModalOpen()) {
      state.pendingToasts.push({ message, type });
      return;
    }
    const region = document.getElementById('toast-region');
    if (!region) return;

    const toast = document.createElement('div');
    toast.className = 'toast ' + (type === 'error' ? 'toast-error' : 'toast-success');

    const msgSpan = document.createElement('span');
    msgSpan.textContent = message;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'toast-close';
    closeBtn.setAttribute('aria-label', 'Tutup notifikasi');
    closeBtn.textContent = '×';

    let timer = null;
    const dismiss = () => {
      if (timer) clearTimeout(timer);
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    };

    closeBtn.addEventListener('click', dismiss);
    toast.addEventListener('focusin', () => { if (timer) clearTimeout(timer); });
    toast.addEventListener('focusout', () => { timer = setTimeout(dismiss, 3000); });

    toast.appendChild(msgSpan);
    toast.appendChild(closeBtn);
    region.appendChild(toast);
    announce(message);

    timer = setTimeout(() => {
      if (!toast.contains(document.activeElement)) dismiss();
    }, 3800);
  }

  function flushPendingToasts() {
    if (anyModalOpen() || state.pendingToasts.length === 0) return;
    const queue = state.pendingToasts.splice(0);
    queue.forEach((t) => showToast(t.message, t.type));
  }

  // =========================================================================
  // Native <dialog> Helpers + Light-Dismiss Fallback
  // =========================================================================
  function initDialogBehaviors() {
    const dialogs = document.querySelectorAll('dialog');
    const supportsClosedBy = 'closedBy' in HTMLDialogElement.prototype;

    dialogs.forEach((dlg) => {
      dlg.addEventListener('close', () => {
        if (dlg.id === 'dialog-confirm' && state.confirmResolver) {
          const accepted = dlg.returnValue === 'confirm';
          const resolve = state.confirmResolver;
          state.confirmResolver = null;
          dlg.returnValue = '';
          resolve(accepted);
        } else {
          dlg.returnValue = '';
        }
        setTimeout(flushPendingToasts, 40);
      });

      if (!supportsClosedBy && dlg.getAttribute('closedby') === 'any') {
        const isOutside = (e) => {
          const r = dlg.getBoundingClientRect();
          return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        };
        let downOut = false;
        dlg.addEventListener('pointerdown', (e) => { downOut = isOutside(e); });
        dlg.addEventListener('pointerup', (e) => { if (downOut && isOutside(e)) dlg.close(); });
      }
    });

    document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dlg = document.getElementById(btn.getAttribute('data-close-dialog'));
        if (dlg && dlg.open) dlg.close();
      });
    });
  }

  function confirmDialog(title, message, okLabel) {
    return new Promise((resolve) => {
      const dlg = document.getElementById('dialog-confirm');
      document.getElementById('confirm-title').textContent = title || 'Konfirmasi';
      document.getElementById('confirm-message').textContent = message || '';
      document.getElementById('btn-confirm-ok').textContent = okLabel || 'Ya, Lanjutkan';
      state.confirmResolver = resolve;
      dlg.returnValue = '';
      dlg.showModal();
    });
  }

  // =========================================================================
  // Android Hardware Back Button Bridge
  // =========================================================================
  window.handleAndroidBackPress = function () {
    const openDialog = document.querySelector('dialog[open]');
    if (openDialog) {
      openDialog.close();
      return true;
    }
    if (state.user && state.activeView !== 'beranda') {
      navigateTo('beranda');
      return true;
    }
    return false;
  };

  // =========================================================================
  // 1. Halaman Login
  // =========================================================================
  function renderLoginView() {
    const db = Store.loadDb();
    document.getElementById('view-login').hidden = false;
    document.getElementById('app-shell').hidden = true;
    document.title = 'Masuk | ' + (db.familyName || CFG.APP_NAME);

    // Tampilkan petunjuk sandi awal hanya jika masih ada akun dengan sandi default
    const hasDefault = db.users.some((u) => u.isDefaultPass);
    document.getElementById('login-default-hint').hidden = !hasDefault;

    const quickWrap = document.getElementById('login-quick-users');
    const currentUname = document.getElementById('login-username').value.trim().toLowerCase();
    quickWrap.innerHTML = '';
    db.users.forEach((u) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quick-profile-btn' + (currentUname === u.username ? ' is-selected' : '');
      const initial = (u.name || u.username || '?').charAt(0).toUpperCase();
      btn.innerHTML = `<span class="quick-profile-avatar" aria-hidden="true">${escapeHtml(initial)}</span><span>${escapeHtml(u.name)}</span>`;
      btn.addEventListener('click', () => {
        document.getElementById('login-username').value = u.username;
        clearLoginErrors();
        quickWrap.querySelectorAll('.quick-profile-btn').forEach((b) => b.classList.remove('is-selected'));
        btn.classList.add('is-selected');
        document.getElementById('login-password').focus();
      });
      quickWrap.appendChild(btn);
    });
  }

  function clearLoginErrors() {
    document.getElementById('login-alert').hidden = true;
    ['login-username', 'login-password'].forEach((id) => {
      const inp = document.getElementById(id);
      const err = document.getElementById(id + '-err');
      if (inp) inp.removeAttribute('aria-invalid');
      if (err) { err.hidden = true; err.textContent = ''; }
    });
  }

  function handleLoginSubmit(e) {
    e.preventDefault();
    clearLoginErrors();

    const unameInp = document.getElementById('login-username');
    const passInp = document.getElementById('login-password');
    const remember = document.getElementById('login-remember').checked;
    const uname = unameInp.value.trim();
    const pass = passInp.value;

    let firstInvalid = null;
    if (!uname) {
      unameInp.setAttribute('aria-invalid', 'true');
      const err = document.getElementById('login-username-err');
      err.textContent = 'Username wajib diisi (misal: ayah atau ibu).';
      err.hidden = false;
      firstInvalid = unameInp;
    }
    if (!pass) {
      passInp.setAttribute('aria-invalid', 'true');
      const err = document.getElementById('login-password-err');
      err.textContent = 'PIN atau kata sandi wajib diisi.';
      err.hidden = false;
      if (!firstInvalid) firstInvalid = passInp;
    }
    if (firstInvalid) {
      firstInvalid.focus();
      return;
    }

    const res = Store.authenticate(uname, pass);
    if (!res.ok) {
      const alertBox = document.getElementById('login-alert');
      alertBox.textContent = res.message;
      alertBox.hidden = false;
      passInp.setAttribute('aria-invalid', 'true');
      passInp.focus();
      return;
    }

    Store.saveSession(res.user, remember);
    state.user = res.user;
    passInp.value = '';
    enterAppShell();
    showToast('Selamat datang, ' + res.user.name + '!', 'success');

    if (Sync.isConfigured() && navigator.onLine) {
      triggerBackgroundSync(true);
    }
  }

  async function handleLogout() {
    const ok = await confirmDialog('Keluar Akun', 'Anda akan kembali ke Halaman Login. Data keuangan tetap tersimpan aman di HP ini.', 'Ya, Keluar');
    if (!ok) return;
    Store.clearSession();
    state.user = null;
    renderLoginView();
    showToast('Anda telah keluar dari akun.', 'success');
  }

  // =========================================================================
  // App Shell & Navigasi
  // =========================================================================
  function enterAppShell() {
    document.getElementById('view-login').hidden = true;
    document.getElementById('app-shell').hidden = false;
    state.activeView = 'beranda';
    renderAll();
  }

  function navigateTo(viewName) {
    state.activeView = viewName;
    const views = ['beranda', 'masuk', 'keluar', 'pengaturan'];
    const titles = {
      beranda: 'Beranda',
      masuk: 'Catatan Uang Masuk',
      keluar: 'Catatan Uang Keluar',
      pengaturan: 'Pengaturan'
    };

    views.forEach((v) => {
      const sec = document.getElementById('view-' + v);
      if (sec) sec.hidden = v !== viewName;
    });

    document.querySelectorAll('.bottom-nav .nav-item').forEach((btn) => {
      const active = btn.getAttribute('data-nav') === viewName;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    document.getElementById('period-bar').hidden = viewName === 'pengaturan';

    const db = Store.loadDb();
    document.title = `${titles[viewName] || 'Beranda'} | ${db.familyName || CFG.APP_NAME}`;

    renderCurrentView();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function renderAll() {
    if (!state.user) return;
    renderHeader();
    renderPeriodSelector();
    renderUserFilterSelects();
    navigateTo(state.activeView);
  }

  function renderHeader() {
    const db = Store.loadDb();
    const name = state.user ? state.user.name : 'Keluarga';
    document.getElementById('header-avatar').textContent = name.charAt(0).toUpperCase();
    document.getElementById('header-family-name').textContent = db.familyName || CFG.APP_NAME;
    document.getElementById('header-greeting').textContent = 'Halo, ' + name;
    updateSyncStatusUi();
  }

  function updateSyncStatusUi() {
    const btn = document.getElementById('btn-header-sync');
    const txt = document.getElementById('header-sync-text');
    const badge = document.getElementById('sync-badge-status');
    btn.classList.remove('is-online', 'is-syncing');

    if (Sync.isSyncing()) {
      btn.classList.add('is-syncing');
      txt.textContent = 'Sinkron...';
      if (badge) badge.textContent = 'Menyinkronkan...';
    } else if (Sync.isConfigured()) {
      btn.classList.add('is-online');
      txt.textContent = navigator.onLine ? 'Cloud Aktif' : 'Offline';
      if (badge) badge.textContent = navigator.onLine ? 'Cloud Terhubung' : 'Menunggu Internet';
    } else {
      txt.textContent = 'Offline';
      if (badge) badge.textContent = 'Mode Offline';
    }
  }

  function renderPeriodSelector() {
    const db = Store.loadDb();
    const txs = getActiveTransactions(db);
    const months = new Set([getCurrentMonthKey(), state.selectedPeriod]);
    txs.forEach((t) => {
      if (t.date && t.date.length >= 7) months.add(t.date.slice(0, 7));
    });
    // Tambahkan 6 bulan terakhir agar mudah dinavigasi
    let cursor = getCurrentMonthKey();
    for (let i = 0; i < 6; i++) {
      months.add(cursor);
      cursor = shiftMonthKey(cursor, -1);
    }
    months.delete('ALL');

    const sorted = Array.from(months).sort().reverse();
    const sel = document.getElementById('period-select');
    sel.innerHTML = '';

    sorted.forEach((key) => {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = formatMonthLabel(key);
      sel.appendChild(opt);
    });
    const allOpt = document.createElement('option');
    allOpt.value = 'ALL';
    allOpt.textContent = 'Semua Waktu';
    sel.appendChild(allOpt);

    sel.value = state.selectedPeriod;
  }

  function renderUserFilterSelects() {
    const db = Store.loadDb();
    const names = new Set(db.users.map((u) => u.name));
    getActiveTransactions(db).forEach((t) => {
      if (t.recordedByName) names.add(t.recordedByName);
    });

    ['filter-masuk-user', 'filter-keluar-user'].forEach((id) => {
      const sel = document.getElementById(id);
      const prev = id === 'filter-masuk-user' ? state.masukUserFilter : state.keluarUserFilter;
      sel.innerHTML = '<option value="ALL">Semua Pencatat</option>';
      Array.from(names).sort().forEach((n) => {
        const opt = document.createElement('option');
        opt.value = n;
        opt.textContent = n;
        sel.appendChild(opt);
      });
      sel.value = prev;
    });
  }

  function renderCurrentView() {
    if (state.activeView === 'beranda') renderBeranda();
    else if (state.activeView === 'masuk') renderMasukView();
    else if (state.activeView === 'keluar') renderKeluarView();
    else if (state.activeView === 'pengaturan') renderPengaturanView();
  }

  // =========================================================================
  // 2. BERANDA
  // =========================================================================
  function renderBeranda() {
    const db = Store.loadDb();
    const allTxs = getActiveTransactions(db);
    const periodTxs = filterByPeriod(allTxs, state.selectedPeriod);

    const allIn = allTxs.filter((t) => t.type === 'in').reduce((s, t) => s + t.amount, 0);
    const allOut = allTxs.filter((t) => t.type === 'out').reduce((s, t) => s + t.amount, 0);
    const totalBalance = allIn - allOut;

    const pIn = periodTxs.filter((t) => t.type === 'in').reduce((s, t) => s + t.amount, 0);
    const pOut = periodTxs.filter((t) => t.type === 'out').reduce((s, t) => s + t.amount, 0);
    const pDiff = pIn - pOut;

    const balEl = document.getElementById('hero-total-balance');
    balEl.textContent = state.privacyHidden
      ? 'Rp ••••••'
      : (totalBalance < 0 ? '− ' : '') + formatRupiah(Math.abs(totalBalance), false);

    const deltaEl = document.getElementById('hero-period-delta');
    const pLabel = formatMonthLabel(state.selectedPeriod);
    deltaEl.textContent = state.privacyHidden
      ? `Selisih ${pLabel}: Rp ••••••`
      : `Selisih ${pLabel}: ${pDiff >= 0 ? '+' : '−'} ${formatRupiah(Math.abs(pDiff), false)}`;

    document.getElementById('hero-month-in').textContent = formatRupiah(pIn, true);
    document.getElementById('hero-month-out').textContent = formatRupiah(pOut, true);

    // Sync tombol mata privasi
    const privBtn = document.getElementById('btn-toggle-privacy');
    privBtn.setAttribute('aria-pressed', String(state.privacyHidden));
    privBtn.setAttribute('aria-label', state.privacyHidden ? 'Tampilkan nominal saldo' : 'Sembunyikan nominal saldo');
    privBtn.querySelector('.ic-eye').hidden = state.privacyHidden;
    privBtn.querySelector('.ic-eye-off').hidden = !state.privacyHidden;

    // Breakdown 5 Pos Uang Keluar (a-e)
    const breakdownWrap = document.getElementById('home-expense-breakdown');
    breakdownWrap.innerHTML = '';
    const periodOuts = periodTxs.filter((t) => t.type === 'out');

    CFG.EXPENSE_CATEGORIES.forEach((cat) => {
      const catTxs = periodOuts.filter((t) => t.category === cat.id);
      const sum = catTxs.reduce((s, t) => s + t.amount, 0);
      const pct = pOut > 0 ? Math.round((sum / pOut) * 100) : 0;

      let subHtml = '';
      if (cat.hasChildSub) {
        const kids = getSortedChildren(db, cat.childMode);
        if (kids.length > 0) {
          subHtml = '<div class="breakdown-sub-list">' + kids.map((k, idx) => {
            const kSum = catTxs.filter((t) => t.subChildId === k.id).reduce((s, t) => s + t.amount, 0);
            return `<span class="sub-pill tabular-nums">${idx + 1}. ${escapeHtml(k.name)}: ${escapeHtml(formatRupiah(kSum, true))}</span>`;
          }).join('') + '</div>';
        }
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'breakdown-item';
      btn.innerHTML = `
        <div class="breakdown-row">
          <div class="breakdown-name-wrap">
            <span class="cat-code-badge" style="background:${cat.softBg};color:${cat.color}">${escapeHtml(cat.code)}</span>
            <span class="breakdown-name">${escapeHtml(cat.label)}</span>
          </div>
          <span class="breakdown-val tabular-nums">${escapeHtml(formatRupiah(sum, true))}</span>
        </div>
        <div class="progress-track" aria-hidden="true">
          <div class="progress-fill" style="width:${pct}%;background:${cat.color}"></div>
        </div>
        ${subHtml}
      `;
      btn.addEventListener('click', () => {
        state.keluarCategoryFilter = cat.id;
        state.keluarChildFilter = 'ALL';
        navigateTo('keluar');
      });
      breakdownWrap.appendChild(btn);
    });

    // Akumulasi Tabungan Anak (Sepanjang Waktu)
    const savingsGrid = document.getElementById('home-savings-grid');
    savingsGrid.innerHTML = '';
    const tabunganKids = getSortedChildren(db, 'tabungan');
    if (tabunganKids.length === 0) {
      savingsGrid.innerHTML = '<p class="hint">Belum ada anak terdaftar pada Tabungan Anak.</p>';
    } else {
      const allTabunganTx = allTxs.filter((t) => t.type === 'out' && t.category === 'tabungan_anak');
      tabunganKids.forEach((kid, idx) => {
        const totalKid = allTabunganTx.filter((t) => t.subChildId === kid.id).reduce((s, t) => s + t.amount, 0);
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'child-stat-card';
        card.style.textAlign = 'left';
        card.innerHTML = `
          <span class="child-stat-num">Tabungan #${idx + 1}</span>
          <span class="child-stat-name">${escapeHtml(kid.name)}</span>
          <span class="child-stat-amount tabular-nums">${escapeHtml(formatRupiah(totalKid, true))}</span>
        `;
        card.addEventListener('click', () => {
          state.keluarCategoryFilter = 'tabungan_anak';
          state.keluarChildFilter = kid.id;
          navigateTo('keluar');
        });
        savingsGrid.appendChild(card);
      });
    }

    // Rekap Jajan Anak (Periode Aktif)
    document.getElementById('home-jajan-period-label').textContent = 'Periode ' + pLabel;
    const jajanGrid = document.getElementById('home-jajan-grid');
    jajanGrid.innerHTML = '';
    const jajanKids = getSortedChildren(db, 'jajan');
    if (jajanKids.length === 0) {
      jajanGrid.innerHTML = '<p class="hint">Belum ada anak terdaftar pada Jajan Anak.</p>';
    } else {
      const periodJajanTx = periodOuts.filter((t) => t.category === 'jajan_anak');
      jajanKids.forEach((kid, idx) => {
        const totalKid = periodJajanTx.filter((t) => t.subChildId === kid.id).reduce((s, t) => s + t.amount, 0);
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'child-stat-card';
        card.style.textAlign = 'left';
        card.innerHTML = `
          <span class="child-stat-num">Jajan #${idx + 1}</span>
          <span class="child-stat-name">${escapeHtml(kid.name)}</span>
          <span class="child-stat-amount is-jajan tabular-nums">${escapeHtml(formatRupiah(totalKid, true))}</span>
        `;
        card.addEventListener('click', () => {
          state.keluarCategoryFilter = 'jajan_anak';
          state.keluarChildFilter = kid.id;
          navigateTo('keluar');
        });
        jajanGrid.appendChild(card);
      });
    }

    // 5 Transaksi Terbaru
    const recentWrap = document.getElementById('home-recent-list');
    recentWrap.innerHTML = '';
    const sortedRecent = [...periodTxs].sort((a, b) => {
      const d = String(b.date).localeCompare(String(a.date));
      return d !== 0 ? d : String(b.createdAt).localeCompare(String(a.createdAt));
    });
    document.getElementById('home-recent-count').textContent = sortedRecent.length + ' catatan';

    if (sortedRecent.length === 0) {
      recentWrap.innerHTML = `
        <div class="empty-state">
          <p>Belum ada catatan transaksi pada periode <strong>${escapeHtml(pLabel)}</strong>.</p>
          <button type="button" class="btn btn-sm btn-primary" id="btn-empty-first-tx">+ Catat Transaksi Pertama</button>
        </div>
      `;
      const firstBtn = document.getElementById('btn-empty-first-tx');
      if (firstBtn) firstBtn.addEventListener('click', () => openTxModal({ type: 'in' }));
    } else {
      sortedRecent.slice(0, 6).forEach((tx) => {
        recentWrap.appendChild(buildTxItemElement(tx, true));
      });
    }
  }

  // =========================================================================
  // 3. CATATAN UANG MASUK
  // =========================================================================
  function renderMasukView() {
    const db = Store.loadDb();
    let list = filterByPeriod(getActiveTransactions(db), state.selectedPeriod).filter((t) => t.type === 'in');

    if (state.masukUserFilter !== 'ALL') {
      list = list.filter((t) => t.recordedByName === state.masukUserFilter);
    }
    const q = state.masukSearch.trim().toLowerCase();
    if (q) {
      list = list.filter((t) =>
        (t.source || '').toLowerCase().includes(q) ||
        (t.note || '').toLowerCase().includes(q) ||
        (t.recordedByName || '').toLowerCase().includes(q)
      );
    }

    const total = list.reduce((s, t) => s + t.amount, 0);
    document.getElementById('masuk-summary-count').textContent = `${list.length} transaksi • ${formatMonthLabel(state.selectedPeriod)}`;
    document.getElementById('masuk-summary-total').textContent = formatRupiah(total, true);

    renderGroupedTxList(
      document.getElementById('masuk-list'),
      list,
      'Belum ada catatan uang masuk pada filter ini.',
      () => openTxModal({ type: 'in' }),
      '+ Catat Uang Masuk'
    );
  }

  // =========================================================================
  // 4. CATATAN UANG KELUAR (5 POS + SUB ANAK)
  // =========================================================================
  function renderKeluarView() {
    const db = Store.loadDb();
    const periodOutAll = filterByPeriod(getActiveTransactions(db), state.selectedPeriod).filter((t) => t.type === 'out');

    // Render 5 Category Chips + Semua
    const chipWrap = document.getElementById('keluar-category-chips');
    chipWrap.innerHTML = '';

    const makeChip = (label, isActive, onClick) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'filter-chip' + (isActive ? ' is-active' : '');
      btn.textContent = label;
      btn.addEventListener('click', onClick);
      return btn;
    };

    chipWrap.appendChild(makeChip('Semua', state.keluarCategoryFilter === 'ALL', () => {
      state.keluarCategoryFilter = 'ALL';
      state.keluarChildFilter = 'ALL';
      renderKeluarView();
    }));

    CFG.EXPENSE_CATEGORIES.forEach((cat) => {
      chipWrap.appendChild(makeChip(`${cat.code}. ${cat.label}`, state.keluarCategoryFilter === cat.id, () => {
        state.keluarCategoryFilter = cat.id;
        state.keluarChildFilter = 'ALL';
        renderKeluarView();
      }));
    });

    // Sub-Filter Anak jika b. Tabungan Anak atau c. Jajan Anak dipilih
    const activeCat = CFG.EXPENSE_CATEGORIES.find((c) => c.id === state.keluarCategoryFilter);
    const subWrap = document.getElementById('keluar-child-filter-wrap');
    if (activeCat && activeCat.hasChildSub) {
      subWrap.hidden = false;
      document.getElementById('keluar-child-filter-title').textContent =
        activeCat.childMode === 'tabungan' ? 'Sub-Menu Tabungan Anak:' : 'Sub-Menu Jajan Anak:';

      const kids = getSortedChildren(db, activeCat.childMode);
      const childChips = document.getElementById('keluar-child-chips');
      childChips.innerHTML = '';

      childChips.appendChild(makeChip('Semua Anak', state.keluarChildFilter === 'ALL', () => {
        state.keluarChildFilter = 'ALL';
        renderKeluarView();
      }));

      kids.forEach((kid, idx) => {
        const kidSum = periodOutAll
          .filter((t) => t.category === activeCat.id && t.subChildId === kid.id)
          .reduce((s, t) => s + t.amount, 0);
        const label = `${idx + 1}. ${kid.name} (${formatRupiah(kidSum, true)})`;
        childChips.appendChild(makeChip(label, state.keluarChildFilter === kid.id, () => {
          state.keluarChildFilter = kid.id;
          renderKeluarView();
        }));
      });
    } else {
      subWrap.hidden = true;
    }

    // Terapkan semua filter
    let list = periodOutAll;
    if (state.keluarCategoryFilter !== 'ALL') {
      list = list.filter((t) => t.category === state.keluarCategoryFilter);
    }
    if (state.keluarChildFilter !== 'ALL') {
      list = list.filter((t) => t.subChildId === state.keluarChildFilter);
    }
    if (state.keluarUserFilter !== 'ALL') {
      list = list.filter((t) => t.recordedByName === state.keluarUserFilter);
    }
    const q = state.keluarSearch.trim().toLowerCase();
    if (q) {
      list = list.filter((t) => {
        const catObj = getCategoryObj(t.category);
        return (
          catObj.label.toLowerCase().includes(q) ||
          (t.subChildName || '').toLowerCase().includes(q) ||
          (t.note || '').toLowerCase().includes(q) ||
          (t.recordedByName || '').toLowerCase().includes(q)
        );
      });
    }

    const total = list.reduce((s, t) => s + t.amount, 0);
    document.getElementById('keluar-summary-count').textContent = `${list.length} transaksi • ${formatMonthLabel(state.selectedPeriod)}`;
    document.getElementById('keluar-summary-total').textContent = formatRupiah(total, true);

    renderGroupedTxList(
      document.getElementById('keluar-list'),
      list,
      'Belum ada catatan uang keluar pada filter ini.',
      () => openTxModal({
        type: 'out',
        category: state.keluarCategoryFilter !== 'ALL' ? state.keluarCategoryFilter : 'dapur',
        subChildId: state.keluarChildFilter !== 'ALL' ? state.keluarChildFilter : ''
      }),
      '+ Catat Uang Keluar'
    );
  }

  // =========================================================================
  // Komponen Daftar Transaksi Berkelompok per Tanggal
  // =========================================================================
  function renderGroupedTxList(container, txs, emptyMsg, onAddClick, addBtnLabel) {
    container.innerHTML = '';
    if (txs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.innerHTML = `<p>${escapeHtml(emptyMsg)}</p>`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm btn-primary';
      btn.textContent = addBtnLabel;
      btn.addEventListener('click', onAddClick);
      empty.appendChild(btn);
      container.appendChild(empty);
      return;
    }

    const sorted = [...txs].sort((a, b) => {
      const d = String(b.date).localeCompare(String(a.date));
      return d !== 0 ? d : String(b.createdAt).localeCompare(String(a.createdAt));
    });

    const groups = new Map();
    sorted.forEach((t) => {
      const k = t.date || 'Tanpa Tanggal';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(t);
    });

    groups.forEach((items, dateKey) => {
      const dayTotal = items.reduce((s, t) => s + t.amount, 0);
      const isIncomeOnly = items.every((t) => t.type === 'in');
      const groupEl = document.createElement('article');
      groupEl.className = 'tx-date-group';

      const head = document.createElement('div');
      head.className = 'tx-date-head';
      head.innerHTML = `
        <span>${escapeHtml(formatDateHeading(dateKey))}</span>
        <span class="tabular-nums">${isIncomeOnly ? '+' : '−'} ${escapeHtml(formatRupiah(dayTotal, true))}</span>
      `;

      const listEl = document.createElement('div');
      listEl.className = 'tx-list';
      items.forEach((tx) => listEl.appendChild(buildTxItemElement(tx, false)));

      groupEl.appendChild(head);
      groupEl.appendChild(listEl);
      container.appendChild(groupEl);
    });
  }

  function buildTxItemElement(tx, showDateMeta) {
    const item = document.createElement('div');
    item.className = 'tx-item';

    const isIn = tx.type === 'in';
    const cat = isIn ? null : getCategoryObj(tx.category);
    const badgeBg = isIn ? 'var(--income-soft)' : cat.softBg;
    const badgeColor = isIn ? 'var(--income)' : cat.color;
    const badgeText = isIn ? '+' : cat.code.toUpperCase();

    const title = isIn
      ? (tx.source || 'Uang Masuk')
      : (cat.label + (tx.subChildName ? ' — ' + tx.subChildName : ''));

    const metaChips = [];
    if (showDateMeta && tx.date) metaChips.push(tx.date);
    metaChips.push(getMethodLabel(tx.method));
    if (tx.recordedByName) metaChips.push('Oleh: ' + tx.recordedByName);

    item.innerHTML = `
      <div class="tx-left">
        <div class="tx-icon-pill" style="background:${badgeBg};color:${badgeColor}" aria-hidden="true">${escapeHtml(badgeText)}</div>
        <div class="tx-info">
          <div class="tx-title">${escapeHtml(title)}</div>
          ${tx.note ? `<div class="tx-note">${escapeHtml(tx.note)}</div>` : ''}
          <div class="tx-meta">${metaChips.map((m) => `<span class="meta-chip">${escapeHtml(m)}</span>`).join('')}</div>
        </div>
      </div>
      <div class="tx-right">
        <div class="tx-amount tabular-nums ${isIn ? 'is-in' : 'is-out'}">${isIn ? '+' : '−'} ${escapeHtml(formatRupiah(tx.amount, true))}</div>
        <div class="tx-actions">
          <button type="button" class="tx-action-btn" data-act="edit" aria-label="Edit catatan ${escapeHtml(title)}">Edit</button>
          <button type="button" class="tx-action-btn is-del" data-act="del" aria-label="Hapus catatan ${escapeHtml(title)}">Hapus</button>
        </div>
      </div>
    `;

    item.querySelector('[data-act="edit"]').addEventListener('click', () => openTxModal(tx));
    item.querySelector('[data-act="del"]').addEventListener('click', async () => {
      const ok = await confirmDialog(
        'Hapus Catatan?',
        `Catatan "${title}" sebesar ${formatRupiah(tx.amount, false)} akan dihapus dari buku keuangan.`,
        'Ya, Hapus'
      );
      if (!ok) return;
      Store.softDeleteTransaction(tx.id);
      renderPeriodSelector();
      renderCurrentView();
      showToast('Catatan berhasil dihapus.', 'success');
      if (Sync.isConfigured() && navigator.onLine) triggerBackgroundSync(true);
    });

    return item;
  }

  // =========================================================================
  // Modal Tambah / Edit Transaksi
  // =========================================================================
  function openTxModal(preset) {
    const dlg = document.getElementById('dialog-tx');
    const isEdit = Boolean(preset && preset.id);
    const type = preset && preset.type === 'in' ? 'in' : 'out';

    document.getElementById('dialog-tx-title').textContent = isEdit
      ? 'Edit Catatan Transaksi'
      : (type === 'in' ? 'Catat Uang Masuk' : 'Catat Uang Keluar');

    document.getElementById('tx-id').value = isEdit ? preset.id : '';
    document.getElementById('tx-type').value = type;
    document.getElementById('tx-amount').value = isEdit ? formatThousandsInput(String(preset.amount)) : '';
    document.getElementById('tx-date').value = (preset && preset.date) || getTodayIso();
    document.getElementById('tx-note').value = (preset && preset.note) || '';
    document.getElementById('tx-form-alert').hidden = true;
    document.getElementById('tx-amount-err').hidden = true;
    document.getElementById('tx-child-err').hidden = true;
    document.getElementById('tx-amount').removeAttribute('aria-invalid');

    // Isi dropdown Sumber Uang Masuk
    const srcSel = document.getElementById('tx-source');
    srcSel.innerHTML = CFG.INCOME_SOURCES.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
    srcSel.value = (preset && preset.source && CFG.INCOME_SOURCES.includes(preset.source)) ? preset.source : CFG.INCOME_SOURCES[0];

    // Isi dropdown Metode Pembayaran
    const methodSel = document.getElementById('tx-method');
    methodSel.innerHTML = CFG.PAYMENT_METHODS.map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.label)}</option>`).join('');
    methodSel.value = (preset && preset.method) || 'tunai';

    // Render 5 radio kategori Uang Keluar
    const selectedCat = (preset && preset.category) || 'dapur';
    renderExpenseCategoryRadios(selectedCat);

    // Terapkan tipe & sub-anak
    applyTxModalType(type, selectedCat, (preset && preset.subChildId) || '');

    dlg.showModal();
    setTimeout(() => document.getElementById('tx-amount').focus(), 40);
  }

  function renderExpenseCategoryRadios(selectedCatId) {
    const wrap = document.getElementById('tx-expense-cat-grid');
    wrap.innerHTML = '';
    CFG.EXPENSE_CATEGORIES.forEach((cat) => {
      const lbl = document.createElement('label');
      lbl.className = 'cat-radio-card';
      const checked = cat.id === selectedCatId ? 'checked' : '';
      lbl.innerHTML = `
        <input type="radio" name="expenseCategory" value="${escapeHtml(cat.id)}" ${checked}>
        <span class="cat-code-badge" style="background:${cat.softBg};color:${cat.color}">${escapeHtml(cat.code)}</span>
        <span>${escapeHtml(cat.label)}</span>
      `;
      lbl.querySelector('input').addEventListener('change', (e) => {
        if (e.target.checked) updateTxExpenseCategoryExtras(cat.id, '');
      });
      wrap.appendChild(lbl);
    });
  }

  function applyTxModalType(type, categoryId, selectedChildId) {
    document.getElementById('tx-type').value = type;
    const isIn = type === 'in';
    document.getElementById('seg-type-in').classList.toggle('is-active', isIn);
    document.getElementById('seg-type-out').classList.toggle('is-active', !isIn);

    const isEdit = Boolean(document.getElementById('tx-id').value);
    if (!isEdit) {
      document.getElementById('dialog-tx-title').textContent = isIn ? 'Catat Uang Masuk' : 'Catat Uang Keluar';
    }

    document.getElementById('tx-income-fields').hidden = !isIn;
    document.getElementById('tx-expense-fields').hidden = isIn;

    // Quick nominal chips
    const presets = isIn
      ? [100000, 500000, 1000000, 3000000, 5000000]
      : [10000, 20000, 50000, 100000, 250000, 500000];
    const quickWrap = document.getElementById('tx-quick-amounts');
    quickWrap.innerHTML = '';
    presets.forEach((val) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'amt-chip';
      btn.textContent = val >= 1000000 ? (val / 1000000) + ' jt' : (val / 1000) + ' rb';
      btn.addEventListener('click', () => {
        const inp = document.getElementById('tx-amount');
        inp.value = formatThousandsInput(String(val));
        inp.removeAttribute('aria-invalid');
        document.getElementById('tx-amount-err').hidden = true;
      });
      quickWrap.appendChild(btn);
    });

    if (!isIn) {
      const chosenCat = categoryId || (document.querySelector('input[name="expenseCategory"]:checked')?.value) || 'dapur';
      updateTxExpenseCategoryExtras(chosenCat, selectedChildId);
    }
  }

  function updateTxExpenseCategoryExtras(catId, selectedChildId) {
    const cat = getCategoryObj(catId);
    const childWrap = document.getElementById('tx-child-wrap');
    const cicilanHint = document.getElementById('tx-cicilan-hint');
    document.getElementById('tx-child-err').hidden = true;

    cicilanHint.hidden = cat.id !== 'cicilan';

    if (!cat.hasChildSub) {
      childWrap.hidden = true;
      return;
    }

    childWrap.hidden = false;
    document.getElementById('tx-child-label').innerHTML =
      (cat.childMode === 'tabungan' ? 'Pilih Anak (Tabungan Anak)' : 'Pilih Anak (Jajan Anak)') +
      ' <span class="req" aria-hidden="true">*</span>';

    const db = Store.loadDb();
    const kids = getSortedChildren(db, cat.childMode);
    const radioList = document.getElementById('tx-child-radio-list');
    radioList.innerHTML = '';

    if (kids.length === 0) {
      radioList.innerHTML = '<p class="hint">Belum ada anak untuk pos ini. Klik "Ubah nama anak" untuk menambah.</p>';
      return;
    }

    const defaultId = selectedChildId && kids.some((k) => k.id === selectedChildId)
      ? selectedChildId
      : kids[0].id;

    kids.forEach((kid, idx) => {
      const lbl = document.createElement('label');
      lbl.className = 'child-radio-pill';
      const checked = kid.id === defaultId ? 'checked' : '';
      lbl.innerHTML = `
        <input type="radio" name="subChildId" value="${escapeHtml(kid.id)}" ${checked}>
        <span>${idx + 1}. ${escapeHtml(kid.name)}</span>
      `;
      radioList.appendChild(lbl);
    });
  }

  function handleTxSubmit(e) {
    e.preventDefault();
    const db = Store.loadDb();
    const type = document.getElementById('tx-type').value === 'in' ? 'in' : 'out';
    const rawAmt = formatDigitsOnly(document.getElementById('tx-amount').value);
    const amount = Number(rawAmt || 0);
    const dateVal = document.getElementById('tx-date').value || getTodayIso();
    const methodVal = document.getElementById('tx-method').value || 'tunai';
    const noteVal = document.getElementById('tx-note').value.trim();
    const idVal = document.getElementById('tx-id').value;

    const amtInp = document.getElementById('tx-amount');
    const amtErr = document.getElementById('tx-amount-err');
    const childErr = document.getElementById('tx-child-err');
    amtErr.hidden = true;
    childErr.hidden = true;

    if (!amount || amount <= 0) {
      amtInp.setAttribute('aria-invalid', 'true');
      amtErr.textContent = 'Masukkan nominal uang lebih besar dari Rp 0.';
      amtErr.hidden = false;
      amtInp.focus();
      return;
    }

    let category = '';
    let subChildId = '';
    let subChildName = '';
    let source = '';

    if (type === 'in') {
      source = document.getElementById('tx-source').value || 'Lainnya';
    } else {
      const checkedCat = document.querySelector('input[name="expenseCategory"]:checked');
      category = checkedCat ? checkedCat.value : 'dapur';
      const catObj = getCategoryObj(category);
      if (catObj.hasChildSub) {
        const checkedKid = document.querySelector('input[name="subChildId"]:checked');
        if (!checkedKid) {
          childErr.textContent = 'Pilih salah satu anak terlebih dahulu.';
          childErr.hidden = false;
          return;
        }
        subChildId = checkedKid.value;
        const kidObj = db.children.find((c) => c.id === subChildId);
        subChildName = kidObj ? kidObj.name : '';
      }
    }

    Store.upsertTransaction({
      id: idVal || undefined,
      type,
      date: dateVal,
      amount,
      category,
      subChildId,
      subChildName,
      source,
      method: methodVal,
      note: noteVal
    }, state.user);

    // Pindah periode bila user mencatat di bulan berbeda (kecuali mode ALL)
    if (state.selectedPeriod !== 'ALL' && dateVal.slice(0, 7) !== state.selectedPeriod) {
      state.selectedPeriod = dateVal.slice(0, 7);
    }

    document.getElementById('dialog-tx').close();
    renderPeriodSelector();
    renderUserFilterSelects();
    renderCurrentView();
    showToast(idVal ? 'Catatan berhasil diperbarui.' : 'Catatan berhasil disimpan!', 'success');

    if (Sync.isConfigured() && navigator.onLine) {
      triggerBackgroundSync(true);
    }
  }

  // =========================================================================
  // 5. PENGATURAN (KELOLA ANAK, AKUN, SYNC, EKSPOR, TEMA)
  // =========================================================================
  function renderPengaturanView() {
    const db = Store.loadDb();

    document.getElementById('input-family-name').value = db.familyName || 'Keuangan Keluarga';
    document.getElementById('settings-session-info').textContent =
      `Masuk sebagai ${state.user.name} (@${state.user.username} • ${state.user.role})`;

    // Daftar Anak
    const kidsWrap = document.getElementById('settings-children-list');
    kidsWrap.innerHTML = '';
    const kids = getSortedChildren(db);
    let tabIdx = 0;
    let jajIdx = 0;

    if (kids.length === 0) {
      kidsWrap.innerHTML = '<p class="hint">Belum ada daftar anak. Klik "+ Tambah Anak".</p>';
    } else {
      kids.forEach((kid) => {
        if (kid.inTabungan) tabIdx++;
        if (kid.inJajan) jajIdx++;
        const tags = [];
        if (kid.inTabungan) tags.push(`<span class="tag-badge">Tabungan #${tabIdx}</span>`);
        if (kid.inJajan) tags.push(`<span class="tag-badge is-jajan">Jajan #${jajIdx}</span>`);
        if (!kid.inTabungan && !kid.inJajan) tags.push('<span class="tag-badge is-muted">Tidak tampil di menu</span>');

        const row = document.createElement('div');
        row.className = 'manage-row';
        row.innerHTML = `
          <div class="manage-row-info">
            <span class="manage-row-title">${escapeHtml(kid.name)}</span>
            <div class="manage-row-tags">${tags.join('')}</div>
          </div>
          <div class="tx-actions">
            <button type="button" class="tx-action-btn" data-act="edit">Edit</button>
            <button type="button" class="tx-action-btn is-del" data-act="del">Hapus</button>
          </div>
        `;
        row.querySelector('[data-act="edit"]').addEventListener('click', () => openChildModal(kid));
        row.querySelector('[data-act="del"]').addEventListener('click', async () => {
          const ok = await confirmDialog(
            'Hapus Daftar Anak?',
            `"${kid.name}" akan dihapus dari pilihan anak. Catatan transaksi lama yang sudah ada tetap aman.`,
            'Ya, Hapus'
          );
          if (!ok) return;
          Store.deleteChild(kid.id);
          renderPengaturanView();
          showToast('Data anak dihapus.', 'success');
          if (Sync.isConfigured() && navigator.onLine) triggerBackgroundSync(true);
        });
        kidsWrap.appendChild(row);
      });
    }

    // Daftar Akun Login Keluarga
    const usersWrap = document.getElementById('settings-users-list');
    usersWrap.innerHTML = '';
    db.users.forEach((u) => {
      const isMe = state.user && u.id === state.user.id;
      const row = document.createElement('div');
      row.className = 'manage-row';
      row.innerHTML = `
        <div class="manage-row-info">
          <span class="manage-row-title">${escapeHtml(u.name)} ${isMe ? '(Sedang Aktif)' : ''}</span>
          <div class="manage-row-tags">
            <span class="tag-badge is-muted">@${escapeHtml(u.username)}</span>
            <span class="tag-badge">${escapeHtml(u.role)}</span>
            ${u.isDefaultPass ? '<span class="tag-badge is-jajan">PIN Awal</span>' : ''}
          </div>
        </div>
        <div class="tx-actions">
          <button type="button" class="tx-action-btn" data-act="edit">Edit / PIN</button>
          ${!isMe ? '<button type="button" class="tx-action-btn is-del" data-act="del">Hapus</button>' : ''}
        </div>
      `;
      row.querySelector('[data-act="edit"]').addEventListener('click', () => openUserModal(u));
      const delBtn = row.querySelector('[data-act="del"]');
      if (delBtn) {
        delBtn.addEventListener('click', async () => {
          const ok = await confirmDialog('Hapus Akun Keluarga?', `Akun "${u.name}" (@${u.username}) tidak akan bisa login lagi di HP ini.`, 'Ya, Hapus');
          if (!ok) return;
          const res = Store.deleteUser(u.id);
          if (!res.ok) showToast(res.message, 'error');
          else {
            renderPengaturanView();
            showToast('Akun keluarga dihapus.', 'success');
          }
        });
      }
      usersWrap.appendChild(row);
    });

    // Konfigurasi Sinkronisasi GAS
    document.getElementById('input-gas-url').value = (db.syncConfig && db.syncConfig.gasUrl) || '';
    document.getElementById('input-sync-key').value = (db.syncConfig && db.syncConfig.syncKey) || '';
    document.getElementById('sync-last-info').textContent = db.lastSyncAt
      ? 'Terakhir sinkron: ' + new Date(db.lastSyncAt).toLocaleString('id-ID')
      : 'Belum pernah sinkronisasi ke Google Sheets.';
    updateSyncStatusUi();

    // Tema warna
    const pref = Store.getColorSchemePreference();
    document.querySelectorAll('input[name="colorScheme"]').forEach((r) => {
      r.checked = r.value === pref;
    });
  }

  // Modal Anak
  function openChildModal(kid) {
    const dlg = document.getElementById('dialog-child');
    const isEdit = Boolean(kid && kid.id);
    document.getElementById('dialog-child-title').textContent = isEdit ? 'Edit Data Anak' : 'Tambah Anak';
    document.getElementById('child-id').value = isEdit ? kid.id : '';
    document.getElementById('child-name').value = isEdit ? kid.name : '';
    document.getElementById('child-in-tabungan').checked = isEdit ? !!kid.inTabungan : true;
    document.getElementById('child-in-jajan').checked = isEdit ? !!kid.inJajan : true;
    document.getElementById('child-name-err').hidden = true;
    dlg.showModal();
    setTimeout(() => document.getElementById('child-name').focus(), 40);
  }

  function handleChildSubmit(e) {
    e.preventDefault();
    const nameInp = document.getElementById('child-name');
    const err = document.getElementById('child-name-err');
    const name = nameInp.value.trim();
    if (!name) {
      err.textContent = 'Nama panggilan anak wajib diisi.';
      err.hidden = false;
      nameInp.focus();
      return;
    }
    Store.upsertChild({
      id: document.getElementById('child-id').value || undefined,
      name,
      inTabungan: document.getElementById('child-in-tabungan').checked,
      inJajan: document.getElementById('child-in-jajan').checked
    });
    document.getElementById('dialog-child').close();
    renderCurrentView();
    showToast('Daftar anak berhasil disimpan.', 'success');
    if (Sync.isConfigured() && navigator.onLine) triggerBackgroundSync(true);
  }

  // Modal Akun Pengguna
  function openUserModal(u) {
    const dlg = document.getElementById('dialog-user');
    const isEdit = Boolean(u && u.id);
    document.getElementById('dialog-user-title').textContent = isEdit ? 'Edit Akun & Ganti PIN' : 'Tambah Akun Keluarga';
    document.getElementById('user-id').value = isEdit ? u.id : '';
    document.getElementById('user-name').value = isEdit ? u.name : '';
    document.getElementById('user-username').value = isEdit ? u.username : '';
    document.getElementById('user-role').value = isEdit ? u.role : 'Orang Tua';
    document.getElementById('user-password').value = '';
    document.getElementById('user-password-label').innerHTML = isEdit
      ? 'PIN / Sandi Baru (Opsional)'
      : 'PIN / Kata Sandi <span class="req" aria-hidden="true">*</span>';
    document.getElementById('user-form-alert').hidden = true;
    dlg.showModal();
    setTimeout(() => document.getElementById('user-name').focus(), 40);
  }

  function handleUserSubmit(e) {
    e.preventDefault();
    const alertBox = document.getElementById('user-form-alert');
    alertBox.hidden = true;

    const idVal = document.getElementById('user-id').value;
    const nameVal = document.getElementById('user-name').value.trim();
    const unameVal = document.getElementById('user-username').value.trim();
    const roleVal = document.getElementById('user-role').value;
    const passVal = document.getElementById('user-password').value;

    if (!nameVal || !unameVal) {
      alertBox.textContent = 'Nama tampilan dan username wajib diisi.';
      alertBox.hidden = false;
      return;
    }

    const res = Store.upsertUser({
      id: idVal || undefined,
      name: nameVal,
      username: unameVal,
      role: roleVal,
      password: passVal
    });

    if (!res.ok) {
      alertBox.textContent = res.message;
      alertBox.hidden = false;
      return;
    }

    // Jika mengedit akun yang sedang aktif, perbarui state & header
    if (state.user && res.user.id === state.user.id) {
      state.user = {
        id: res.user.id,
        username: res.user.username,
        name: res.user.name,
        role: res.user.role
      };
      renderHeader();
    }

    document.getElementById('dialog-user').close();
    renderUserFilterSelects();
    renderPengaturanView();
    showToast(idVal ? 'Akun keluarga diperbarui.' : 'Akun baru berhasil dibuat.', 'success');
  }

  // =========================================================================
  // Sinkronisasi Cloud Google Sheets
  // =========================================================================
  async function triggerBackgroundSync(silent) {
    updateSyncStatusUi();
    const btnNow = document.getElementById('btn-sync-now');
    if (btnNow) btnNow.disabled = true;

    const result = await Sync.syncNow();

    if (btnNow) btnNow.disabled = false;
    updateSyncStatusUi();

    if (result.ok) {
      renderHeader();
      renderPeriodSelector();
      renderUserFilterSelects();
      renderCurrentView();
      if (!silent) showToast(result.message, 'success');
    } else if (!silent) {
      showToast(result.message, result.offline ? 'success' : 'error');
    }
  }

  // =========================================================================
  // Event Binding & Inisialisasi
  // =========================================================================
  function bindPasswordToggle(btnId, inputId) {
    const btn = document.getElementById(btnId);
    const inp = document.getElementById(inputId);
    if (!btn || !inp) return;
    btn.addEventListener('click', () => {
      const showing = inp.type === 'text';
      inp.type = showing ? 'password' : 'text';
      btn.setAttribute('aria-pressed', String(!showing));
      btn.setAttribute('aria-label', showing ? 'Tampilkan sandi' : 'Sembunyikan sandi');
      btn.querySelector('.ic-eye').hidden = !showing;
      btn.querySelector('.ic-eye-off').hidden = showing;
    });
  }

  function bindEvents() {
    initDialogBehaviors();

    // Login
    document.getElementById('login-form').addEventListener('submit', handleLoginSubmit);
    ['login-username', 'login-password'].forEach((id) => {
      document.getElementById(id).addEventListener('input', clearLoginErrors);
    });
    bindPasswordToggle('btn-toggle-login-pass', 'login-password');
    bindPasswordToggle('btn-toggle-sync-key', 'input-sync-key');

    // Header & Bottom Nav
    document.getElementById('btn-header-logout').addEventListener('click', handleLogout);
    document.getElementById('btn-settings-logout').addEventListener('click', handleLogout);
    document.getElementById('btn-header-sync').addEventListener('click', () => {
      if (Sync.isConfigured()) triggerBackgroundSync(false);
      else navigateTo('pengaturan');
    });

    document.querySelectorAll('.bottom-nav .nav-item').forEach((btn) => {
      btn.addEventListener('click', () => navigateTo(btn.getAttribute('data-nav')));
    });

    // Period Bar
    document.getElementById('period-select').addEventListener('change', (e) => {
      state.selectedPeriod = e.target.value;
      renderCurrentView();
    });
    document.getElementById('btn-prev-month').addEventListener('click', () => {
      state.selectedPeriod = shiftMonthKey(state.selectedPeriod, -1);
      renderPeriodSelector();
      renderCurrentView();
    });
    document.getElementById('btn-next-month').addEventListener('click', () => {
      state.selectedPeriod = shiftMonthKey(state.selectedPeriod, 1);
      renderPeriodSelector();
      renderCurrentView();
    });

    // Beranda actions
    document.getElementById('btn-toggle-privacy').addEventListener('click', () => {
      state.privacyHidden = !state.privacyHidden;
      Store.setPrivacyHidden(state.privacyHidden);
      renderBeranda();
    });
    document.getElementById('btn-quick-in').addEventListener('click', () => openTxModal({ type: 'in' }));
    document.getElementById('btn-quick-out').addEventListener('click', () => openTxModal({ type: 'out', category: 'dapur' }));
    document.getElementById('btn-goto-out-all').addEventListener('click', () => {
      state.keluarCategoryFilter = 'ALL';
      state.keluarChildFilter = 'ALL';
      navigateTo('keluar');
    });
    document.getElementById('btn-goto-jajan').addEventListener('click', () => {
      state.keluarCategoryFilter = 'jajan_anak';
      state.keluarChildFilter = 'ALL';
      navigateTo('keluar');
    });

    const jumpManageChildren = () => {
      const txDlg = document.getElementById('dialog-tx');
      if (txDlg && txDlg.open) txDlg.close();
      navigateTo('pengaturan');
      setTimeout(() => {
        const card = document.getElementById('card-manage-children');
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    };
    document.getElementById('btn-home-manage-children').addEventListener('click', jumpManageChildren);
    document.getElementById('btn-keluar-manage-children').addEventListener('click', jumpManageChildren);
    document.getElementById('btn-tx-manage-children').addEventListener('click', jumpManageChildren);

    // Masuk & Keluar views
    document.getElementById('btn-add-masuk').addEventListener('click', () => openTxModal({ type: 'in' }));
    document.getElementById('btn-add-keluar').addEventListener('click', () => openTxModal({
      type: 'out',
      category: state.keluarCategoryFilter !== 'ALL' ? state.keluarCategoryFilter : 'dapur',
      subChildId: state.keluarChildFilter !== 'ALL' ? state.keluarChildFilter : ''
    }));

    document.getElementById('search-masuk').addEventListener('input', (e) => {
      state.masukSearch = e.target.value;
      renderMasukView();
    });
    document.getElementById('filter-masuk-user').addEventListener('change', (e) => {
      state.masukUserFilter = e.target.value;
      renderMasukView();
    });
    document.getElementById('search-keluar').addEventListener('input', (e) => {
      state.keluarSearch = e.target.value;
      renderKeluarView();
    });
    document.getElementById('filter-keluar-user').addEventListener('change', (e) => {
      state.keluarUserFilter = e.target.value;
      renderKeluarView();
    });

    // Modal Transaksi
    document.getElementById('form-tx').addEventListener('submit', handleTxSubmit);
    document.getElementById('seg-type-in').addEventListener('click', () => applyTxModalType('in', '', ''));
    document.getElementById('seg-type-out').addEventListener('click', () => applyTxModalType('out', '', ''));
    document.getElementById('tx-amount').addEventListener('input', (e) => {
      e.target.value = formatThousandsInput(e.target.value);
      e.target.removeAttribute('aria-invalid');
      document.getElementById('tx-amount-err').hidden = true;
    });

    // Pengaturan: Profil, Anak, User, Sync
    document.getElementById('form-family-profile').addEventListener('submit', (e) => {
      e.preventDefault();
      Store.setFamilyName(document.getElementById('input-family-name').value);
      renderHeader();
      showToast('Nama keluarga diperbarui.', 'success');
      if (Sync.isConfigured() && navigator.onLine) triggerBackgroundSync(true);
    });

    document.getElementById('btn-add-child').addEventListener('click', () => openChildModal(null));
    document.getElementById('form-child').addEventListener('submit', handleChildSubmit);

    document.getElementById('btn-add-user').addEventListener('click', () => openUserModal(null));
    document.getElementById('form-user').addEventListener('submit', handleUserSubmit);

    document.getElementById('form-sync-config').addEventListener('submit', (e) => {
      e.preventDefault();
      const url = document.getElementById('input-gas-url').value.trim();
      const key = document.getElementById('input-sync-key').value.trim();
      Store.setSyncConfig(url, key);
      updateSyncStatusUi();
      showToast(url && key ? 'Konfigurasi Google Sheets disimpan.' : 'Mode Offline lokal aktif.', 'success');
    });

    document.getElementById('btn-sync-now').addEventListener('click', () => {
      const url = document.getElementById('input-gas-url').value.trim();
      const key = document.getElementById('input-sync-key').value.trim();
      Store.setSyncConfig(url, key);
      triggerBackgroundSync(false);
    });

    // Ekspor & Backup
    document.getElementById('btn-export-pdf').addEventListener('click', () => {
      const db = Store.loadDb();
      const list = filterByPeriod(getActiveTransactions(db), state.selectedPeriod);
      Exporter.printMonthlyReport(list, formatMonthLabel(state.selectedPeriod), db.familyName);
    });

    document.getElementById('btn-export-csv').addEventListener('click', () => {
      const db = Store.loadDb();
      const list = filterByPeriod(getActiveTransactions(db), state.selectedPeriod);
      Exporter.exportCsv(list, formatMonthLabel(state.selectedPeriod), db.familyName);
      showToast('Laporan Excel (.csv) siap disimpan.', 'success');
    });

    document.getElementById('btn-backup-json').addEventListener('click', () => {
      Exporter.exportJsonBackup();
      showToast('File cadangan (.json) berhasil dibuat.', 'success');
    });

    const restoreInput = document.getElementById('input-restore-file');
    document.getElementById('btn-restore-json').addEventListener('click', () => {
      restoreInput.value = '';
      restoreInput.click();
    });
    restoreInput.addEventListener('change', async () => {
      const file = restoreInput.files && restoreInput.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const ok = await confirmDialog(
          'Pulihkan Data Cadangan?',
          'Data keuangan di HP ini akan diganti dengan isi file backup "' + file.name + '". Lanjutkan?',
          'Ya, Pulihkan'
        );
        if (!ok) return;
        const res = Store.importBackup(parsed);
        if (!res.ok) showToast(res.message, 'error');
        else {
          renderAll();
          showToast(`Berhasil memulihkan ${res.count} catatan transaksi!`, 'success');
        }
      } catch (err) {
        showToast('Gagal membaca file JSON backup.', 'error');
      }
    });

    // Tema warna (3 state)
    document.querySelectorAll('input[name="colorScheme"]').forEach((radio) => {
      radio.addEventListener('change', (e) => {
        if (e.target.checked) Store.setColorSchemePreference(e.target.value);
      });
    });

    window.addEventListener('storage', (e) => {
      if (e.key === 'dk_color_scheme') {
        Store.setColorSchemePreference(Store.getColorSchemePreference());
      }
    });

    window.addEventListener('online', () => {
      updateSyncStatusUi();
      if (state.user && Sync.isConfigured()) {
        triggerBackgroundSync(true);
      }
    });
    window.addEventListener('offline', updateSyncStatusUi);

    // Auto-sync otomatis saat aplikasi dibuka kembali dari background HP
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.user && Sync.isConfigured() && navigator.onLine) {
        triggerBackgroundSync(true);
      }
    });

    // Auto-sync ringan berkala tiap 60 detik saat aplikasi sedang dibuka & Cloud Aktif
    setInterval(() => {
      if (document.visibilityState === 'visible' && state.user && Sync.isConfigured() && navigator.onLine && !Sync.isSyncing()) {
        triggerBackgroundSync(true);
      }
    }, 60000);
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const host = window.location.hostname;
    if (window.location.protocol !== 'https:' && host !== 'localhost' && host !== '127.0.0.1') return;
    if (host === 'appassets.androidplatform.net') return; // Di dalam APK aset sudah lokal
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  function bootstrap() {
    Store.loadDb();
    bindEvents();
    registerServiceWorker();

    const sess = Store.getSession();
    if (sess) {
      state.user = sess;
      enterAppShell();
      if (Sync.isConfigured() && navigator.onLine) {
        triggerBackgroundSync(true);
      }
    } else {
      renderLoginView();
    }
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})();
