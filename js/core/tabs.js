// メイン画面のタブ切り替えと、表示中タブの描画。
import { $, hide, show } from '../utils/dom.js';
import { showSiteDialog } from './dialogs.js';
import { syncAdminPublicPulsePhase } from './pulse-animation.js';
import { scrollMainPageTo, syncUserListHeaderVisibility } from './scroll.js';
import { appState } from './state.js';
import { formatSkill } from '../scores.js';
import {
  formatBoardAccessWait, getCurrentBoardAccessStatus, loadMainBoard, prefetchMainBoardThreads,
  scheduleAdminBoardHeaderAlignment
} from '../features/board/board-list.js';
import { renderManage } from '../features/records/record-list.js';
import { applyDisplayCustomization } from '../features/settings/display-settings.js';
import {
  clampAdminTwoColumnTitles, renderSkill, syncAdminTwoColumnViewport, tintHeaderValues, totals
} from '../features/skill/skill-view.js';
import { loadUsers } from '../features/users/user-list.js';

export let activeTabName = 'SKILL';

export function render() {
  // 表示設定を再評価する。管理者UIのスキル対象・登録・閲覧画面では
  // 横並びON/OFFを共通のカード定義で切り替える。
  applyDisplayCustomization();

  const t = totals();
  $('txtHotTotal').textContent = formatSkill(t.hot);
  $('txtOtherTotal').textContent = formatSkill(t.other);
  $('txtGrandTotal').textContent = formatSkill(t.total);
  tintHeaderValues(t.hot,t.other,t.total);

  hide('viewSkill');
  hide('viewAllManage');
  hide('viewUsers');
  hide('viewBoard');
  hide('boardMainFixed');

  if (activeTabName === 'SKILL') {
    show('viewSkill');
    renderSkill();
  } else if (activeTabName === 'RECORDS') {
    show('viewAllManage');
    renderManage();
  } else if (activeTabName === 'USERS') {
    show('viewUsers');
    loadUsers();
  } else if (activeTabName === 'BOARD') {
    show('boardMainFixed');
    show('viewBoard');
    loadMainBoard();
    scheduleAdminBoardHeaderAlignment();
  } else {
    activeTabName = 'SKILL';
    show('viewSkill');
    renderSkill();
  }
  requestAnimationFrame(() => { syncAdminTwoColumnViewport(); clampAdminTwoColumnTitles(); syncAdminPublicPulsePhase(); });
}

export async function switchTab(tab) {
  if (tab === 'BOARD' && activeTabName !== 'BOARD') {
    try {
      // 利用可否の確認を待つ間に、スレッド一覧も取り始める。
      prefetchMainBoardThreads();
      const access = await getCurrentBoardAccessStatus();
      if (!access?.can_access) {
        await showSiteDialog(formatBoardAccessWait(access?.remaining_seconds), '掲示板');
        return;
      }
    } catch (error) {
      console.error('board access check failed:', error);
      await showSiteDialog('掲示板の利用可能時間を確認できませんでした。時間をおいて再度お試しください。', '掲示板');
      return;
    }
  }

  if (tab === 'RECORDS' && activeTabName !== 'RECORDS') {
    appState.ownRegisteredBatch = 1;
    appState.ownRegisteredViewKey = '';
  }
  activeTabName = tab;
  syncUserListHeaderVisibility();
  document.querySelectorAll('.p-tab-btn').forEach(
    b => b.classList.toggle('active', b.dataset.tab === tab)
  );

  $('domSearch').value = '';
  $('searchArea').classList.toggle('hidden', tab !== 'RECORDS');
  scrollMainPageTo(0);
  render();
}

export function bindTabsEvents() {
  document.querySelectorAll('.p-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => { void switchTab(btn.dataset.tab); });
  });
}
