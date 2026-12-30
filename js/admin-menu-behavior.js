import { isAppUi, isDesktopWidth } from './utils/dom.js';

// PC幅のサイドメニューの選択状態。
const ADMIN_BACK_IDS = new Set([
  'btnCloseMypage', 'btnCloseFeatureSettings', 'btnCloseTagSettings',
  'btnCloseSkillSync',
  'btnCloseSkillHistory', 'btnCloseSkillRanking', 'btnCloseOfficialSkillRanking',
  'btnCloseRivalManage', 'btnCloseSongCatalog', 'btnCloseHowTo',
  'btnCloseFeedback', 'btnCloseSupport'
]);

export function installAdminMenuBackReset(clearSelection) {
  document.addEventListener('click', event => {
    if (!isAppUi() || !isDesktopWidth()) return;
    const button = event.target instanceof Element ? event.target.closest('button') : null;
    if (!button || !ADMIN_BACK_IDS.has(button.id)) return;
    // A return/back action is not a selected destination. Never leave the
    // previous sidebar entry highlighted after its workspace is dismissed.
    clearSelection();
  }, true);
}

export function isAdminConfirmedSongPartChange(selectedSong, typedTitle) {
  return Boolean(selectedSong && typedTitle.trim() === selectedSong.title);
}
