/* 曲データ一覧・お気に入りリストの絞り込みの開閉。 */
const FILTER_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16l-6.5 7.5V19l-3 1.5v-8L4 5z"/></svg>';

function setOpen(open) {
  document.querySelector('#songCatalogMask .song-catalog-controls').classList.toggle('admin-catalog-filters-open', open);
  document.querySelector('#songCatalogMask .admin-catalog-filter-toggle').setAttribute('aria-expanded', String(open));
}

export function closeCatalogFilters() { setOpen(false); }

// selectの値を、押して選ぶボタンの見た目に反映する。値はselectが持つ。
export function syncCatalogSegments() {
  document.querySelectorAll('#songCatalogMask select[data-segmented]').forEach(select => {
    let group = select.nextElementSibling;
    if (!group?.classList.contains('song-catalog-segments')) {
      group = document.createElement('div');
      group.className = 'song-catalog-segments';
      group.setAttribute('role', 'group');
      group.setAttribute('aria-label', select.getAttribute('aria-label'));
      group.append(...[...select.options].map(option => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.value = option.value;
        button.textContent = option.textContent;
        button.addEventListener('click', () => {
          if (select.value === option.value) return;
          select.value = option.value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
          syncCatalogSegments();
        });
        return button;
      }));
      select.hidden = true;
      select.after(group);
    }
    for (const button of group.children) button.setAttribute('aria-pressed', String(button.dataset.value === select.value));
  });
}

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
  syncCatalogSegments();
  setOpen(false);
  // お気に入りは選んだ条件がすぐ反映されるので、表示ボタンの行は並びだけを変える。
  controls.classList.toggle('admin-catalog-favorite-controls', favorite);
}
