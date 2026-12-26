/**
 * Penyimpanan Lokal Offline-First + Hash Sandi Aman (SHA-256 + Salt)
 * Mendukung sinkronisasi dua arah (merge berbasis updatedAt + tombstone soft-delete).
 */
'use strict';

window.StorageService = (function () {
  const DB_KEY = 'dk_db_v1';
  const SESSION_KEY = 'dk_session_v1';
  const PRIVACY_KEY = 'dk_privacy_v1';
  const COLOR_SCHEME_KEY = 'dk_color_scheme';

  // Pure-JS SHA-256 agar bekerja 100% di file://, WebView offline, maupun HTTPS
  function sha256Hex(ascii) {
    const rightRotate = (value, amount) => (value >>> amount) | (value << (32 - amount));
    const mathPow = Math.pow;
    const maxWord = mathPow(2, 32);
    let result = '';
    const words = [];
    const asciiBitLength = ascii.length * 8;

    const hash = [];
    const k = [];
    let primeCounter = 0;
    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      }
    }

    const bytes = new TextEncoder().encode(ascii);
    const padded = Array.from(bytes);
    padded.push(0x80);
    while ((padded.length % 64) !== 56) padded.push(0);
    for (let i = 0; i < padded.length; i++) {
      words[i >> 2] |= padded[i] << (((3 - i) % 4) * 8);
    }
    const bitLen = bytes.length * 8;
    words[words.length] = (bitLen / maxWord) | 0;
    words[words.length] = bitLen | 0;

    for (let j = 0; j < words.length;) {
      const w = words.slice(j, (j += 16));
      const oldHash = hash.slice(0);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15];
        const w2 = w[i - 2];
        const a = hash[0];
        const e = hash[4];
        const temp1 =
          hash[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & hash[5]) ^ (~e & hash[6])) +
          k[i] +
          (w[i] = i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) | 0);
        const temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash.unshift((temp1 + temp2) | 0);
        hash[4] = (hash[4] + temp1) | 0;
        hash.pop();
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }

    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    return result;
  }

  function hashPassword(plain, salt) {
    let h = String(plain) + ':' + String(salt);
    for (let i = 0; i < 150; i++) {
      h = sha256Hex(h + ':' + salt);
    }
    return h;
  }

  function constantTimeEqual(a, b) {
    a = String(a || '');
    b = String(b || '');
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  }

  function makeId(prefix) {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return prefix + '-' + crypto.randomUUID().slice(0, 12);
    }
    return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function makeSalt() {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const arr = new Uint8Array(12);
      crypto.getRandomValues(arr);
      return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
    }
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function createDefaultUser(id, username, name, role, defaultPin) {
    const salt = makeSalt();
    return {
      id,
      username: username.toLowerCase(),
      name,
      role,
      salt,
      passHash: hashPassword(defaultPin, salt),
      isDefaultPass: true,
      createdAt: nowIso(),
      updatedAt: nowIso()
    };
  }

  function createInitialDb() {
    const cfg = window.APP_CONFIG;
    return {
      schemaVersion: 1,
      familyName: 'Keuangan Keluarga',
      updatedAt: nowIso(),
      lastSyncAt: '',
      syncConfig: {
        gasUrl: cfg.DEFAULT_GAS_URL || '',
        syncKey: ''
      },
      children: cfg.DEFAULT_CHILDREN.map((c) => ({ ...c, updatedAt: nowIso() })),
      users: [
        createDefaultUser('usr-ayah', 'ayah', 'Ayah', 'Orang Tua', '123456'),
        createDefaultUser('usr-ibu', 'ibu', 'Ibu', 'Orang Tua', '123456')
      ],
      transactions: []
    };
  }

  function loadDb() {
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (!raw) {
        const fresh = createInitialDb();
        saveDb(fresh);
        return fresh;
      }
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') {
        const fresh = createInitialDb();
        saveDb(fresh);
        return fresh;
      }
      if (!Array.isArray(parsed.children) || parsed.children.length === 0) {
        parsed.children = window.APP_CONFIG.DEFAULT_CHILDREN.map((c) => ({ ...c, updatedAt: nowIso() }));
      }
      if (!Array.isArray(parsed.users) || parsed.users.length === 0) {
        parsed.users = [
          createDefaultUser('usr-ayah', 'ayah', 'Ayah', 'Orang Tua', '123456'),
          createDefaultUser('usr-ibu', 'ibu', 'Ibu', 'Orang Tua', '123456')
        ];
      }
      if (!Array.isArray(parsed.transactions)) parsed.transactions = [];
      if (!parsed.syncConfig || typeof parsed.syncConfig !== 'object') {
        parsed.syncConfig = { gasUrl: window.APP_CONFIG.DEFAULT_GAS_URL || '', syncKey: '' };
      }
      if (!parsed.familyName) parsed.familyName = 'Keuangan Keluarga';
      return parsed;
    } catch (e) {
      const fresh = createInitialDb();
      saveDb(fresh);
      return fresh;
    }
  }

  function saveDb(db) {
    db.updatedAt = nowIso();
    localStorage.setItem(DB_KEY, JSON.stringify(db));
    return db;
  }

  function authenticate(username, password) {
    const db = loadDb();
    const uname = String(username || '').trim().toLowerCase();
    const user = db.users.find((u) => u.username === uname);
    if (!user) return { ok: false, message: 'Username tidak ditemukan. Gunakan akun keluarga seperti ayah atau ibu.' };
    const candidate = hashPassword(String(password || ''), user.salt);
    if (!constantTimeEqual(candidate, user.passHash)) {
      return { ok: false, message: 'PIN / kata sandi salah. Silakan coba lagi.' };
    }
    return {
      ok: true,
      user: {
        id: user.id,
        username: user.username,
        name: user.name,
        role: user.role
      }
    };
  }

  function saveSession(user, remember) {
    const payload = JSON.stringify({ ...user, remember: !!remember, loginAt: nowIso() });
    sessionStorage.setItem(SESSION_KEY, payload);
    if (remember) {
      localStorage.setItem(SESSION_KEY, payload);
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  }

  function getSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const sess = JSON.parse(raw);
      if (!sess || !sess.id) return null;
      const db = loadDb();
      const liveUser = db.users.find((u) => u.id === sess.id);
      if (!liveUser) return null;
      return {
        id: liveUser.id,
        username: liveUser.username,
        name: liveUser.name,
        role: liveUser.role
      };
    } catch (e) {
      return null;
    }
  }

  function clearSession() {
    sessionStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(SESSION_KEY);
  }

  function upsertTransaction(txInput, actor) {
    const db = loadDb();
    const now = nowIso();
    if (txInput.id) {
      const idx = db.transactions.findIndex((t) => t.id === txInput.id);
      if (idx >= 0) {
        db.transactions[idx] = {
          ...db.transactions[idx],
          ...txInput,
          amount: Math.round(Number(txInput.amount) || 0),
          deleted: false,
          updatedAt: now
        };
        saveDb(db);
        return db.transactions[idx];
      }
    }
    const created = {
      id: makeId('tx'),
      type: txInput.type === 'in' ? 'in' : 'out',
      date: txInput.date,
      amount: Math.round(Number(txInput.amount) || 0),
      category: txInput.category || '',
      subChildId: txInput.subChildId || '',
      subChildName: txInput.subChildName || '',
      source: txInput.source || '',
      method: txInput.method || 'tunai',
      note: String(txInput.note || '').trim(),
      recordedById: actor ? actor.id : '',
      recordedByName: actor ? actor.name : 'Keluarga',
      deleted: false,
      createdAt: now,
      updatedAt: now
    };
    db.transactions.push(created);
    saveDb(db);
    return created;
  }

  function softDeleteTransaction(txId) {
    const db = loadDb();
    const idx = db.transactions.findIndex((t) => t.id === txId);
    if (idx < 0) return false;
    db.transactions[idx].deleted = true;
    db.transactions[idx].updatedAt = nowIso();
    saveDb(db);
    return true;
  }

  function upsertChild(childInput) {
    const db = loadDb();
    const now = nowIso();
    if (childInput.id) {
      const idx = db.children.findIndex((c) => c.id === childInput.id);
      if (idx >= 0) {
        const oldName = db.children[idx].name;
        const newName = String(childInput.name || '').trim();
        db.children[idx] = {
          ...db.children[idx],
          name: newName,
          inTabungan: !!childInput.inTabungan,
          inJajan: !!childInput.inJajan,
          updatedAt: now
        };
        // Perbarui nama tampilan anak di transaksi yang masih merujuk childId ini
        if (oldName !== newName) {
          db.transactions.forEach((t) => {
            if (t.subChildId === childInput.id) {
              t.subChildName = newName;
              t.updatedAt = now;
            }
          });
        }
        saveDb(db);
        return db.children[idx];
      }
    }
    const maxOrder = db.children.reduce((m, c) => Math.max(m, Number(c.order) || 0), 0);
    const created = {
      id: makeId('anak'),
      name: String(childInput.name || '').trim(),
      inTabungan: !!childInput.inTabungan,
      inJajan: !!childInput.inJajan,
      order: maxOrder + 1,
      updatedAt: now
    };
    db.children.push(created);
    saveDb(db);
    return created;
  }

  function deleteChild(childId) {
    const db = loadDb();
    db.children = db.children.filter((c) => c.id !== childId);
    saveDb(db);
  }

  function upsertUser(userInput) {
    const db = loadDb();
    const now = nowIso();
    const uname = String(userInput.username || '').trim().toLowerCase().replace(/\s+/g, '');
    if (!uname) return { ok: false, message: 'Username wajib diisi.' };

    const dup = db.users.find((u) => u.username === uname && u.id !== userInput.id);
    if (dup) return { ok: false, message: 'Username "' + uname + '" sudah dipakai akun lain.' };

    if (userInput.id) {
      const idx = db.users.findIndex((u) => u.id === userInput.id);
      if (idx < 0) return { ok: false, message: 'Akun tidak ditemukan.' };
      const existing = db.users[idx];
      const next = {
        ...existing,
        name: String(userInput.name || '').trim(),
        username: uname,
        role: userInput.role || 'Orang Tua',
        updatedAt: now
      };
      if (userInput.password && String(userInput.password).trim().length > 0) {
        if (String(userInput.password).length < 4) {
          return { ok: false, message: 'PIN / kata sandi minimal 4 karakter.' };
        }
        const salt = makeSalt();
        next.salt = salt;
        next.passHash = hashPassword(String(userInput.password), salt);
        next.isDefaultPass = false;
      }
      db.users[idx] = next;
      saveDb(db);
      return { ok: true, user: next };
    }

    if (!userInput.password || String(userInput.password).length < 4) {
      return { ok: false, message: 'PIN / kata sandi akun baru minimal 4 karakter.' };
    }
    const salt = makeSalt();
    const created = {
      id: makeId('usr'),
      name: String(userInput.name || '').trim(),
      username: uname,
      role: userInput.role || 'Anggota',
      salt,
      passHash: hashPassword(String(userInput.password), salt),
      isDefaultPass: false,
      createdAt: now,
      updatedAt: now
    };
    db.users.push(created);
    saveDb(db);
    return { ok: true, user: created };
  }

  function deleteUser(userId) {
    const db = loadDb();
    if (db.users.length <= 1) {
      return { ok: false, message: 'Minimal harus ada 1 akun keluarga yang aktif.' };
    }
    db.users = db.users.filter((u) => u.id !== userId);
    saveDb(db);
    return { ok: true };
  }

  function setFamilyName(name) {
    const db = loadDb();
    db.familyName = String(name || '').trim() || 'Keuangan Keluarga';
    saveDb(db);
  }

  function setSyncConfig(gasUrl, syncKey) {
    const db = loadDb();
    db.syncConfig = {
      gasUrl: String(gasUrl || '').trim(),
      syncKey: String(syncKey || '').trim()
    };
    saveDb(db);
  }

  function mergeRemotePayload(remote) {
    const db = loadDb();
    if (!remote || typeof remote !== 'object') return db;

    // 1. Merge Transaksi berdasarkan id & updatedAt terbaru
    const txMap = new Map();
    db.transactions.forEach((t) => txMap.set(t.id, t));
    if (Array.isArray(remote.transactions)) {
      remote.transactions.forEach((rt) => {
        if (!rt || !rt.id) return;
        const local = txMap.get(rt.id);
        if (!local || String(rt.updatedAt || '') > String(local.updatedAt || '')) {
          txMap.set(rt.id, {
            id: String(rt.id),
            type: rt.type === 'in' ? 'in' : 'out',
            date: String(rt.date || '').slice(0, 10),
            amount: Math.round(Number(rt.amount) || 0),
            category: String(rt.category || ''),
            subChildId: String(rt.subChildId || ''),
            subChildName: String(rt.subChildName || ''),
            source: String(rt.source || ''),
            method: String(rt.method || 'tunai'),
            note: String(rt.note || ''),
            recordedById: String(rt.recordedById || ''),
            recordedByName: String(rt.recordedByName || 'Keluarga'),
            deleted: rt.deleted === true || rt.deleted === 'true' || rt.deleted === 'TRUE',
            createdAt: String(rt.createdAt || nowIso()),
            updatedAt: String(rt.updatedAt || nowIso())
          });
        }
      });
    }
    db.transactions = Array.from(txMap.values());

    // 2. Merge Daftar Anak berdasarkan id & updatedAt terbaru
    if (Array.isArray(remote.children) && remote.children.length > 0) {
      const childMap = new Map();
      db.children.forEach((c) => childMap.set(c.id, c));
      remote.children.forEach((rc) => {
        if (!rc || !rc.id) return;
        const local = childMap.get(rc.id);
        if (!local || String(rc.updatedAt || '') > String(local.updatedAt || '')) {
          childMap.set(rc.id, {
            id: String(rc.id),
            name: String(rc.name || 'Anak'),
            inTabungan: rc.inTabungan === true || rc.inTabungan === 'true' || rc.inTabungan === 'TRUE',
            inJajan: rc.inJajan === true || rc.inJajan === 'true' || rc.inJajan === 'TRUE',
            order: Number(rc.order) || 99,
            updatedAt: String(rc.updatedAt || nowIso())
          });
        }
      });
      db.children = Array.from(childMap.values()).sort((a, b) => (a.order || 99) - (b.order || 99));
    }

    if (remote.familyName && String(remote.familyName).trim()) {
      db.familyName = String(remote.familyName).trim();
    }

    db.lastSyncAt = nowIso();
    saveDb(db);
    return db;
  }

  function exportSafeBackup() {
    const db = loadDb();
    // Cadangan JSON menyertakan data keuangan, anak, profil & akun (tanpa syncKey agar aman)
    return {
      app: 'DompetKeluarga',
      schemaVersion: 1,
      exportedAt: nowIso(),
      familyName: db.familyName,
      children: db.children,
      transactions: db.transactions,
      users: db.users.map((u) => ({
        id: u.id,
        username: u.username,
        name: u.name,
        role: u.role,
        salt: u.salt,
        passHash: u.passHash,
        isDefaultPass: !!u.isDefaultPass,
        createdAt: u.createdAt,
        updatedAt: u.updatedAt
      }))
    };
  }

  function importBackup(jsonObj) {
    if (!jsonObj || typeof jsonObj !== 'object' || !Array.isArray(jsonObj.transactions)) {
      return { ok: false, message: 'Format file backup tidak valid.' };
    }
    const db = loadDb();
    if (jsonObj.familyName) db.familyName = String(jsonObj.familyName);
    if (Array.isArray(jsonObj.children) && jsonObj.children.length > 0) {
      db.children = jsonObj.children;
    }
    if (Array.isArray(jsonObj.users) && jsonObj.users.length > 0) {
      db.users = jsonObj.users;
    }
    db.transactions = jsonObj.transactions;
    saveDb(db);
    return { ok: true, count: db.transactions.filter((t) => !t.deleted).length };
  }

  function getPrivacyHidden() {
    return localStorage.getItem(PRIVACY_KEY) === '1';
  }

  function setPrivacyHidden(hidden) {
    localStorage.setItem(PRIVACY_KEY, hidden ? '1' : '0');
  }

  function getColorSchemePreference() {
    const v = localStorage.getItem(COLOR_SCHEME_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  }

  function setColorSchemePreference(pref) {
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (pref === 'light' || pref === 'dark') {
      localStorage.setItem(COLOR_SCHEME_KEY, pref);
      if (meta) meta.content = pref;
    } else {
      localStorage.removeItem(COLOR_SCHEME_KEY);
      if (meta) meta.content = 'light dark';
    }
  }

  return {
    loadDb,
    saveDb,
    authenticate,
    saveSession,
    getSession,
    clearSession,
    upsertTransaction,
    softDeleteTransaction,
    upsertChild,
    deleteChild,
    upsertUser,
    deleteUser,
    setFamilyName,
    setSyncConfig,
    mergeRemotePayload,
    exportSafeBackup,
    importBackup,
    getPrivacyHidden,
    setPrivacyHidden,
    getColorSchemePreference,
    setColorSchemePreference
  };
})();
