// プライバシーポリシーと利用規約の画面。メニューのほか、ログイン前の画面からも開く。
import { $, isAppUi } from '../../utils/dom.js';
import { closeMenu, openMenu } from '../../core/menu.js';

function openPolicy(bodyId) {
  closeMenu();
  for (const body of $('policyMask').querySelectorAll('.howto-body')) {
    const selected = body.id === bodyId;
    body.classList.toggle('hidden', !selected);
    if (selected) $('policyTitle').textContent = body.dataset.policyTitle;
  }
  $('policyMask').style.display = 'flex';
  $(bodyId).scrollTop = 0;
}

function closePolicy(returnToMenu = false) {
  $('policyMask').style.display = 'none';
  if (returnToMenu && isAppUi()) openMenu();
}

export function bindPolicyEvents() {
  document.querySelectorAll('[data-open-policy]').forEach(button => {
    button.addEventListener('click', () => openPolicy(button.dataset.openPolicy));
  });
  $('btnClosePolicy').addEventListener('click', () => closePolicy(true));
  $('policyMask').addEventListener('click', e => { if (e.target === $('policyMask')) closePolicy(); });
}
