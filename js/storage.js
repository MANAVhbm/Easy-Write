// js/storage.js - Async, debounced IndexedDB persistence for Easy-Write

const EasyWriteStorage = (() => {
    const DB_NAME = 'EasyWriteDB';
    const DB_VERSION = 1;
    const STORE_NAME = 'workspace';
    const STATE_KEY = 'state';

    let dbPromise = null;
    let saveTimer = null;

    function openDB() {
        if (dbPromise) return dbPromise;
        dbPromise = new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, DB_VERSION);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME);
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
        return dbPromise;
    }

    async function saveImmediate(payload) {
        try {
            const db = await openDB();
            await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                tx.objectStore(STORE_NAME).put(payload, STATE_KEY);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
        } catch (err) {
            console.warn('[EasyWriteStorage] IndexedDB save failed:', err);
        }
    }

    function saveDebounced(payload, delayMs = 300) {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
            saveImmediate(payload);
        }, delayMs);
    }

    async function load() {
        try {
            const db = await openDB();
            const record = await new Promise((resolve, reject) => {
                const tx = db.transaction(STORE_NAME, 'readonly');
                const req = tx.objectStore(STORE_NAME).get(STATE_KEY);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => reject(req.error);
            });
            if (record) return record;
        } catch (err) {
            console.warn('[EasyWriteStorage] IndexedDB load failed:', err);
        }

        // One-time fallback migration from legacy localStorage
        const legacyPages = localStorage.getItem('notebook_pages');
        if (legacyPages) {
            return {
                pages: JSON.parse(legacyPages),
                currentPageId: localStorage.getItem('notebook_currentPageId'),
                theme: localStorage.getItem('notebook_theme') || 'light'
            };
        }
        return null;
    }

    return { saveDebounced, saveImmediate, load };
})();