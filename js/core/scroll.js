// メイン画面のスクロールと、ダイアログ表示中の背面スクロール固定。
import { $, isAppUi, isDesktopWidth } from '../utils/dom.js';
import { activeTabName } from './tabs.js';

let globalModalScrollY = 0;
let globalModalScrollLocked = false;
let globalModalUsedAppScroller = false;
let appScrollEndTimer = null;

const GLOBAL_SCROLL_LOCK_OVERLAYS = [
  '#menuMask',
  '#featureSettingsMask',
  '#feedbackMask',
  '#supportMask',
  '#howToMask',
  '#policyMask',
  '#rivalManageMask',
  '#mypageModal',
  '#skillSyncMask',
  '#skillHistoryMask',
  '#officialSkillRankingMask',
  '#songPlayersMask',
  '#songCatalogMask',
  '#accountSwitchMask',
  '#rateCompareMask',
  '#siteDialogMask',
  '#adminModal',
  '#adminPasswordMask'
];

// モーダル表示中は背面のメイン画面をスクロールさせない。
// style/classの切替を監視するため、登録曲詳細・マイページ・エラー等にも共通適用。
const modalScrollObserver = new MutationObserver(() => {
  requestAnimationFrame(syncGlobalModalScrollLock);
});

export function isOverlayVisible(element) {
  if (!element) return false;
  // PC幅のメニューは左に出したままなので、重なる画面には数えない。
  if (element.id === 'menuMask' && isAppUi() && isDesktopWidth()) return false;
  const style = getComputedStyle(element);
  return style.display !== 'none' &&
         style.visibility !== 'hidden' &&
         style.opacity !== '0';
}

function hasVisibleGlobalOverlay() {
  return GLOBAL_SCROLL_LOCK_OVERLAYS.some(selector =>
    isOverlayVisible(document.querySelector(selector))
  );
}

export function getAppScroller() {
  if (!document.body.classList.contains('app-scroll-layout')) return null;
  return document.querySelector('#appScreen > .p-container');
}

export function getMainPageScrollTop() {
  const scroller = getAppScroller();
  return scroller
    ? scroller.scrollTop
    : (window.scrollY || window.pageYOffset || 0);
}

export function scrollMainPageTo(top, behavior = 'auto') {
  const nextTop = Math.max(0, Number(top) || 0);
  const scroller = getAppScroller();
  if (scroller) {
    scroller.scrollTo({ top:nextTop, left:0, behavior });
    return;
  }
  window.scrollTo({ top:nextTop, left:0, behavior });
}

function markAppScrolling() {
  if (!document.body.classList.contains('app-scroll-layout')) return;
  document.body.classList.add('app-scrolling');
  clearTimeout(appScrollEndTimer);
  appScrollEndTimer = setTimeout(() => {
    document.body.classList.remove('app-scrolling');
  }, 100);
}

export function syncUserListHeaderVisibility() {
  const slot = $('userListHeaderSlot');
  if (!slot) return;
  const visible = document.body.classList.contains('app-scroll-layout') &&
    activeTabName === 'USERS';
  slot.classList.toggle('hidden', !visible);
}

export function applyAppScrollLayout(enabled) {
  const shouldEnable = Boolean(enabled);
  const wasEnabled = document.body.classList.contains('app-scroll-layout');
  if (shouldEnable === wasEnabled) {
    syncUserListHeaderVisibility();
    return;
  }

  const previousTop = getMainPageScrollTop();
  document.documentElement.classList.toggle('app-scroll-layout', shouldEnable);
  document.body.classList.toggle('app-scroll-layout', shouldEnable);
  syncUserListHeaderVisibility();
  if (!shouldEnable) {
    clearTimeout(appScrollEndTimer);
    document.body.classList.remove('app-scrolling');
  }

  if (shouldEnable) {
    window.scrollTo({ top:0, left:0, behavior:'auto' });
  }

  requestAnimationFrame(() => {
    if (shouldEnable) {
      getAppScroller()?.scrollTo({ top:previousTop, left:0, behavior:'auto' });
    } else if (!$('appScreen').classList.contains('hidden')) {
      window.scrollTo({ top:previousTop, left:0, behavior:'auto' });
    }
  });
}

// 背景のページを現在位置に固定する（iOS Safariで背面が動くのを防ぐ）。
export function pinBodyAt(scrollY) {
  Object.assign(document.body.style, {
    position: 'fixed', top: `-${scrollY}px`, left: '0', right: '0', width: '100%'
  });
}

export function unpinBody() {
  Object.assign(document.body.style, { position: '', top: '', left: '', right: '', width: '' });
}

function lockMainPageScroll() {
  // スコア登録モーダルは既存のiOS Safari専用ロック処理を使用する。
  if (document.body.classList.contains('score-modal-open')) return;
  if (globalModalScrollLocked) return;

  const appScroller = getAppScroller();
  globalModalScrollY = getMainPageScrollTop();
  globalModalUsedAppScroller = Boolean(appScroller);
  globalModalScrollLocked = true;

  document.body.classList.add('global-modal-scroll-lock');
  if (globalModalUsedAppScroller) return;

  pinBodyAt(globalModalScrollY);
}

function unlockMainPageScroll() {
  if (!globalModalScrollLocked) return;

  globalModalScrollLocked = false;
  document.body.classList.remove('global-modal-scroll-lock');

  const usedAppScroller = globalModalUsedAppScroller;
  globalModalUsedAppScroller = false;

  // スコア登録モーダルが開いている場合は、そちらの固定を壊さない。
  if (document.body.classList.contains('score-modal-open')) return;

  unpinBody();

  if (usedAppScroller && getAppScroller()) {
    getAppScroller().scrollTo({ top:globalModalScrollY, left:0, behavior:'auto' });
  } else {
    window.scrollTo({ top:globalModalScrollY, left:0, behavior:'auto' });
  }
}

export function syncGlobalModalScrollLock() {
  if (hasVisibleGlobalOverlay()) {
    lockMainPageScroll();
  } else {
    unlockMainPageScroll();
  }
}

export function bindScrollEvents() {
  GLOBAL_SCROLL_LOCK_OVERLAYS.forEach(selector => {
    const element = document.querySelector(selector);
    if (element) {
      modalScrollObserver.observe(element, {
        attributes: true,
        attributeFilter: ['style', 'class']
      });
    }
  });
  requestAnimationFrame(syncGlobalModalScrollLock);

  // Both pages share the same two-row frame/scroll-body contract.
  // Listen to both viewed-user tabs: the active one is the scrolling element.
  [
    ...document.querySelectorAll('#appScreen > .ui-scroll-body, #userDetailPage > .ui-scroll-body'),
    $('adminBody')
  ].filter(Boolean).forEach(scroller => {
    scroller.addEventListener('scroll', markAppScrolling, { passive:true });
  });
}
