// One overflow record per viewer persistence key. A separate small timestamp
// store lets concurrent tabs order writes without reading multi-MB snapshots.
const DATABASE = 'figmig-local-scenes';
const SCENES = 'scenes';
const TIMES = 'timestamps';

export function createLocalSceneOverflow(host, key) {
  let connection;
  let lastTime = 0;
  let latest = null;
  let writing = false;

  function open() {
    if (connection) return connection;
    connection = new Promise((resolve, reject) => {
      if (!host.indexedDB) throw new Error('IndexedDB unavailable');
      const request = host.indexedDB.open(DATABASE, 1);
      let blocked = false;
      request.onupgradeneeded = () => {
        request.result.createObjectStore(SCENES);
        request.result.createObjectStore(TIMES);
      };
      request.onblocked = () => {
        blocked = true;
        reject(new Error('Local scene database is blocked.'));
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) { db.close(); return; }
        db.onversionchange = () => { db.close(); connection = null; };
        db.onclose = () => { connection = null; };
        resolve(db);
      };
    }).catch(error => { connection = null; throw error; });
    return connection;
  }

  async function read() {
    const idb = host.indexedDB;
    if (!idb) return null;
    // On a profile that has never overflowed, don't create or open a database.
    if (idb.databases) {
      try {
        if (!(await idb.databases()).some(db => db.name === DATABASE)) return null;
      } catch { /* Some contexts permit an explicit open but not enumeration. */ }
    }
    const db = await open();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(SCENES, 'readonly');
      const request = tx.objectStore(SCENES).get(key);
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error || new Error('Local scene read aborted.'));
    });
    if (!record) return null;
    // Clearing this document's Web Storage key is an explicit reset. If there
    // was no room for even a marker, IndexedDB is the only persistent owner.
    try {
      if (record.anchored && host.localStorage.getItem(key) === null) return null;
      if (record.originOnly && host.localStorage.length === 0) return null;
    } catch { /* Blocked Web Storage is not an explicit reset. */ }
    const parsed = JSON.parse(record.serialized);
    if (parsed?.version !== 4 || parsed.updatedAt !== record.updatedAt) throw new Error('Invalid local scene snapshot.');
    return { tier: 'indexed', parsed, updatedAt: record.updatedAt };
  }

  async function commit(record) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([SCENES, TIMES], 'readwrite');
      let accepted = false;
      const times = tx.objectStore(TIMES);
      const request = times.get(key);
      request.onsuccess = () => {
        if (request.result > record.updatedAt) return;
        times.put(record.updatedAt, key);
        tx.objectStore(SCENES).put(record, key);
        accepted = true;
      };
      tx.oncomplete = () => resolve(accepted);
      tx.onabort = () => reject(tx.error || new Error('Local scene write aborted.'));
    });
  }

  // At most one active write and one replacement snapshot, even during a drag.
  // Never publish the result of an older save over a more recent edit.
  async function drain() {
    writing = true;
    while (latest) {
      const pending = latest;
      let error = null;
      try {
        if (!await commit(pending.record)) error = new Error('A newer edit was saved in another tab.');
      } catch (reason) { error = reason; }
      if (latest !== pending) continue;
      latest = null;
      writing = false;
      pending.settled(error);
      return;
    }
  }

  return {
    read,
    observe(updatedAt) {
      if (Number.isSafeInteger(updatedAt)) lastTime = Math.max(lastTime, updatedAt);
    },
    nextTimestamp() {
      lastTime = Math.max(Date.now(), lastTime + 1);
      return lastTime;
    },
    save(serialized, settled) {
      let anchored = false, originOnly = false;
      try {
        if (host.localStorage.getItem(key) === null) host.localStorage.setItem(key, 'null');
        anchored = true;
      } catch {
        // A completely full origin may not have room for the marker. In
        // that case a later clear of all local data is still detectable.
        try { originOnly = host.localStorage.length > 0; } catch { /* Access denied. */ }
      }
      latest = { record: { serialized, updatedAt: lastTime, anchored, originOnly }, settled };
      if (!writing) void drain();
    },
  };
}
