// 管理画面の本文の描画と、タブに出す未対応件数。
import { $, escapeHtml } from '../../utils/dom.js';

let currentLoad = 0;

// 読み込み中に別のタブや検索へ移ったら、古い結果で上書きしない。
// fetchMarkup は表示するHTMLを返す。段階的に描くときは、渡された isCurrent() を確かめて
// 自分で #adminBody に描き、何も返さない。戻り値は、実際に表示したかどうか。
export async function loadAdminBody(fetchMarkup, { table = false, quiet = false } = {}) {
  const load = ++currentLoad;
  const body = $('adminBody');
  body.classList.toggle('admin-body-table', table);
  if (!quiet) {
    body.innerHTML = '<div class="empty-state">読み込み中...</div>';
    body.scrollTop = 0;
  }
  let markup;
  let loaded = false;
  try {
    markup = await fetchMarkup(() => load === currentLoad);
    loaded = true;
  } catch (error) {
    markup = `<div class="empty-state">取得失敗: ${escapeHtml(error?.message || error)}</div>`;
  }
  if (load !== currentLoad) return false;
  if (markup !== undefined) body.innerHTML = markup;
  return loaded;
}

// 「管理」ボタンには、全タブの合計を出す。
const openCounts = {};

export function setAdminTabCount(tab, count) {
  openCounts[tab] = count;
  const total = Object.values(openCounts).reduce((sum, value) => sum + value, 0);
  const totalBadge = $('adminOpenCount');
  totalBadge.textContent = String(total);
  totalBadge.classList.toggle('hidden', !total);
  const badge = document.querySelector(`.admin-tab[data-admin-tab="${tab}"] .admin-tab-count`);
  if (!badge) return;
  badge.textContent = String(count);
  badge.classList.toggle('hidden', !count);
}
