/* 曲データ一覧・お気に入りリストの絞り込みの開閉。 */
const FILTER_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16l-6.5 7.5V19l-3 1.5v-8L4 5z"/></svg>';

function setOpen(open) {
  document.querySelector('#songCatalogMask .song-catalog-controls').classList.toggle('admin-catalog-filters-open', open);
  document.querySelector('#songCatalogMask .admin-catalog-filter-toggle').setAttribute('aria-expanded', String(open));
}

export function closeCatalogFilters() { setOpen(false); }

// 難易度の欄を0～9.99（小数第2位まで）に収め、下限が上限を超えないようにする。
export function limitCatalogLevels(minInput, maxInput) {
  const clamp = input => {
    if (!input.value) return;
    const value = Number(input.value);
    const limited = Math.min(9.99, Math.max(0, Math.floor(value * 100 + 1e-6) / 100));
    if (value !== limited) input.value = String(limited);
  };
  for (const [input, other] of [[minInput, maxInput], [maxInput, minInput]]) {
    // 入力中は範囲外と桁あふれだけを直す。大小の調整は入力を終えてから行う。
    input.addEventListener('input', () => clamp(input));
    input.addEventListener('change', () => {
      clamp(input);
      if (!minInput.value || !maxInput.value || Number(minInput.value) <= Number(maxInput.value)) return;
      // 今入力した値を残し、もう一方をそろえる。
      other.value = input.value;
    }, true);
  }
}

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
