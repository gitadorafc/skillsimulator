/* 曲データ一覧・お気に入りリストの絞り込みの開閉。 */
const FILTER_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16l-6.5 7.5V19l-3 1.5v-8L4 5z"/></svg>';

function setOpen(open) {
  document.querySelector('#songCatalogMask .song-catalog-controls').classList.toggle('admin-catalog-filters-open', open);
  document.querySelector('#songCatalogMask .admin-catalog-filter-toggle').setAttribute('aria-expanded', String(open));
}

export function closeCatalogFilters() { setOpen(false); }

export function setupAdminCatalogFilters(favorite) {
  const controls = document.querySelector('#songCatalogMask .song-catalog-controls');
  if (!controls) return;
  if (!controls.querySelector('.admin-catalog-filter-panel')) {
    const panel = document.createElement('div');
    panel.className = 'admin-catalog-filter-panel';
    panel.append(...controls.childNodes);
    // いまの並び順と、絞り込みを開くボタンを1行に並べる。
    const condition = document.createElement('div');
    condition.id = 'songCatalogCondition';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'admin-catalog-filter-toggle';
    toggle.innerHTML = `${FILTER_ICON}<span>絞り込み</span>`;
    toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
    controls.append(condition, toggle, panel);
  }
  setOpen(false);
  // お気に入りは選んだ条件がすぐ反映されるので、表示ボタンの行は並びだけを変える。
  controls.classList.toggle('admin-catalog-favorite-controls', favorite);
}
