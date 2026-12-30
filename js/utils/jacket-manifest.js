// assets/jackets/ に置いたジャケット画像の一覧表（manifest.json）を読む。

// 大文字小文字は区別する（Fireball と FIREBALL は別の曲）。波ダッシュと空白だけをそろえる。
export const normalizeJacketTitle = value => String(value || '')
  .normalize('NFKC').replace(/\u301c/g, '\uff5e')
  .replace(/[\s\u3000]+/g, ' ').trim();

// 「そろえた曲名 → 画像URL」のMapを返す。一覧表がまだ無い場合は空のMap。
export async function fetchJacketManifest() {
  const urls = new Map();
  const response = await fetch('./assets/jackets/manifest.json', { cache: 'no-cache' });
  if (!response.ok) return urls;
  const manifest = await response.json();
  if (manifest?.schema !== 1 || !manifest.titles || typeof manifest.titles !== 'object') return urls;
  for (const [title, file] of Object.entries(manifest.titles)) {
    if (!/^[a-f0-9]{24}\.webp$/.test(file)) continue;
    urls.set(normalizeJacketTitle(title), new URL(`./assets/jackets/${file}`, document.baseURI).href);
  }
  return urls;
}

let manifestPromise = null;

// 管理画面用。一度読んだ一覧表を使い回す。読めなかったときは空のMapを返し、次回また読み直す。
export function getJacketManifest() {
  manifestPromise ??= fetchJacketManifest().catch(error => {
    manifestPromise = null;
    console.warn('[jackets] manifest:', error);
    return new Map();
  });
  return manifestPromise;
}
