// スマホの「戻る」（スワイプ・戻るボタン）で、開いている画面だけを1つ閉じる。
// 画面の深さと同じ数だけ履歴を積み、戻る操作で減った分だけ各画面の「戻る」ボタンを押す。
import { $, isAppUi, isDesktopWidth } from '../utils/dom.js';
import { isOverlayVisible } from './scroll.js';
import { appState } from './state.js';

// メニューから開く画面は「戻る」でメニューへ戻るので2段。PC幅では常設メニューなので1段。
const fromMenu = () => isDesktopWidth() ? 1 : 2;

// 手前に表示されるものから順に並べる。[画面のid, 閉じるボタンのid（または処理）, 深さ]
const SCREENS = [
  ['tutorialLayer', () => {
    if (!$('btnTutorialBack').classList.contains('hidden')) $('btnTutorialBack').click();
  }, 1],
  ['siteDialogMask', () => $($('siteDialogCancel').classList.contains('hidden') ? 'siteDialogOk' : 'siteDialogCancel').click(), 1],
  ['adminBoardImageViewerMask', 'btnAdminBoardImageViewerClose', 1],
  ['adminBoardReportMask', 'btnAdminBoardReportClose', 1],
  ['adminBoardEditorMask', 'btnAdminBoardEditorClose', 1],
  ['adminPasswordMask', 'btnAdminPasswordCancel', 1],
  ['adminCsvMask', 'btnAdminCsvCancel', 1],
  ['adminJacketMask', 'adminJacketCancel', 1],
  ['adminSongPositionMask', 'btnAdminSongPositionClose', 1],
  ['adminSongFormMask', 'btnAdminSongFormClose', 1],
  ['domModal', 'btnCancelForm', () => 1 + (appState.catalogScoreReturn ? fromMenu() : 0)],
  ['rateCompareMask', 'btnCloseRateCompare', 1],
  ['howToMask', 'btnCloseHowTo', () => $('howToMask').classList.contains('howto-contextual') ? 1 : fromMenu()],
  ['userDetailPage', 'btnCloseUserDetail', () => 1 + userDetailOriginDepth()],
  ['adminBoardThreadMask', 'btnAdminBoardThreadClose', 1],
  ['adminModal', 'btnCloseAdmin', 1],
  ['accountSwitchMask', 'btnCloseAccountSwitch', () => fromMenu() + 1],
  ['mypageModal', 'btnCloseMypage', fromMenu],
  ['featureSettingsMask', 'btnCloseFeatureSettings', fromMenu],
  ['tagSettingsMask', 'btnCloseTagSettings', fromMenu],
  ['skillSyncMask', 'btnCloseSkillSync', fromMenu],
  ['skillHistoryMask', 'btnCloseSkillHistory', () => $('skillHistoryMask').classList.contains('after-sync') ? 1 : fromMenu()],
  ['skillRankingMask', 'btnCloseSkillRanking', fromMenu],
  ['officialSkillRankingMask', 'btnCloseOfficialSkillRanking', fromMenu],
  ['rivalManageMask', 'btnCloseRivalManage', fromMenu],
  ['songPlayersMask', 'btnCloseSongPlayers', fromMenu],
  ['songCatalogMask', 'btnCloseSongCatalog', fromMenu],
  ['feedbackMask', 'btnCloseFeedback', fromMenu],
  ['supportMask', 'btnCloseSupport', fromMenu],
  // ログイン前の画面からも開く。そのときはメニューを通らない。
  ['policyMask', 'btnClosePolicy', () => isAppUi() ? fromMenu() : 1],
  ['menuMask', 'btnCloseMenu', 1]
];

let getUserDetailOrigin = () => null;
let base = 0;       // 再読み込み前の履歴が残っているときの、いまの画面の開始位置
let position = 0;   // いまいる履歴の番号
let moving = false; // history.go() の完了待ち

// ユーザー詳細は、開いた元の画面（ライバル・プレイヤー検索・スレッド）へ戻る。
function userDetailOriginDepth() {
  const origin = getUserDetailOrigin();
  if (origin === 'rivals' || origin === 'song-players') return fromMenu();
  return origin === 'board' || origin === 'admin-board' ? 1 : 0;
}

const openScreens = () => SCREENS.filter(([id]) => isOverlayVisible($(id)));
const depth = () => openScreens().reduce((sum, [, , levels]) =>
  sum + (typeof levels === 'function' ? levels() : levels), 0);

function closeTopScreen() {
  const close = openScreens()[0][1];
  if (typeof close === 'function') close();
  else $(close).click();
}

function move(distance) {
  moving = true;
  history.go(distance);
}

function syncHistory() {
  if (moving) return;
  const wanted = base + depth();
  if (wanted < position) {
    move(wanted - position);
    return;
  }
  while (position < wanted) history.pushState({ screen: ++position }, '');
}

function handlePopState(event) {
  const target = Number(event.state?.screen) || 0;
  if (moving) {
    moving = false;
    position = target;
    syncHistory();
    return;
  }
  // 「進む」で閉じた画面は開き直せないので、元の位置へ戻す。
  if (target > position) {
    move(position - target);
    return;
  }
  position = target;
  if (target < base) {
    base = 0;
    if (target) move(-target);
    return;
  }
  while (base + depth() > target) {
    const before = depth();
    closeTopScreen();
    if (depth() >= before) break;
  }
  syncHistory();
}

export function bindBackNavigationEvents({ userDetailOrigin }) {
  getUserDetailOrigin = userDetailOrigin;
  base = position = Number(history.state?.screen) || 0;
  const observer = new MutationObserver(syncHistory);
  for (const [id] of SCREENS) {
    const screen = $(id);
    if (screen) observer.observe(screen, { attributes: true, attributeFilter: ['style', 'class'] });
  }
  window.addEventListener('popstate', handlePopState);
}
