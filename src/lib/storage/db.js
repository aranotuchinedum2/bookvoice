// Minimal promise wrapper around IndexedDB. Everything BookVoice persists lives here, in the browser.
//
// Stores
//   books      meta only (title, author, cover, hash...)   -> cheap to list for the library
//   bookText   { id, chapters }                            -> the extracted text, loaded only when opened
//   progress   per-book position (down to the word), voice, speed
//   bookmarks / highlights / summaries                     -> indexed by bookId
//   audioCache generated narration blobs, keyed by voice+text hash

const DB_NAME = 'bookvoice'
const DB_VERSION = 2

let dbPromise = null

export function openDb() {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      const make = (name, opts, index) => {
        if (db.objectStoreNames.contains(name)) return
        const store = db.createObjectStore(name, opts)
        if (index) store.createIndex(index, index, { unique: false })
      }
      make('books', { keyPath: 'id' }, 'hash')
      make('bookText', { keyPath: 'id' })
      make('progress', { keyPath: 'bookId' })
      make('bookmarks', { keyPath: 'id' }, 'bookId')
      make('highlights', { keyPath: 'id' }, 'bookId')
      make('summaries', { keyPath: 'key' }, 'bookId')
      // v2: generated Kokoro audio, so replays/reopens never regenerate.
      make('audioCache', { keyPath: 'key' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('IndexedDB blocked'))
  })
  dbPromise.catch(() => {
    dbPromise = null
  })
  return dbPromise
}

function run(storeNames, mode, fn) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeNames, mode)
        let result
        tx.oncomplete = () => resolve(result)
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error || new Error('Transaction aborted'))
        result = fn(tx)
      }),
  )
}

const wrap = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

export async function dbGet(store, key) {
  const db = await openDb()
  return wrap(db.transaction(store).objectStore(store).get(key))
}
export async function dbGetAll(store) {
  const db = await openDb()
  return wrap(db.transaction(store).objectStore(store).getAll())
}
export async function dbGetAllByIndex(store, index, value) {
  const db = await openDb()
  return wrap(db.transaction(store).objectStore(store).index(index).getAll(value))
}
export function dbPut(store, value) {
  return run([store], 'readwrite', (tx) => tx.objectStore(store).put(value))
}
export function dbDelete(store, key) {
  return run([store], 'readwrite', (tx) => tx.objectStore(store).delete(key))
}
/** Writes to several stores atomically. `fn(stores)` receives an object of object stores. */
export function dbBatch(storeNames, fn) {
  return run(storeNames, 'readwrite', (tx) => {
    const stores = Object.fromEntries(storeNames.map((n) => [n, tx.objectStore(n)]))
    fn(stores)
  })
}
/** Deletes every record in `store` whose `index` equals `value`. */
export function dbDeleteByIndex(store, index, value) {
  return run([store], 'readwrite', (tx) => {
    const cursorReq = tx.objectStore(store).index(index).openKeyCursor(IDBKeyRange.only(value))
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result
      if (cursor) {
        tx.objectStore(store).delete(cursor.primaryKey)
        cursor.continue()
      }
    }
  })
}
