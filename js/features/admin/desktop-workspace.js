// PC幅で、左に出したままのメニューと、その右に開く画面の切り替え。
import { $, isAppUi, isDesktopWidth } from '../../utils/dom.js';
import { closeMenu } from '../../core/menu.js';
import { isOverlayVisible, syncGlobalModalScrollLock } from '../../core/scroll.js';
import { appState } from '../../core/state.js';
import { closeMyPage } from '../account/my-page.js';
import { closeTagSettings } from '../records/tags.js';
import { closeFeatureSettings } from '../settings/feature-settings.js';
import { closeSkillHistory } from '../skill/skill-history.js';
import { closeSkillSyncDialog } from '../sync/skill-sync.js';
import { closeUserDetail } from '../users/user-detail.js';

const WORKSPACE_IDS = [
  'mypageModal','featureSettingsMask','tagSettingsMask',
  'skillSyncMask','skillHistoryMask',
  'skillRankingMask','officialSkillRankingMask','rivalManageMask',
  'songPlayersMask','songCatalogMask','howToMask','feedbackMask','supportMask','policyMask',
  'accountSwitchMask'
];
// 閉じるときに片付けがいる画面は、その画面の閉じる処理を使う。
const CLOSE_WORKSPACE = {
  mypageModal: () => closeMyPage(false),
  featureSettingsMask: () => closeFeatureSettings(false),
  tagSettingsMask: () => closeTagSettings(false),
  skillSyncMask: () => closeSkillSyncDialog(false),
  skillHistoryMask: () => closeSkillHistory(false)
};

const isPinnedMenu = () => isAppUi() && isDesktopWidth();
const isWorkspaceOpen = () => WORKSPACE_IDS.some(id => isOverlayVisible($(id)));

function closeWorkspace() {
  // 同期の途中では、別の画面に切り替えない。
  if (isOverlayVisible($('skillSyncMask')) && appState.skillSyncInProgress) return false;
  if ($('userDetailPage')?.classList.contains('user-detail-open')) closeUserDetail(false);
  for (const id of WORKSPACE_IDS) {
    const mask = $(id);
    if (!isOverlayVisible(mask)) continue;
    if (CLOSE_WORKSPACE[id]) CLOSE_WORKSPACE[id]();
    else mask.style.display = 'none';
  }
  appState.myPageOpenedFromMenu = false;
  syncGlobalModalScrollLock();
  return true;
}

function selectMenuItem(selected) {
  for (const item of $('menuMask').querySelectorAll('.app-menu-item')) {
    if (item === selected) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }
}

export function bindAdminDesktopWorkspaceEvents() {
  // 項目を開く処理より先に、いま開いている画面を閉じる。
  $('menuMask').addEventListener('click', event => {
    const item = event.target.closest('.app-menu-item');
    if (!item || !isPinnedMenu()) return;
    const reopen = item.hasAttribute('aria-current') && isWorkspaceOpen();
    if (!closeWorkspace() || reopen) {
      event.stopPropagation();
      if (reopen && !isWorkspaceOpen()) selectMenuItem(null);
      return;
    }
    selectMenuItem(item.id === 'btnMenuTutorial' ? null : item);
  }, true);

  // 「戻る」で画面がすべて閉じたら、選択中の印を消す。
  document.addEventListener('click', event => {
    if (!isPinnedMenu() || !event.target.closest?.('.admin-workspace-back')) return;
    setTimeout(() => { if (!isWorkspaceOpen()) selectMenuItem(null); });
  });

  // スマホ幅で開いたメニューは、PC幅に広げたら閉じた扱いにする。
  window.addEventListener('resize', () => {
    if (isPinnedMenu() && $('menuMask').style.display !== 'none') closeMenu();
  });
}
