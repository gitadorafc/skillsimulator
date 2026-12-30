// 掲示板の通報と、管理画面での投稿禁止・容量の管理。
import { $, escapeHtml } from '../../utils/dom.js';
import { showSiteConfirm, showSiteDialog, showSitePrompt } from '../../core/dialogs.js';
import { appState } from '../../core/state.js';
import { activeVersionId } from '../../core/version-and-instrument.js';
import * as adminBoard from '../../admin-board.js';
import { getAdminUsers } from '../../admin.js';
import { adminTab } from '../admin/admin-screen.js';
import { adminUsers, loadAdminUsers } from '../admin/users.js';
import { openBoardAuthorUser } from './board-list.js';
import { adminBoardCurrentData, jumpToBoardPost, openAdminBoardThread } from './board-thread.js';
import { viewedUserId } from '../users/user-detail.js';

let adminBoardMode = 'blocked';
let adminBoardReportTarget = null;

export async function refreshUserDetailBoardBan(userId) {
  const button = $('btnUserDetailBoardBan');
  if (!button) return;
  button.classList.add('hidden');
  button.dataset.userId = '';
  if (!appState.adminEnabled || !userId) return;
  try {
    const state = await adminBoard.getBoardUserState(userId);
    if (!state) return;
    button.dataset.userId = userId;
    button.dataset.blocked = state.posting_blocked ? '1' : '0';
    button.textContent = state.posting_blocked ? '掲示板投稿停止を解除' : '掲示板投稿禁止';
    button.classList.toggle('is-blocked', Boolean(state.posting_blocked));
    button.classList.remove('hidden');
  } catch (error) {
    console.warn('board user state load failed:', error);
  }
}

async function toggleBoardUserBlocked(userId, knownBlocked = null) {
  if (!appState.adminEnabled || !userId) return;
  const state = knownBlocked == null ? await adminBoard.getBoardUserState(userId) : { posting_blocked: Boolean(knownBlocked) };
  const nextBlocked = !Boolean(state?.posting_blocked);
  let reason = '';
  if (nextBlocked) {
    reason = await showSitePrompt(
      '投稿禁止理由を入力してください（管理者用・空欄可）。',
      '掲示板投稿禁止',
      '投稿禁止にする',
      ''
    );
    if (reason === null) return;
    if (!await showSiteConfirm('このユーザーを掲示板の投稿禁止にしますか？', '掲示板投稿禁止', '投稿禁止にする')) return;
  } else if (!await showSiteConfirm('このユーザーの掲示板投稿禁止を解除しますか？', '投稿禁止解除', '解除する')) {
    return;
  }
  await adminBoard.setBoardUserBlocked(userId, nextBlocked, reason || '');
  if (adminTab === 'users' && $('adminModal').style.display !== 'none') {
    await loadAdminUsers({ preserveScroll: true, showLoading: false });
  }
  if (adminTab === 'board' && $('adminModal').style.display !== 'none') {
    await loadAdminBoard();
  }
  if (viewedUserId === userId) await refreshUserDetailBoardBan(userId);
}

function updateAdminBoardToolbar() {
  $('btnAdminBoardBlockedUsers')?.classList.toggle('active', adminBoardMode === 'blocked');
  $('btnAdminBoardReports')?.classList.toggle('active', adminBoardMode === 'reports');
}

function formatBoardStorageBytes(bytes) {
  const value = Math.max(0, Number(bytes) || 0);
  if (value >= 1024 ** 3) return `${(value / (1024 ** 3)).toFixed(2)}GB`;
  if (value >= 1024 ** 2) return `${(value / (1024 ** 2)).toFixed(1)}MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(1)}KB`;
  return `${value}B`;
}

export async function refreshAdminBoardStorageUsage() {
  const target = $('adminBoardStorageUsage');
  if (!target || !appState.adminEnabled) return;
  try {
    const usage = await adminBoard.getAdminBoardStorageUsage();
    const bytes = Number(usage?.used_bytes) || 0;
    const count = Number(usage?.image_count) || 0;
    const quota = 1024 ** 3;
    const percent = Math.min(999, (bytes / quota) * 100);
    target.textContent = `掲示板画像 ${formatBoardStorageBytes(bytes)} / 1GB目安 ・ ${count}枚`;
    target.classList.toggle('warning', percent >= 80 && percent < 95);
    target.classList.toggle('danger', percent >= 95);
  } catch (error) {
    target.textContent = '掲示板画像 使用量取得失敗';
    target.classList.remove('warning', 'danger');
  }
}

export async function loadAdminBoard() {
  $('adminBody').classList.remove('admin-body-table');
  updateAdminBoardToolbar();
  refreshAdminBoardStorageUsage();
  $('adminBody').innerHTML = '<div class="empty-state">読み込み中...</div>';
  try {
    if (adminBoardMode === 'reports') {
      const reports = await adminBoard.listAdminBoardReports();
      $('adminBody').innerHTML = adminBoard.renderAdminBoardReports(reports);
    } else {
      const users = await getAdminUsers('', activeVersionId);
      $('adminBody').innerHTML = adminBoard.renderAdminBoardBlockedUsers(users);
    }
  } catch (error) {
    $('adminBody').innerHTML = `<div class="empty-state">取得失敗: ${escapeHtml(error?.message || error)}</div>`;
  }
}

export function openAdminBoardReport(target) {
  adminBoardReportTarget = target;
  $('adminBoardReportReason').value = '荒らし';
  $('adminBoardReportDetails').value = '';
  $('adminBoardReportMask').style.display = 'flex';
}

function closeAdminBoardReport() {
  $('adminBoardReportMask').style.display = 'none';
  adminBoardReportTarget = null;
}

async function submitAdminBoardReport() {
  if (!adminBoardReportTarget) return;
  const button = $('btnAdminBoardReportSubmit');
  const original = button.textContent;
  button.disabled = true;
  button.textContent = '送信中...';
  try {
    await adminBoard.createAdminBoardReport({
      ...adminBoardReportTarget,
      reason: $('adminBoardReportReason').value,
      details: $('adminBoardReportDetails').value
    });
    closeAdminBoardReport();
    await showSiteDialog('通報を受け付けました。', '掲示板');
    if (adminBoardMode === 'reports') await loadAdminBoard();
  } catch (error) {
    await showSiteDialog('通報に失敗しました: ' + (error?.message || error), '掲示板');
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

export function bindBoardModerationEvents() {
  $('btnAdminBoardBlockedUsers')?.addEventListener('click', async () => {
    adminBoardMode = 'blocked';
    await loadAdminBoard();
  });
  $('btnAdminBoardReports')?.addEventListener('click', async () => {
    adminBoardMode = 'reports';
    await loadAdminBoard();
  });
  $('btnAdminBoardRefresh')?.addEventListener('click', loadAdminBoard);

  $('btnAdminBoardReportClose')?.addEventListener('click', closeAdminBoardReport);
  $('btnAdminBoardReportCancel')?.addEventListener('click', closeAdminBoardReport);
  $('btnAdminBoardReportSubmit')?.addEventListener('click', submitAdminBoardReport);

  $('adminBoardReportMask')?.addEventListener('click', event => {
    if (event.target === $('adminBoardReportMask')) closeAdminBoardReport();
  });

  $('btnUserDetailBoardBan')?.addEventListener('click', async () => {
    const userId = $('btnUserDetailBoardBan').dataset.userId;
    if (!userId) return;
    try {
      await toggleBoardUserBlocked(userId, $('btnUserDetailBoardBan').dataset.blocked === '1');
    } catch (error) {
      await showSiteDialog('投稿禁止設定の変更に失敗しました: ' + (error?.message || error), '掲示板');
    }
  });

  $('adminBody')?.addEventListener('click', async event => {
    const boardBlock = event.target.closest('[data-admin-board-block-user]');
    if (boardBlock) {
      event.preventDefault();
      const user = adminUsers.find(row => row.id === boardBlock.dataset.adminBoardBlockUser);
      if (!user) return;
      try {
        await toggleBoardUserBlocked(user.id, user.board_posting_blocked);
      } catch (error) {
        await showSiteDialog('投稿禁止設定の変更に失敗しました: ' + (error?.message || error), '掲示板');
      }
      return;
    }

    const unblockBoardUser = event.target.closest('[data-board-unblock-user]');
    if (unblockBoardUser) {
      event.preventDefault();
      event.stopPropagation();
      try {
        await toggleBoardUserBlocked(unblockBoardUser.dataset.boardUnblockUser, true);
      } catch (error) {
        await showSiteDialog('投稿禁止解除に失敗しました: ' + (error?.message || error), '掲示板');
      }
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
    if (openThread) {
      await openAdminBoardThread(openThread.dataset.boardOpenThread);
      return;
    }

    const reportCard = event.target.closest('[data-board-report-open]');
    if (reportCard && !event.target.closest('[data-board-resolve-report]') && !event.target.closest('[data-board-open-user]')) {
      const threadId = reportCard.dataset.boardReportThreadId;
      const postId = reportCard.dataset.boardReportPostId;
      if (threadId) {
        await openAdminBoardThread(threadId);
        if (postId) {
          const idx = (adminBoardCurrentData?.replies || []).findIndex(row => String(row.id) === String(postId));
          jumpToBoardPost(idx >= 0 ? idx + 2 : 1);
        } else {
          jumpToBoardPost(1);
        }
      }
      return;
    }
    const resolveReport = event.target.closest('[data-board-resolve-report]');
    if (resolveReport) {
      try {
        await adminBoard.resolveAdminBoardReport(resolveReport.dataset.boardResolveReport);
        await loadAdminBoard();
      } catch (error) {
        await showSiteDialog('通報の更新に失敗しました: ' + (error?.message || error), '掲示板');
      }
    }
  });
}
