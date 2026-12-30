// ユーザー一覧タブ。
import { $, escapeHtml } from '../../utils/dom.js';
import { renderPagerControls } from '../../utils/pager.js';
import { getAppScroller, getMainPageScrollTop, scrollMainPageTo } from '../../core/scroll.js';
import { appState } from '../../core/state.js';
import { activeInstrument, activeVersionId } from '../../core/version-and-instrument.js';
import { formatSkill } from '../../scores.js';
import { renderUserListHead, renderUserListRow } from '../../user-renderer.js';
import { fetchAdminUserListCached } from '../admin/users.js';
import { getTotalSkillRank } from '../skill/skill-view.js';
import { toggleFavorite } from './rivals.js';
import { openUserDetail } from './user-detail.js';

const USER_LIST_PAGE_SIZE = 30;
let userListLoadSeq = 0;
let userSearchTimer = null;

function scrollUserListPageToTop() {
  if (getAppScroller()) {
    scrollMainPageTo(0);
    return;
  }

  const sticky = document.querySelector('.user-list-sticky');
  const header = document.querySelector('.p-header');
  const firstRow = document.querySelector('#userList .user-list-row');
  if (!sticky || !header || !firstRow) return;

  const stickyHeight = Math.ceil(sticky.getBoundingClientRect().height);
  const stickyTopGap = 6;
  const headerHeight = Math.ceil(header.getBoundingClientRect().height);

  // 現在どこまでスクロールしていても、
  // 新しいページの1人目が「検索窓＋並び替え欄」の直下に来るよう絶対位置で補正する。
  const desiredFirstRowTop = headerHeight + stickyTopGap + stickyHeight;
  const currentFirstRowTop = firstRow.getBoundingClientRect().top;
  const currentScrollTop = window.scrollY || window.pageYOffset || 0;
  const targetY = Math.max(
    0,
    currentScrollTop + currentFirstRowTop - desiredFirstRowTop
  );

  scrollMainPageTo(targetY);

  // iPhone Safariでレイアウト確定が1フレーム遅れる場合の最終補正。
  requestAnimationFrame(() => {
    const correction = firstRow.getBoundingClientRect().top - desiredFirstRowTop;
    if (Math.abs(correction) > 1) {
      scrollMainPageTo(getMainPageScrollTop() + correction);
    }
  });
}

export async function loadUsers({ resetPage = false, forceRefresh = false } = {}) {
  const requestSeq = ++userListLoadSeq;
  const keyword = $('userSearch')?.value || '';
  const instrument = activeInstrument;
  const versionId = activeVersionId;

  try {
    const rows = await fetchAdminUserListCached(keyword, instrument, versionId, forceRefresh);

    // 古い再取得結果が後から返ってきても現在の表示を巻き戻さない。
    if (
      requestSeq !== userListLoadSeq ||
      instrument !== activeInstrument ||
      versionId !== activeVersionId ||
      keyword !== ($('userSearch')?.value || '')
    ) {
      return;
    }

    appState.publicUsers = rows;

    // 検索・VERSION変更・楽器変更など、明示的な条件変更時だけ1ページ目へ。
    // focus/visibilitychange等の自動再取得では現在ページを維持する。
    if (resetPage) appState.userListPage = 0;

    renderUsers();
  } catch (e) {
    if (requestSeq !== userListLoadSeq) return;
    $('userList').innerHTML = `<div class="empty-state">ユーザーリストの取得に失敗しました: ${escapeHtml(e.message)}</div>`;
  }
}

export function syncUserListSortControls() {
  const keySelect = $('userListSortKey');
  const directionSelect = $('userListSortDirection');
  if (keySelect) keySelect.value = appState.userListSort.key;
  if (directionSelect) directionSelect.value = appState.userListSort.dir;
}

export function renderUsers() {
  const { key, dir } = appState.userListSort;
  const sign = dir === 'asc' ? 1 : -1;
  syncUserListSortControls();

  const users = [...appState.publicUsers].sort((a, b) => {
    const gfA = Number(a.gf_skill) || 0, gfB = Number(b.gf_skill) || 0;
    const dmA = Number(a.dm_skill) || 0, dmB = Number(b.dm_skill) || 0;
    const totalA = gfA + dmA, totalB = gfB + dmB;
    const nameA = String(a.username || ''), nameB = String(b.username || '');
    const compareNameAsc = () => nameA.localeCompare(nameB, 'ja');

    if (key === 'gf' || key === 'dm') {
      const primaryA = key === 'gf' ? gfA : dmA;
      const primaryB = key === 'gf' ? gfB : dmB;
      const primaryResult = (primaryA - primaryB) * sign;
      if (primaryResult) return primaryResult;

      // GF/DMが同値ならTOTAL、さらに同値ならユーザー名で順序を固定する。
      const totalResult = (totalA - totalB) * sign;
      return totalResult || compareNameAsc();
    }

    if (key === 'total') {
      return (totalA - totalB) * sign || compareNameAsc();
    }

    return dir === 'asc'
      ? compareNameAsc()
      : nameB.localeCompare(nameA, 'ja');
  });

  const totalPages = Math.max(1, Math.ceil(users.length / USER_LIST_PAGE_SIZE));
  if (appState.userListPage >= totalPages) appState.userListPage = totalPages - 1;

  const pageStart = appState.userListPage * USER_LIST_PAGE_SIZE;
  const pageUsers = users.slice(pageStart, pageStart + USER_LIST_PAGE_SIZE);

  $('userListHead').innerHTML = renderUserListHead({ key, dir });

  // 順位はスキル順に全員を並べているときだけ表示する（検索中・名前順では意味を持たない）。
  const showPosition = key !== 'name' && !$('userSearch')?.value.trim();
  const sortSkill = user => {
    const gf = Number(user.gf_skill) || 0, dm = Number(user.dm_skill) || 0;
    return key === 'gf' ? gf : key === 'dm' ? dm : gf + dm;
  };

  $('userList').innerHTML = pageUsers.map((user, index) => {
    const order = pageStart + index;
    const position = !showPosition || !sortSkill(user) ? null
      : dir === 'asc' ? users.length - order : order + 1;
    const gf = Number(user.gf_skill) || 0;
    const dm = Number(user.dm_skill) || 0;
    const combined = gf + dm;
    const gfClass = `score-rank-${getTotalSkillRank(gf)}`;
    const dmClass = `score-rank-${getTotalSkillRank(dm)}`;
    // TOTALの色はGF/DMのうち高い方のスキルカラーを採用する。
    const totalClass = `score-rank-${getTotalSkillRank(Math.max(gf, dm))}`;
    return renderUserListRow({
      user,
      gfSkill: gf,
      dmSkill: dm,
      totalSkill: combined,
      gfClass,
      dmClass,
      totalClass,
      position,
      rowRank: getTotalSkillRank(Math.max(gf, dm)),
      instrument: activeInstrument,
      formatSkill
    });
  }).join('') || '<div class="empty-state">該当するユーザーがいません</div>';

  const pager = $('userListPager');
  if (pager) {
    if (!users.length || totalPages <= 1) {
      pager.innerHTML = users.length
        ? `<span class="user-list-page-summary">${users.length}件</span>`
        : '';
    } else {
      pager.innerHTML = `
        <div class="user-pager-main">${renderPagerControls({ totalPages, currentPage: appState.userListPage })}</div>
        <div class="user-list-page-summary">${users.length}件</div>
      `;
    }
  }
}

// ユーザー一覧の行と、行の中の☆ボタン。
async function handleUserListClick(e) {
  const favoriteToggle = e.target.closest('[data-favorite-user]');
  const userOpen = e.target.closest('[data-user-open]');

  if (favoriteToggle) {
    e.preventDefault();
    e.stopPropagation();
    await toggleFavorite(favoriteToggle.dataset.favoriteUser, favoriteToggle.dataset.favoriteInstrument || activeInstrument);
    return;
  }

  if (userOpen && !favoriteToggle) {
    await openUserDetail(userOpen.dataset.userOpen, userOpen.dataset.userName);
  }
}

export function bindUserListEvents() {
  $('userListHead').addEventListener('click', event => {
    const column = event.target.closest('[data-user-sort]')?.dataset.userSort;
    if (!column) return;
    const sort = appState.userListSort;
    if (sort.key === column) sort.dir = sort.dir === 'asc' ? 'desc' : 'asc';
    else Object.assign(sort, { key: column, dir: column === 'name' ? 'asc' : 'desc' });
    appState.userListPage = 0;
    renderUsers();
    scrollUserListPageToTop();
  });

  $('userSearch').addEventListener('input', () => {
    clearTimeout(userSearchTimer);
    userSearchTimer = setTimeout(() => loadUsers({ resetPage: true }), 250);
  });

  $('userListSortKey')?.addEventListener('change', event => {
    appState.userListSort.key = event.target.value;
    appState.userListPage = 0;
    renderUsers();
  });
  $('userListSortDirection')?.addEventListener('change', event => {
    appState.userListSort.dir = event.target.value;
    appState.userListPage = 0;
    renderUsers();
  });
  $('userListPager')?.addEventListener('click', e => {
    const navButton = e.target.closest('[data-user-page]');

    if (navButton && !navButton.disabled) {
      if (navButton.dataset.userPage === 'prev' && appState.userListPage > 0) {
        appState.userListPage--;
      } else if (navButton.dataset.userPage === 'next') {
        const totalPages = Math.max(1, Math.ceil(appState.publicUsers.length / USER_LIST_PAGE_SIZE));
        if (appState.userListPage + 1 >= totalPages) return;
        appState.userListPage++;
      } else {
        return;
      }
    } else {
      return;
    }

    renderUsers();
    requestAnimationFrame(scrollUserListPageToTop);
  });

  $('userListPager')?.addEventListener('change', e => {
    const select = e.target.closest('[data-user-page-select]');
    if (!select) return;

    const nextPage = Number(select.value);
    const totalPages = Math.max(1, Math.ceil(appState.publicUsers.length / USER_LIST_PAGE_SIZE));
    if (!Number.isInteger(nextPage) || nextPage < 0 || nextPage >= totalPages) return;

    appState.userListPage = nextPage;
    renderUsers();
    requestAnimationFrame(scrollUserListPageToTop);
  });

  document.addEventListener('click', handleUserListClick);
}
