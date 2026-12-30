// ほかのユーザーの詳細画面。
import { $, escapeHtml } from '../../utils/dom.js';
import { getUserPublicProfile } from '../../core/profile.js';
import { currentUserId } from '../../core/session.js';
import { appState } from '../../core/state.js';
import { activeInstrument, activeVersionId } from '../../core/version-and-instrument.js';
import { renderAdminRegisteredRecords } from '../../admin-register-ui.js';
import { formatSkill } from '../../scores.js';
import { calcTargetTotals, compareSkillRows } from '../../skill-targets.js';
import { renderUserDetailSkillSections } from '../../user-renderer.js';
import { getUserSkillTargets } from '../../users.js';
import { refreshUserDetailBoardBan } from '../board/board-moderation.js';
import { adminBoardCurrentThreadId } from '../board/board-thread.js';
import {
  filterBySongTab, getPublicUserRegisteredScores, getVisibleRegisteredRows,
  renderRegisteredSongList, showMoreRegisteredSongs
} from '../records/record-list.js';
import { getTotalSkillRank } from '../skill/skill-view.js';
import { getRivalState, loadFavorites, openRivalManage, toggleRivalFromDetail } from './rivals.js';
import { reopenSongPlayers } from './song-players.js';

export let viewedUserId = null;
export let viewedUserName = '';
let viewedUserProfile = null;
let viewedUserRegisteredScores = [];
export let userDetailReturnTarget = null;

export function renderViewedUserSkill() {
  const target = calcTargetTotals(appState.viewedUserScores);

  $('userDetailHot').textContent = formatSkill(target.hot);
  $('userDetailOther').textContent = formatSkill(target.other);
  $('userDetailTotal').textContent = formatSkill(target.total);

  const rankClass = `score-rank-${getTotalSkillRank(target.total)}`;
  ['userDetailTotal', 'userDetailHot', 'userDetailOther'].forEach(id => {
    const el = $(id);
    // 自分のヘッダーと同じscore-val描画をそのまま使う。
    el.className = `score-val user-detail-skill-value ${rankClass}`;
  });


  $('userDetailSkill').innerHTML = renderUserDetailSkillSections({
    hotCards: renderAdminRegisteredRecords(target.hotRows, 'SKILL', true),
    otherCards: renderAdminRegisteredRecords(target.otherRows, 'SKILL', true),
    hotCount: target.hotRows.length,
    otherCount: target.otherRows.length,
    currentTab: $('userDetailSkill').dataset.songTab
  });
}

// 名前の右の☆。GF/DMの切替に合わせて、表示中の楽器のライバル登録を示す。
export function renderUserDetailRival() {
  const button = $('btnUserDetailRival');
  const canRegister = Boolean(viewedUserId) && viewedUserId !== currentUserId;
  button.classList.toggle('hidden', !canRegister);
  if (!canRegister) return;

  const { registered, pending } = getRivalState(viewedUserId, activeInstrument);
  button.classList.toggle('active', Boolean(registered));
  button.disabled = registered === null || pending;
  button.querySelector('.star').textContent = registered ? '★' : '☆';
  button.querySelector('.label').textContent = registered ? '登録中' : 'ライバル';
  button.setAttribute('aria-label',
    `${viewedUserName}を${activeInstrument}ライバル${registered ? 'から外す' : 'に登録'}`);
}

function setUserDetailTab(tab) {
  document.querySelectorAll('[data-user-detail-tab]').forEach(button => {
    button.classList.toggle('active', button.dataset.userDetailTab === tab);
  });

  $('userDetailSkill').classList.toggle('hidden', tab !== 'skill');
  $('userDetailRecords').classList.toggle('hidden', tab !== 'records');
}

export function renderViewedUserRegisteredScores() {
  const allRows = [...viewedUserRegisteredScores].sort(compareSkillRows);
  const data = filterBySongTab(allRows, appState.viewedUserRegisteredTab);
  const visibleRows = getVisibleRegisteredRows(data, appState.viewedUserRegisteredBatch);

  $('userDetailRecords').innerHTML = renderRegisteredSongList(visibleRows, data.length, allRows, true);
}

async function loadViewedUserRegisteredScores() {
  if (!viewedUserId || !viewedUserProfile?.registration_public) return;

  $('userDetailRecords').innerHTML = '<div class="empty-state">読み込み中...</div>';

  try {
    viewedUserRegisteredScores = await getPublicUserRegisteredScores(
      viewedUserId,
      activeInstrument,
      activeVersionId
    );
    appState.viewedUserRegisteredBatch = 1;
    renderViewedUserRegisteredScores();
  } catch (e) {
    $('userDetailRecords').innerHTML =
      `<div class="empty-state">登録曲の取得に失敗しました: ${escapeHtml(e.message)}</div>`;
  }
}

export async function openUserDetail(userId, username, returnTarget = null) {
  userDetailReturnTarget = returnTarget;
  viewedUserId = userId;
  viewedUserName = username;
  viewedUserProfile = null;
  viewedUserRegisteredScores = [];
  appState.viewedUserRegisteredBatch = 1;
  appState.viewedUserRegisteredTab = 'ALL';
  delete $('userDetailSkill').dataset.songTab;

  $('userDetailName').textContent = username;
  $('userDetailSkill').innerHTML = '<div class="empty-state">読み込み中...</div>';
  $('userDetailRecords').innerHTML = '';
  $('userDetailTabs').classList.add('hidden');
  document.querySelector('.user-detail-sticky')?.classList.add('user-detail-no-tabs');
  $('userDetailXLink').classList.add('hidden');
  $('userDetailXLink').removeAttribute('href');
  setUserDetailTab('skill');
  const detailPage = $('userDetailPage');
  detailPage.classList.add('user-detail-open');
  detailPage.style.display = 'flex';
  refreshUserDetailBoardBan(userId).catch(console.error);
  renderUserDetailRival();
  if (userId !== currentUserId) loadFavorites();

  try {
    const [skillRows, profile] = await Promise.all([
      getUserSkillTargets(userId, activeInstrument, activeVersionId),
      getUserPublicProfile(userId)
    ]);

    appState.viewedUserScores = skillRows;
    viewedUserProfile = profile;
    renderViewedUserSkill();

    const recordsPublic = Boolean(profile?.registration_public);
    $('userDetailTabs').classList.toggle('hidden', !recordsPublic);
    document.querySelector('.user-detail-sticky')?.classList.toggle(
      'user-detail-no-tabs',
      !recordsPublic
    );

    const xId = String(profile?.x_id || '').trim();
    if (profile?.x_public && /^[A-Za-z0-9_]{1,15}$/.test(xId)) {
      const link = $('userDetailXLink');
      link.href = `https://x.com/${encodeURIComponent(xId)}`;
      link.title = `@${xId}`;
      link.classList.remove('hidden');
    }
  } catch (e) {
    $('userDetailSkill').innerHTML =
      `<div class="empty-state">取得に失敗しました: ${escapeHtml(e.message)}</div>`;
  }
}

export function closeUserDetail(returnToOrigin = false) {
  const returnTarget = userDetailReturnTarget;
  const detailPage = $('userDetailPage');
  detailPage.classList.remove('user-detail-open');
  detailPage.style.display = 'none';
  appState.viewedUserScores = [];
  viewedUserRegisteredScores = [];
  appState.viewedUserRegisteredBatch = 1;
  viewedUserProfile = null;
  viewedUserId = null;
  viewedUserName = '';
  userDetailReturnTarget = null;
  $('userDetailXLink').classList.add('hidden');
  $('userDetailTabs').classList.add('hidden');
  $('btnUserDetailBoardBan')?.classList.add('hidden');
  setUserDetailTab('skill');

  if (returnToOrigin && returnTarget === 'rivals') {
    openRivalManage();
  } else if (returnToOrigin && returnTarget === 'song-players') {
    reopenSongPlayers();
  } else if (returnToOrigin && (returnTarget === 'admin-board' || returnTarget === 'board') && adminBoardCurrentThreadId) {
    $('adminBoardThreadMask').style.display = 'flex';
  }
}

export function bindUserDetailEvents() {
  $('btnCloseUserDetail').addEventListener('click', () => closeUserDetail(true));
  $('btnUserDetailRival').addEventListener('click', () =>
    toggleRivalFromDetail(viewedUserId, viewedUserName, activeInstrument));
  $('userDetailTabs').addEventListener('click', async e => {
    const button = e.target.closest('[data-user-detail-tab]');
    if (!button) return;

    const tab = button.dataset.userDetailTab;
    setUserDetailTab(tab);

    if (tab === 'records' && !viewedUserRegisteredScores.length) {
      await loadViewedUserRegisteredScores();
    }
  });

  $('userDetailRecords').addEventListener('click', e => {
    const button = e.target.closest('[data-user-detail-records-more]');
    if (!button) return;

    showMoreRegisteredSongs(true);
  });
}
