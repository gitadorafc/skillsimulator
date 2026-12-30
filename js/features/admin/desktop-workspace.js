// PC表示の固定メニューと、右側に開く画面の管理。
import { $, isAppUi, isDesktopWidth } from '../../utils/dom.js';
import { openMenu } from '../../core/menu.js';
import { isOverlayVisible, syncGlobalModalScrollLock } from '../../core/scroll.js';
import { appState } from '../../core/state.js';
import { activeVersionId } from '../../core/version-and-instrument.js';
import { installAdminMenuBackReset } from '../../admin-menu-behavior.js';
import { closeMyPage } from '../account/my-page.js';
import { closeTagSettings } from '../records/tags.js';
import { closeFeatureSettings } from '../settings/feature-settings.js';
import { closeSkillHistory } from '../skill/skill-history.js';
import { closeSkillSyncDialog } from '../sync/skill-sync.js';
import { closeUserDetail } from '../users/user-detail.js';

// PC admin: show existing menu entries as a nested sidebar tree instead of a second modal.
const desktopMenuTrigger = $('btnMenu');
const desktopMenuTree = $('adminDesktopMenuTree');
const adminDesktopMenuLabels = ['アカウント設定','スキル機能','曲データ','ヘルプ・運営'];
let adminDesktopWorkspaceSelection = null;
/* Desktop navigation is a single workspace, not a stack of dialogs.
   Use the existing close hooks so previews, form state, and modal scroll locks
   are cleaned up. The in-progress synchronization dialogs cannot be dismissed. */
const ADMIN_DESKTOP_WORKSPACE_MASK_IDS = [
  'mypageModal','featureSettingsMask','tagSettingsMask',
  'skillSyncMask','skillHistoryMask',
  'skillRankingMask','officialSkillRankingMask','rivalManageMask',
  'songPlayersMask','songCatalogMask','howToMask','feedbackMask','supportMask',
  'accountSwitchMask'
];
const ADMIN_DESKTOP_WORKSPACE_CLOSE = {
  mypageModal: () => closeMyPage(false),
  featureSettingsMask: () => closeFeatureSettings(false),
  tagSettingsMask: () => closeTagSettings(false),
  skillSyncMask: () => closeSkillSyncDialog(false),
  skillHistoryMask: () => closeSkillHistory(false)
};

function collapseAdminDesktopMenu() {
  if (!desktopMenuTree) return;
  desktopMenuTree.hidden = true;
  desktopMenuTrigger.setAttribute('aria-expanded', 'false');
  document.body.classList.remove('admin-desktop-menu-open');
}

function closeAdminDesktopWorkspace() {
  if (!isAppUi() ||
      !isDesktopWidth()) return true;
  // Do not replace a running synchronization view with another menu view.
  if ($('skillSyncMask')?.style.display !== 'none' && appState.skillSyncInProgress) return false;
  const detail = $('userDetailPage');
  if (detail?.classList.contains('user-detail-open')) closeUserDetail(false);
  for (const id of ADMIN_DESKTOP_WORKSPACE_MASK_IDS) {
    const mask = $(id);
    if (!mask || mask.style.display === 'none') continue;
    const close = ADMIN_DESKTOP_WORKSPACE_CLOSE[id];
    if (close) close();
    else mask.style.display = 'none';
  }
  appState.myPageOpenedFromMenu = false;
  syncGlobalModalScrollLock();
  return true;
}

// Synchronize the dedicated desktop selector with the existing version picker.
export function syncAdminDesktopVersion() {
  const select = $('adminDesktopVersionSelect');
  if (!select) return;
  const original = $('versionSelect');
  select.innerHTML = original?.innerHTML || '';
  select.value = activeVersionId || '';
  const label = $('adminDesktopAppVersion');
  if (label) label.textContent = document.querySelector('.app-code-version')?.textContent || '';
}

function toggleAdminDesktopMenu() {
  if (!desktopMenuTree) return;
  const previousOpen = desktopMenuTree.querySelector('details.admin-menu-group[open] > summary')?.textContent;
  const source = $('menuMask')?.querySelector('.app-menu-sheet');
  desktopMenuTree.replaceChildren();
  const caption = document.createElement('div');
  caption.className = 'admin-desktop-menu-caption';
  caption.textContent = 'メニュー';
  desktopMenuTree.appendChild(caption);
  const groups = adminDesktopMenuLabels.map(label => {
    const details = document.createElement('details');
    details.className = 'admin-menu-group';
    const summary = document.createElement('summary');
    summary.textContent = label;
    details.appendChild(summary);
    // Close the previous section before opening the next, synchronously on click.
    // The native asynchronous `toggle` event caused a visible two-open flash.
    summary.addEventListener('click', event => {
      event.preventDefault();
      const openNext = !details.open;
      for (const group of desktopMenuTree.querySelectorAll('details.admin-menu-group[open]')) {
        group.open = false;
      }
      if (openNext) details.open = true;
    });
    details.open = previousOpen === label;
    desktopMenuTree.appendChild(details);
    return details;
  });
  let current = groups[0];
  const sectionIndex = label => {
    const s = label.replace(/\s/g,'');
    if (/アカウント|設定/.test(s)) return 0;
    if (/スキル|ランキング|ライバル/.test(s)) return 1;
    if (/曲|楽曲|お気に入り|データ/.test(s)) return 2;
    if (/ヘルプ|運営|サポート|使い方/.test(s)) return 3;
    return -1;
  };
  const addButton = original => {
    if (!original || original.classList.contains('hidden')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'admin-menu-tree-item';
    button.textContent = original.textContent.replace(/\s*›\s*$/, '').trim();
    const target = original.id || original.dataset.menuFavoriteSlot || button.textContent;
    button.dataset.adminMenuTarget = target;
    if (adminDesktopWorkspaceSelection === target) {
      button.classList.add('is-selected');
      button.setAttribute('aria-current', 'page');
    }
    button.addEventListener('click', () => {
      const sameOpen = adminDesktopWorkspaceSelection === target &&
        ADMIN_DESKTOP_WORKSPACE_MASK_IDS.some(id => isOverlayVisible($(id)));
      if (!closeAdminDesktopWorkspace()) return;
      // Only a repeated click on the same *visible* destination closes it.
      adminDesktopWorkspaceSelection = sameOpen ? null : target;
      for (const item of desktopMenuTree.querySelectorAll('.admin-menu-tree-item')) {
        const selected = item.dataset.adminMenuTarget === adminDesktopWorkspaceSelection;
        item.classList.toggle('is-selected', selected);
        if (selected) item.setAttribute('aria-current', 'page');
        else item.removeAttribute('aria-current');
      }
      if (!sameOpen) original.click();
    });
    current.appendChild(button);
  };
  if (source) for (const element of source.children) {
    if (element.classList.contains('app-menu-group-label')) {
      const index = sectionIndex(element.textContent.trim());
      if (index >= 0) current = groups[index];
    } else if (element.classList.contains('app-menu-item')) addButton(element);
    else if (element.id === 'skillSyncMenuSlot' || element.id === 'songCatalogMenuGroup') {
      if (element.classList.contains('hidden')) continue;
      for (const child of element.children) {
        if (child.classList.contains('app-menu-group-label')) {
          const index = sectionIndex(child.textContent.trim());
          if (index >= 0) current = groups[index];
        } else if (child.classList.contains('app-menu-item')) addButton(child);
      }
    }
  }
  const versionArea = document.createElement('div');
  versionArea.className = 'admin-desktop-version-area';
  const versionLabel = document.createElement('label');
  versionLabel.htmlFor = 'adminDesktopVersionSelect';
  versionLabel.textContent = 'VERSION';
  const desktopVersionSelect = document.createElement('select');
  desktopVersionSelect.id = 'adminDesktopVersionSelect';
  desktopVersionSelect.className = 'admin-desktop-version-select';
  desktopVersionSelect.setAttribute('aria-label', 'GITADORAバージョン切り替え');
  desktopVersionSelect.addEventListener('change', () => {
    // Use the existing version change event, including its data refresh semantics.
    const original = $('versionSelect');
    if (!original) return;
    original.value = desktopVersionSelect.value;
    original.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const appVersionLabel = document.createElement('div');
  appVersionLabel.id = 'adminDesktopAppVersion';
  appVersionLabel.className = 'admin-desktop-app-version';
  versionArea.append(versionLabel, desktopVersionSelect, appVersionLabel);
  desktopMenuTree.appendChild(versionArea);
  syncAdminDesktopVersion();
  desktopMenuTree.hidden = false;
  desktopMenuTree.setAttribute('aria-label', 'サイドメニュー');
  document.body.classList.add('admin-desktop-menu-open');
  desktopMenuTrigger.setAttribute('aria-expanded','true');
}

// On PC the sidebar is navigation, not an additional modal layer.
export function ensureDesktopMenuTree() {
  if (!desktopMenuTree || !isAppUi() || !isDesktopWidth()) return;
  if (!desktopMenuTree.querySelector(".admin-menu-group") || (!desktopMenuTree.querySelector(".admin-menu-tree-item") && $("menuMask")?.querySelector(".app-menu-item"))) toggleAdminDesktopMenu();
  desktopMenuTree.hidden = false;
  desktopMenuTree.setAttribute('aria-label', 'サイドメニュー');
  document.body.classList.add('admin-desktop-menu-open');
  desktopMenuTrigger.setAttribute('aria-expanded', 'true');
}

export function bindAdminDesktopWorkspaceEvents() {
  installAdminMenuBackReset(() => {
    adminDesktopWorkspaceSelection = null;
    for (const item of desktopMenuTree?.querySelectorAll('.admin-menu-tree-item.is-selected') || []) {
      item.classList.remove('is-selected');
      item.removeAttribute('aria-current');
    }
  });

  desktopMenuTrigger.addEventListener('click', () => {
    if (isAppUi() && isDesktopWidth()) {
      ensureDesktopMenuTree();
    } else openMenu();
  });
  window.addEventListener('resize', () => {
    if (!isDesktopWidth()) collapseAdminDesktopMenu();
    else ensureDesktopMenuTree();
  });
}
