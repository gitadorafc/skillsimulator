// 掲示板タブのスレッド一覧。
import { $, escapeHtml, isAppUi } from '../../utils/dom.js';
import { currentUserId } from '../../core/session.js';
import { activeTabName } from '../../core/tabs.js';
import * as adminBoard from '../../admin-board.js';
import { supabase } from '../../supabase.js';
import { boardThreadCache, openAdminBoardThread } from './board-thread.js';
import { openUserDetail } from '../users/user-detail.js';

let mainBoardThreads = [];
let mainBoardThreadPage = 1;
let mainBoardThreadsLoadedAt = 0;
const BOARD_LIST_CACHE_MS = 60 * 1000;
let prefetchedThreads = null;

// The board toolbar is in the fixed header, while threads are inside the
// scrollable content. Resolve their actual horizontal bounds, not guessed
// paddings; this also handles Safari zoom and scrollbar width.
function alignAdminBoardHeaderToThreads() {
  if (!isAppUi()) return;
  const header = document.getElementById('boardMainFixed');
  const thread = document.querySelector('#boardMainBody .admin-board-thread-card');
  if (!header || header.classList.contains('hidden')) return;
  // Search bar always follows the shared 8px toolbar inset. Only the
  // notice tracks the thread's horizontal bounds inside the scroll region.
  if (!thread) {
    header.style.setProperty('--admin-board-notice-left', '0px');
    header.style.setProperty('--admin-board-notice-right', '0px');
    return;
  }
  const h = header.getBoundingClientRect();
  const t = thread.getBoundingClientRect();
  const scale = header.offsetWidth ? h.width / header.offsetWidth : 1;
  if (!scale || !h.width || !t.width) return;
  const left = (t.left - h.left) / scale - 8;
  const right = (h.right - t.right) / scale - 8;
  header.style.setProperty('--admin-board-notice-left', `${left}px`);
  header.style.setProperty('--admin-board-notice-right', `${right}px`);
}

export function scheduleAdminBoardHeaderAlignment() {
  if (!isAppUi()) return;
  requestAnimationFrame(alignAdminBoardHeaderToThreads);
}

export async function getCurrentBoardAccessStatus() {
  const { data, error } = await supabase.rpc('board_current_user_access_status');
  if (error) throw error;
  return data || { can_access: false, remaining_seconds: 0 };
}

export function formatBoardAccessWait(remainingSeconds) {
  const seconds = Math.max(0, Number(remainingSeconds) || 0);
  const totalMinutes = Math.max(1, Math.floor(seconds / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}後に利用可能`;
}

function renderMainBoardThreadPage() {
  const body = $('boardMainBody');
  if (!body) return;
  const query = String($('boardThreadSearch')?.value || '').trim().toLocaleLowerCase('ja-JP');
  const filtered = query
    ? mainBoardThreads.filter(thread => String(thread?.title || '').toLocaleLowerCase('ja-JP').includes(query))
    : mainBoardThreads;
  const totalPages = Math.max(1, Math.ceil(filtered.length / adminBoard.BOARD_THREAD_PAGE_SIZE));
  mainBoardThreadPage = Math.min(Math.max(1, mainBoardThreadPage), totalPages);
  const start = (mainBoardThreadPage - 1) * adminBoard.BOARD_THREAD_PAGE_SIZE;
  const rows = filtered.slice(start, start + adminBoard.BOARD_THREAD_PAGE_SIZE);
  body.innerHTML = adminBoard.renderAdminBoardThreadList(rows, {
    page: mainBoardThreadPage,
    totalPages,
    emptyMessage: query ? '一致するスレッドがありません。' : 'スレッドはまだありません。'
  });
  scheduleAdminBoardHeaderAlignment();
}

function isBoardCacheFresh() {
  return mainBoardThreads.length > 0 && (Date.now() - mainBoardThreadsLoadedAt) < BOARD_LIST_CACHE_MS;
}

// 次の loadMainBoard() が1回だけ使う。
export function prefetchMainBoardThreads() {
  if (isBoardCacheFresh()) return;
  prefetchedThreads = adminBoard.getAdminBoardThreads();
  prefetchedThreads.catch(() => {});
}

export async function loadMainBoard({ showLoading = true, force = false } = {}) {
  const body = $('boardMainBody');
  if (!body || !currentUserId) return;
  const prefetched = force ? null : prefetchedThreads;
  prefetchedThreads = null;
  if (!force && isBoardCacheFresh()) {
    renderMainBoardThreadPage();
    return;
  }
  if (showLoading) body.innerHTML = '<div class="empty-state">読み込み中...</div>';
  try {
    mainBoardThreads = await (prefetched || adminBoard.getAdminBoardThreads());
    mainBoardThreadsLoadedAt = Date.now();
    renderMainBoardThreadPage();
  } catch (error) {
    body.innerHTML = `<div class="empty-state">取得失敗: ${escapeHtml(error?.message || error)}</div>`;
  }
}

export function invalidateMainBoardCache(threadId = null) {
  mainBoardThreadsLoadedAt = 0;
  if (threadId) boardThreadCache.delete(String(threadId));
}

export async function openBoardAuthorUser(userId, username) {
  $('adminBoardThreadMask').style.display = 'none';
  const origin = activeTabName === 'BOARD' ? 'board' : 'admin-board';
  await openUserDetail(userId, username, origin);
}

export function bindBoardListEvents() {
  $('boardThreadSearch')?.addEventListener('input', () => {
    mainBoardThreadPage = 1;
    renderMainBoardThreadPage();
  });

  $('boardMainBody')?.addEventListener('click', async event => {
    const threadPrev = event.target.closest('[data-board-page-prev="threads"]');
    const threadNext = event.target.closest('[data-board-page-next="threads"]');
    if (threadPrev || threadNext) {
      mainBoardThreadPage += threadNext ? 1 : -1;
      renderMainBoardThreadPage();
      $('boardMainBody').scrollIntoView({ behavior:'smooth', block:'start' });
      return;
    }
    const boardAuthor = event.target.closest('[data-board-open-user]');
    if (boardAuthor) {
      event.preventDefault();
      event.stopPropagation();
      await openBoardAuthorUser(boardAuthor.dataset.boardOpenUser, boardAuthor.dataset.boardOpenUserName || '');
      return;
    }
    const openThread = event.target.closest('[data-board-open-thread]');
    if (openThread) await openAdminBoardThread(openThread.dataset.boardOpenThread);
  });
}
