// メニューから開く画面の見出しの共通化。
import { $ } from '../utils/dom.js';

// メニューから開く全画面の見出しを、共通の1種類（題名＋使い方＋戻る）へ組み替える。
// ボタンの要素自体は移すだけなので、登録済みのイベントはそのまま動く。
const ADMIN_UNIFIED_MENU_SCREENS = [
  ['mypageModal', 'mypage-title-row', 'btnCloseMypage'],
  ['featureSettingsMask', 'app-menu-head', 'btnCloseFeatureSettings'],
  ['tagSettingsMask', 'tag-settings-head', 'btnCloseTagSettings'],
  ['skillSyncMask', 'skill-sync-head', 'btnCloseSkillSync'],
  ['skillHistoryMask', 'skill-history-head', 'btnCloseSkillHistory'],
  ['skillRankingMask', 'skill-ranking-head-row', 'btnCloseSkillRanking'],
  ['officialSkillRankingMask', 'official-ranking-head', 'btnCloseOfficialSkillRanking'],
  ['rivalManageMask', 'app-menu-head', 'btnCloseRivalManage'],
  ['songPlayersMask', 'song-players-head', 'btnCloseSongPlayers'],
  ['songCatalogMask', 'song-catalog-head', 'btnCloseSongCatalog'],
  ['howToMask', 'app-menu-head', 'btnCloseHowTo'],
  ['feedbackMask', 'app-menu-head', 'btnCloseFeedback'],
  ['supportMask', 'app-menu-head', 'btnCloseSupport'],
  ['policyMask', 'app-menu-head', 'btnClosePolicy'],
  ['accountSwitchMask', 'app-menu-head', 'btnCloseAccountSwitch']
];

export function initAdminUnifiedMenuScreens() {
  for (const [maskId, oldHeaderClass, backId] of ADMIN_UNIFIED_MENU_SCREENS) {
    const mask = $(maskId);
    const oldHeader = mask?.querySelector(`.${oldHeaderClass}`);
    const back = $(backId);
    if (!oldHeader || !back || mask.querySelector('.admin-workspace-header')) continue;
    let heading = oldHeader.querySelector('h3, h2, h1, strong');
    if (!heading) continue;
    if (heading.tagName !== 'STRONG') {
      const unifiedTitle = document.createElement('strong');
      unifiedTitle.id = heading.id;
      unifiedTitle.className = heading.className;
      while (heading.firstChild) unifiedTitle.appendChild(heading.firstChild);
      heading.replaceWith(unifiedTitle);
      heading = unifiedTitle;
    }

    const title = document.createElement('div');
    title.className = 'admin-workspace-title';
    title.appendChild(heading);
    const context = oldHeader.querySelector(
      '.song-catalog-version, .skill-history-context, .skill-ranking-context, ' +
      '.official-ranking-context, .skill-sync-kicker'
    );
    if (context) title.appendChild(context);

    back.className = 'admin-workspace-back';
    back.textContent = '戻る';
    const actions = document.createElement('div');
    actions.className = 'admin-workspace-actions';
    const existingActions = back.closest('.menu-context-actions');
    actions.append(...(existingActions ? existingActions.children : [back]));

    const header = document.createElement('header');
    header.className = 'admin-workspace-header';
    header.append(title, actions);
    oldHeader.replaceWith(header);
    // 見出し以外はスクロール領域にまとめる。見出しを固定表示にすると、
    // 端末や余白によって見出しの上を文字が通るため、スクロールの外に置く。
    const scroller = document.createElement('div');
    scroller.className = 'menu-screen-scroll';
    while (header.nextSibling) scroller.append(header.nextSibling);
    header.after(scroller);
    mask.querySelector('.menu-screen-dialog')?.classList.add('admin-workspace-panel');
  }
}
