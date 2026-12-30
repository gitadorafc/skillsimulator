// スキル対象タブの表示と合計値。
import { $, isAppUi } from '../../utils/dom.js';
import { partsForInstrument } from '../../utils/song-constants.js';
import { appState } from '../../core/state.js';
import { activeInstrument } from '../../core/version-and-instrument.js';
import { renderAdminRegisteredRecords } from '../../admin-register-ui.js';
import { getSkillColorRowByTotalValue } from '../../skill-colors.js';
import { calcTargetTotals, selectSkillTargetRows } from '../../skill-targets.js';
import { renderUserDetailSkillSections } from '../../user-renderer.js';
import { scheduleAdminBoardHeaderAlignment } from '../board/board-list.js';

const refreshAdminViewport = () => {
  if (isAppUi()) {
    syncAdminTwoColumnViewport();
    clampAdminTwoColumnTitles();
    scheduleAdminBoardHeaderAlignment();
  }
};

function getOwnSkillTargetRows(instrument = activeInstrument) {
  return selectSkillTargetRows(appState.scores, partsForInstrument(instrument));
}

export function totals(instrument = activeInstrument) {
  return calcTargetTotals(getOwnSkillTargetRows(instrument));
}

export function getTotalSkillRank(totalValue) {
  return getSkillColorRowByTotalValue(totalValue).rank;
}

export function tintHeaderValues(hot, other, total) {
  const totalRank = getTotalSkillRank(total);
  const rankClass = `score-rank-${totalRank}`;

  const allRankClasses = [
    'score-rank-white',
    'score-rank-orange',
    'score-rank-orange-grad',
    'score-rank-yellow',
    'score-rank-yellow-grad',
    'score-rank-green',
    'score-rank-green-grad',
    'score-rank-blue',
    'score-rank-blue-grad',
    'score-rank-purple',
    'score-rank-purple-grad',
    'score-rank-red',
    'score-rank-red-grad',
    'score-rank-bronze',
    'score-rank-silver',
    'score-rank-gold',
    'score-rank-rainbow',
    'score-rank-deep-rainbow',
    'score-rank-sparkle-rainbow',
    'm-gold-text',
    'm-rainbow-text'
  ];

  ['txtGrandTotal', 'txtHotTotal', 'txtOtherTotal'].forEach(id => {
    const el = $(id);
    if (!el) return;
    el.classList.remove(...allRankClasses);
    // TOTALで決まった帯色をHOT / OTHERにも連動させる。
    el.classList.add(rankClass);
  });
}

// Admin UI: all four tabs share a 400px logical viewport at narrower sizes.
// Zoom the common appScreen, not individual tab contents, so switching to the
// user list or board cannot change the header and tab dimensions.
// Keep the scrollpane proportional to the visual viewport after scaling.
export function syncAdminTwoColumnViewport() {
  const screen = $('appScreen');
  if (!screen) return;
  const adminNewUi = isAppUi();
  const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
  const logicalWidth = 400;
  const scale = adminNewUi && viewportWidth < logicalWidth ? viewportWidth / logicalWidth : 1;

  // All admin surfaces must use the same logical width. Modal masks are
  // siblings of appScreen, so scaling appScreen alone does not scale them.
  const adminOverlayIds = [
    'menuMask', 'mypageModal', 'featureSettingsMask', 'tagSettingsMask',
    'skillSyncMask',   'skillHistoryMask',
    'skillRankingMask', 'officialSkillRankingMask', 'rivalManageMask',
    'songPlayersMask', 'songCatalogMask', 'howToMask', 'feedbackMask', 'supportMask',
    'accountSwitchMask', 'rateCompareMask', 'domModal', 'siteDialogMask',
    'adminModal', 'adminPasswordMask',
    'userDetailPage'
  ];
  const surfaces = [screen, ...adminOverlayIds.map(id => $(id)).filter(Boolean)];
  for (const surface of surfaces) {
    if (scale >= 1) {
      // Do not change display, position, scrolling or other inline state.
      ['zoom', 'width', 'height'].forEach(prop => surface.style.removeProperty(prop));
      continue;
    }
    surface.style.setProperty('zoom', String(scale), 'important');
    surface.style.setProperty('width', `${logicalWidth}px`, 'important');
    surface.style.setProperty('height', `${Math.ceil(viewportHeight / scale)}px`, 'important');
  }
}

// CSS line-clamp combined with an inline HOT badge stretches the badge in
// iOS WebKit. Keep normal inline flow and truncate measured text to two lines.
export function clampAdminTwoColumnTitles() {
  if (!isAppUi() ||
      !document.body.classList.contains('skill-target-columns')) return;
  for (const title of document.querySelectorAll(
      '#viewSkill .ar-title, #viewAllManage .ar-title, ' +
      '#userDetailSkill .ar-title, #userDetailRecords .ar-title')) {
    if (title.closest('.hidden')) continue;
    const name = title.querySelector('.ar-song-name');
    if (!name) continue;
    const full = name.getAttribute('title') || name.textContent || '';
    if (!full) continue;
    name.textContent = full;
    // scrollHeight includes clipped lines even when max-height is 30px.
    if (title.scrollHeight <= title.clientHeight + 1) continue;
    let lo = 0, hi = [...full].length;
    const chars = [...full];
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      name.textContent = chars.slice(0, mid).join('') + '…';
      if (title.scrollHeight <= title.clientHeight + 1) lo = mid;
      else hi = mid - 1;
    }
    name.textContent = chars.slice(0, lo).join('') + '…';
  }
}

export function renderSkill() {
  const target = calcTargetTotals(getOwnSkillTargetRows());

  // Own and viewed skill pages use the same HTML wrapper and section headings.
  $('viewSkill').innerHTML = renderUserDetailSkillSections({
    hotCards: renderAdminRegisteredRecords(target.hotRows, 'SKILL'),
    otherCards: renderAdminRegisteredRecords(target.otherRows, 'SKILL'),
    hotCount: target.hotRows.length,
    otherCount: target.otherRows.length,
    currentTab: $('viewSkill').dataset.songTab,
    emptyMessage: 'まだ登録がありません'
  });
}

// スキル対象のHOT / OTHERタブ。選んだ枠だけを表示し、描き直しても選択を保つ。
function handleSkillTab(event) {
  const button = event.target.closest('[data-song-tab]');
  const view = button?.closest('#viewSkill, #userDetailSkill');
  if (!view) return;
  const tab = button.dataset.songTab;
  view.dataset.songTab = tab;
  for (const item of button.parentElement.children) {
    item.classList.toggle('active', item === button);
    item.setAttribute('aria-pressed', String(item === button));
  }
  for (const section of view.querySelectorAll('[data-song-section]')) {
    section.classList.toggle('song-tab-off', section.dataset.songSection !== tab);
  }
  view.closest('.ui-scroll-body').scrollTop = 0;
}

export function bindSkillViewEvents() {
  document.addEventListener('click', handleSkillTab);
  window.addEventListener('resize', refreshAdminViewport);
  // Safari can resize its visual viewport without issuing a window resize.
  // Keep the 400px logical screen geometry in step with the browser UI.
  if (/iP(?:hone|ad|od)/.test(navigator.userAgent || '')) {
    window.visualViewport?.addEventListener('resize', refreshAdminViewport, {passive:true});
  }
}
