// 曲一覧を端末(IndexedDB)に保存する。使えない環境では何もせず、毎回ダウンロードする動作になる。
const DB_NAME = 'skillsimulator-song-catalog';
const STORE_NAME = 'catalogs';
// groupSongCatalogRows() が返す形を変えたら1つ増やす。古い形の保存データは使われなくなる。
const FORMAT = 1;
// IndexedDBが応答しないまま止まる端末でも、曲一覧の表示を待たせない。
const TIMEOUT_MS = 1500;

function withStore(mode, run) {
  const work = new Promise((resolve, reject) => {
    const opening = indexedDB.open(DB_NAME, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore(STORE_NAME);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const transaction = db.transaction(STORE_NAME, mode);
      const request = run(transaction.objectStore(STORE_NAME));
      transaction.oncomplete = () => { db.close(); resolve(request.result); };
      transaction.onabort = () => { db.close(); reject(transaction.error); };
    };
  });
  const timeout = new Promise((_, reject) => {
    setTimeout(() => reject(new Error('IndexedDBが応答しません。')), TIMEOUT_MS);
  });
  return Promise.race([work, timeout]);
}

export async function readStoredSongCatalog(versionId) {
  try {
    const saved = await withStore('readonly', store => store.get(versionId));
    return saved?.format === FORMAT && Array.isArray(saved.songs) ? saved : null;
  } catch (error) {
    console.warn('保存済みの曲一覧を読めませんでした:', error);
    return null;
  }
}

export async function storeSongCatalog(versionId, revision, songs) {
  try {
    await withStore('readwrite', store => store.put({ format: FORMAT, revision, songs }, versionId));
  } catch (error) {
    console.warn('曲一覧を端末に保存できませんでした:', error);
  }
}
