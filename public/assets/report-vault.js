const databaseName = 'cropwatch-report-vault';
const day = 24 * 60 * 60 * 1000;
const ownerKey = 'cropwatch:offline-owner';
const logoutKey = 'cropwatch:offline-signed-out';
const encoder = new TextEncoder();
let database;
const mediaCiphertexts = new WeakMap();

function open() {
  if (!globalThis.indexedDB || !globalThis.crypto?.subtle) throw new Error('Encrypted draft storage is unavailable in this browser.');
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('keys');
      request.result.createObjectStore('records');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Encrypted draft storage is unavailable in this browser.'));
  }).catch(error => { database = undefined; throw error; });
  return database;
}

function perform(db, store, mode, callback) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(store, mode);
    const request = callback(transaction.objectStore(store));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(request.error || transaction.error);
  });
}

async function localKey(db, owner) {
  const existing = await perform(db, 'keys', 'readonly', store => store.get(owner));
  if (existing) return existing;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt','decrypt']);
  try { await perform(db, 'keys', 'readwrite', store => store.add(key, owner)); return key; }
  catch (error) {
    if (error?.name !== 'ConstraintError') throw error;
    return perform(db, 'keys', 'readonly', store => store.get(owner));
  }
}

function envelope(owner, record, id, iv) {
  return { name: 'AES-GCM', iv, additionalData: encoder.encode(JSON.stringify([databaseName, owner, record, id])) };
}

export async function reportVault(owner) {
  const db = await open(), key = await localKey(db, owner);
  const scoped = id => owner + ':' + id;
  const remove = id => perform(db, 'records', 'readwrite', store => store.delete(scoped(id)));
  async function encrypt(id, part, bytes) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return { iv, bytes: await crypto.subtle.encrypt(envelope(owner, id, part, iv), key, bytes) };
  }
  const decrypt = (id, part, value) => crypto.subtle.decrypt(envelope(owner, id, part, value.iv), key, value.bytes);
  return {
    remove,
    async get(id) {
      const stored = await perform(db, 'records', 'readonly', store => store.get(scoped(id)));
      if (!stored) return null;
      const value = JSON.parse(new TextDecoder().decode(await decrypt(id, '', stored.payload)));
      if (!value.savedAt || Date.now() - value.savedAt > 14 * day) { await remove(id); return null; }
      for (const item of value.media || []) {
        const encrypted = stored.media.find(part => part.id === item.localId);
        if (!encrypted) continue;
        const bytes = await decrypt(id, item.localId, encrypted);
        item.file = new File([bytes], item.original_name, { type: item.content_type, lastModified: item.modified || 0 });
        mediaCiphertexts.set(item.file, { owner, id, part: item.localId, encrypted });
      }
      return value;
    },
    async put(id, value) {
      const media = [];
      const meta = { ...value, savedAt: Date.now() };
      if (value.media) {
        meta.media = [];
        for (const { file, ...item } of value.media) {
          meta.media.push(item);
          if (!file) continue;
          let cached = mediaCiphertexts.get(file);
          if (cached?.owner !== owner || cached.id !== id || cached.part !== item.localId) {
            const encrypted = { id: item.localId, ...await encrypt(id, item.localId, await file.arrayBuffer()) };
            cached = { owner, id, part: item.localId, encrypted };
            mediaCiphertexts.set(file, cached);
          }
          media.push(cached.encrypted);
        }
      }
      const payload = await encrypt(id, '', encoder.encode(JSON.stringify(meta)));
      // Keep ciphertext for the same report and file ID when a restored manifest has metadata only.
      // Read and merge inside the write transaction so a stale tab cannot erase the saved media bytes.
      await new Promise((resolve, reject) => {
        const transaction = db.transaction('records', 'readwrite');
        const records = transaction.objectStore('records');
        const prior = records.get(scoped(id));
        prior.onsuccess = () => {
          const retained = new Set((meta.media || []).map(item => item.localId));
          const replaced = new Set(media.map(item => item.id));
          for (const item of prior.result?.media || []) {
            if (retained.has(item.id) && !replaced.has(item.id)) media.push(item);
          }
          records.put({ payload, media }, scoped(id));
        };
        transaction.oncomplete = resolve;
        transaction.onabort = () => reject(transaction.error);
      });
    },
  };
}

export function recordOfflineOwner(profile) {
  try {
    if (profile?.role === 'farmer') sessionStorage.setItem(ownerKey, JSON.stringify({
      id: profile.id, at: Date.now(), logout: localStorage.getItem(logoutKey),
      ...(profile.fieldlensCoach ? {coach:true} : {}),
    }));
    else sessionStorage.removeItem(ownerKey);
  } catch { /* Private browsing may disable the report vault. */ }
}

export function clearOfflineOwner() {
  try {
    sessionStorage.removeItem('cropwatch.bantay.session');
    sessionStorage.removeItem(ownerKey);
    localStorage.setItem(logoutKey, crypto.randomUUID());
  } catch { /* Continue sign-out when browser storage is disabled. */ }
}

export function offlineOwner() {
  try {
    const value = JSON.parse(sessionStorage.getItem(ownerKey));
    if (value && Date.now() - value.at < day && localStorage.getItem(logoutKey) === value.logout) {
      return { id: value.id, role: 'farmer', ...(value.coach===true ? {fieldlensCoach:'non-rice'} : {}) };
    }
  } catch { /* A browser without a verified tab cannot open an offline workspace. */ }
  return null;
}
