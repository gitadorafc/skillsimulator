// 使い方画面。
import { $, isAppUi, isDesktopWidth } from '../../utils/dom.js';
import { closeMenu, openMenu } from '../../core/menu.js';
import { songCatalogState } from '../songs/song-catalog.js';

let contextualHowTo = false;

// 各メニュー画面の戻るボタンの左へ、対応する説明への入口をまとめて配置する。
const contextualHelpTargets = {
  btnCloseMypage: 'howto-mypage',
  btnCloseFeatureSettings: 'howto-settings',
  btnCloseAccountSwitch: 'howto-accounts',
  btnCloseTagSettings: 'howto-tags',
  btnCloseSkillSync: 'howto-sync',
  btnCloseSkillHistory: 'howto-share',
  btnCloseSkillRanking: 'howto-ranking',
  btnCloseOfficialSkillRanking: 'howto-official',
  btnCloseRivalManage: 'howto-rivals',
  btnCloseFeedback: 'howto-feedback',
  btnCloseSupport: 'howto-support',
  btnCloseSongCatalog: () => songCatalogState.favoriteSlot ? 'howto-favorites' : 'howto-catalog'
};

function openHowTo(sectionId = null) {
  contextualHowTo = typeof sectionId === 'string' && !!document.getElementById(sectionId);
  if (!contextualHowTo) closeMenu();
  const mask = $('howToMask');
  $('howToTitle').textContent = contextualHowTo
    ? document.getElementById(sectionId).querySelector('b').textContent : '使い方';
  mask.classList.toggle('howto-contextual', contextualHowTo);
  mask.querySelectorAll('.howto-body section').forEach(section => {
    section.classList.toggle('howto-active', contextualHowTo && section.id === sectionId);
  });
  mask.style.display = 'flex';
  // The desktop admin workspace scrolls on the mask; compact dialogs
  // retain their own scrollable help body.
  mask.querySelector('.howto-body').scrollTop = 0;
  mask.scrollTop = 0;
}

function closeHowTo(returnToMenu = false) {
  $('howToMask').style.display = 'none';
  if (returnToMenu && !contextualHowTo) openMenu();
  contextualHowTo = false;
}

export function bindHowToEvents() {
  for (const [backId, section] of Object.entries(contextualHelpTargets)) {
    const back = $(backId);
    if (!back) continue;
    const actions = document.createElement('div');
    actions.className = 'menu-context-actions';
    const help = document.createElement('button');
    help.type = 'button';
    help.className = 'menu-context-help';
    help.textContent = '使い方';
    help.addEventListener('click', () => openHowTo(typeof section === 'function' ? section() : section));
    back.before(actions);
    actions.append(help, back);
  }

  $('howToMask').querySelector('.howto-index').addEventListener('click', event => {
    const link = event.target.closest('a[href^="#howto-"]');
    if (!link) return;
    event.preventDefault();
    const section = document.getElementById(link.getAttribute('href').slice(1));
    if (!section) return;
    const mask = $('howToMask');
    const body = mask.querySelector('.howto-body');
    const scroller = isAppUi()
      && isDesktopWidth() ? mask : body;
    scroller.scrollTo({
      top: scroller.scrollTop + section.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 8,
      behavior: 'smooth'
    });
  });

  $('btnMenuHowTo').addEventListener('click', openHowTo);

  $('btnCloseHowTo').addEventListener('click', () => closeHowTo(true));
  $('howToMask').addEventListener('click', e => { if (e.target === $('howToMask')) closeHowTo(); });
}
