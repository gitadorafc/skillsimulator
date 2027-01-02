// 絞り込みパネルの共通部品。data-segmented の付いた select を、押して選ぶボタンで表示する。
// 値は select が持ち、押したら select の change を発生させる。
export function syncSegments(root) {
  if (!root) return;
  root.querySelectorAll('select[data-segmented]').forEach(select => {
    let group = select.nextElementSibling;
    if (!group?.classList.contains('ui-segments')) {
      group = document.createElement('div');
      group.className = 'ui-segments';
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
          syncSegments(root);
        });
        return button;
      }));
      select.hidden = true;
      select.after(group);
    }
    for (const button of group.children) button.setAttribute('aria-pressed', String(button.dataset.value === select.value));
  });
}

// 絞り込みの値をすべて「すべて」に戻す。
export function resetSelects(selects) {
  for (const select of selects) {
    if (!select.value) continue;
    select.value = '';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
}
