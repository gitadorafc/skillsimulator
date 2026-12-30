// 掲示板のスレッド表示と返信。
import { $, escapeHtml } from '../../utils/dom.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { currentUserId } from '../../core/session.js';
import { appState } from '../../core/state.js';
import { activeTabName } from '../../core/tabs.js';
import * as adminBoard from '../../admin-board.js';
import { adminTab } from '../admin/admin-screen.js';
import { openAdminBoardEditor, renderSelectedBoardFiles } from './board-editor.js';
import { closeAdminBoardImageViewer, openAdminBoardImageViewerById } from './board-image-viewer.js';
import { invalidateMainBoardCache, loadMainBoard, openBoardAuthorUser } from './board-list.js';
import { loadAdminBoard, openAdminBoardReport, refreshAdminBoardStorageUsage } from './board-moderation.js';

export const boardThreadCache = new Map();
const BOARD_THREAD_CACHE_MS = 60 * 1000;
export let adminBoardCurrentThreadId = null;
export let adminBoardCurrentData = null;
let adminBoardReplyPage = 1;
let adminBoardReplyFiles = [];

async function hydrateAdminBoardThreadImages(data) {
  if (!data?.thread) return data;
  data.thread.images = await adminBoard.signedBoardImageUrls(data.thread.images || []);
  for (const reply of data.replies || []) {
    reply.images = await adminBoard.signedBoardImageUrls(reply.images || []);
  }
  return data;
}

function getSortedAdminBoardReplies() {
  const replies = (adminBoardCurrentData?.replies || []).map((reply, index) => ({ ...reply, post_number:index + 2 }));
  return replies;
}

function renderCurrentAdminBoardThread() {
  if (!adminBoardCurrentData?.thread) return;
  const replies = getSortedAdminBoardReplies();
  const totalPages = Math.max(1, Math.ceil(replies.length / adminBoard.BOARD_REPLY_PAGE_SIZE));
  adminBoardReplyPage = Math.min(Math.max(1, adminBoardReplyPage), totalPages);
  // Post 1 is pinned on every page. Replies are grouped into fixed
  // 100-post ranges (2–101, 102–201, ...), newest range on page 1.
  const start = (totalPages - adminBoardReplyPage) * adminBoard.BOARD_REPLY_PAGE_SIZE;
  const end = start + adminBoard.BOARD_REPLY_PAGE_SIZE;
  const renderData = { ...adminBoardCurrentData, replies };
  $('adminBoardThreadBody').innerHTML = adminBoard.renderAdminBoardThreadDetail(renderData, {
    replyPage: adminBoardReplyPage,
    replyTotalPages: totalPages,
    replyStart: start,
    replyEnd: end,
    viewerUserId: currentUserId,
    viewerIsAdmin: appState.adminEnabled
  });
  adminBoardReplyFiles = [];
}

export async function openAdminBoardThread(threadId, { preserveReplyPage = false, force = false } = {}) {
  adminBoardCurrentThreadId = threadId;
  if (!preserveReplyPage) adminBoardReplyPage = 1;
  $('adminBoardThreadBody').innerHTML = '<div class="empty-state">読み込み中...</div>';
  $('adminBoardThreadMask').style.display = 'flex';
  try {
    const key = String(threadId);
    const cached = boardThreadCache.get(key);
    if (!force && cached && (Date.now() - cached.loadedAt) < BOARD_THREAD_CACHE_MS) {
      adminBoardCurrentData = cached.data;
    } else {
      adminBoardCurrentData = await hydrateAdminBoardThreadImages(await adminBoard.getAdminBoardThread(threadId));
      boardThreadCache.set(key, { loadedAt: Date.now(), data: adminBoardCurrentData });
    }
    renderCurrentAdminBoardThread();
  } catch (error) {
    $('adminBoardThreadBody').innerHTML = `<div class="empty-state">取得失敗: ${escapeHtml(error?.message || error)}</div>`;
  }
}

function closeAdminBoardThread() {
  $('adminBoardThreadMask').style.display = 'none';
  adminBoardCurrentThreadId = null;
  adminBoardCurrentData = null;
  adminBoardReplyPage = 1;
  adminBoardReplyFiles = [];
  closeAdminBoardImageViewer();
}

async function submitAdminBoardReply() {
  if (!adminBoardCurrentThreadId) return;
  const button = $('btnAdminBoardReply');
  const body = $('adminBoardReplyBody')?.value || '';
  const files = [...adminBoardReplyFiles];
  if (files.length > adminBoard.BOARD_IMAGE_MAX_COUNT) {
    await showSiteDialog(`画像は1投稿につき${adminBoard.BOARD_IMAGE_MAX_COUNT}枚までです。`, '掲示板');
    return;
  }
  const original = button?.textContent || '投稿する';
  if (button) { button.disabled = true; button.textContent = '投稿中...'; }
  try {
    const postId = await adminBoard.createAdminBoardReply(adminBoardCurrentThreadId, body);
    if (files.length) await adminBoard.uploadBoardImages({ files, threadId: adminBoardCurrentThreadId, postId });
    adminBoardReplyFiles = [];
    invalidateMainBoardCache(adminBoardCurrentThreadId);
    await openAdminBoardThread(adminBoardCurrentThreadId, { preserveReplyPage: true, force:true });
    const newIndex = (adminBoardCurrentData?.replies || []).findIndex(row => String(row.id) === String(postId));
    if (newIndex >= 0) jumpToBoardPost(newIndex + 2);
    if (adminTab === 'board' && $('adminModal').style.display !== 'none') await loadAdminBoard();
    if (activeTabName === 'BOARD') await loadMainBoard({ showLoading:false, force:true });
    refreshAdminBoardStorageUsage();
  } catch (error) {
    await showSiteDialog('投稿に失敗しました: ' + (error?.message || error), '掲示板');
  } finally {
    if (button) { button.disabled = false; button.textContent = original; }
  }
}

async function deleteAdminBoardThread(threadId) {
  if (!await showSiteConfirm('このスレッドを削除しますか？', 'スレッド削除', '削除する')) return;
  const images = [
    ...(adminBoardCurrentData?.thread?.images || []),
    ...(adminBoardCurrentData?.replies || []).flatMap(reply => reply.images || [])
  ];
  try {
    if (images.length) await adminBoard.removeBoardImages(images);
    await adminBoard.softDeleteAdminBoardThread(threadId);
    invalidateMainBoardCache(threadId);
    closeAdminBoardThread();
    if (adminTab === 'board' && $('adminModal').style.display !== 'none') await loadAdminBoard();
    if (activeTabName === 'BOARD') await loadMainBoard({ showLoading:false, force:true });
    refreshAdminBoardStorageUsage();
  } catch (error) {
    await showSiteDialog('削除に失敗しました: ' + (error?.message || error), '掲示板');
  }
}

async function deleteAdminBoardReply(postId) {
  const reply = (adminBoardCurrentData?.replies || []).find(row => row.id === postId);
  if (!reply) return;
  if (!await showSiteConfirm('この投稿を削除しますか？', '投稿削除', '削除する')) return;
  try {
    if (reply.images?.length) await adminBoard.removeBoardImages(reply.images);
    await adminBoard.softDeleteAdminBoardReply(postId);
    invalidateMainBoardCache(adminBoardCurrentThreadId);
    await openAdminBoardThread(adminBoardCurrentThreadId, { preserveReplyPage: true, force:true });
    if (adminTab === 'board' && $('adminModal').style.display !== 'none') await loadAdminBoard();
    if (activeTabName === 'BOARD') await loadMainBoard({ showLoading:false, force:true });
    refreshAdminBoardStorageUsage();
  } catch (error) {
    await showSiteDialog('削除に失敗しました: ' + (error?.message || error), '掲示板');
  }
}

function prepareBoardReplyTo(postNumber) {
  const textarea = $('adminBoardReplyBody');
  if (!textarea) return;
  const prefix = `>${postNumber}`;
  const existing = textarea.value.trim();
  textarea.value = existing ? `${prefix}
${existing}` : `${prefix}
`;
  textarea.focus();
  textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  textarea.scrollIntoView({ behavior:'smooth', block:'center' });
}

export function jumpToBoardPost(postNumber) {
  const number = Math.max(1, Number(postNumber) || 1);
  if (!adminBoardCurrentData?.thread) return;
  if (number === 1) {
    adminBoardReplyPage = 1;
  } else {
    const sorted = getSortedAdminBoardReplies();
    const replyIndex = sorted.findIndex(reply => Number(reply.post_number) === number);
    if (replyIndex < 0) return;
    const totalPages = Math.max(1, Math.ceil(sorted.length / adminBoard.BOARD_REPLY_PAGE_SIZE));
    adminBoardReplyPage = totalPages - Math.floor(replyIndex / adminBoard.BOARD_REPLY_PAGE_SIZE);
  }
  renderCurrentAdminBoardThread();
  requestAnimationFrame(() => {
    const target = $('adminBoardThreadBody')?.querySelector(`[data-board-post-number="${number}"]`);
    if (!target) return;
    target.scrollIntoView({ behavior:'smooth', block:'center' });
    target.classList.add('admin-board-post-highlight');
    setTimeout(() => target.classList.remove('admin-board-post-highlight'), 1400);
  });
}

export function bindBoardThreadEvents() {
  $('btnAdminBoardThreadBottom')?.addEventListener('click', () => {
    const body = $('adminBoardThreadBody');
    const form = body?.querySelector('.admin-board-reply-form');
    if (body && form) body.scrollTo({ top: Math.max(0, form.offsetTop - 8), behavior: 'smooth' });
  });
  $('btnAdminBoardThreadClose')?.addEventListener('click', closeAdminBoardThread);

  $('btnAdminBoardImageJump')?.addEventListener('click', () => {
    const postNumber = Number($('btnAdminBoardImageJump')?.dataset.boardImageJumpPost) || 1;
    closeAdminBoardImageViewer();
    jumpToBoardPost(postNumber);
  });

  $('adminBoardThreadMask')?.addEventListener('click', event => {
    if (event.target === $('adminBoardThreadMask')) closeAdminBoardThread();
  });

  $('adminBoardThreadBody')?.addEventListener('click', async event => {
    const imageButton = event.target.closest('[data-board-image-id]');
    if (imageButton) {
      openAdminBoardImageViewerById(imageButton.dataset.boardImageId);
      return;
    }
    const jumpPost = event.target.closest('[data-board-jump-post]');
    if (jumpPost) {
      jumpToBoardPost(jumpPost.dataset.boardJumpPost);
      return;
    }
    const replyTo = event.target.closest('[data-board-reply-to]');
    if (replyTo) {
      prepareBoardReplyTo(replyTo.dataset.boardReplyTo);
      return;
    }
    const replyPrev = event.target.closest('[data-board-page-prev="replies"]');
    const replyNext = event.target.closest('[data-board-page-next="replies"]');
    if (replyPrev || replyNext) {
      adminBoardReplyPage += replyNext ? 1 : -1;
      renderCurrentAdminBoardThread();
      $('adminBoardThreadBody').scrollTop = 0;
      return;
    }
    const reportThread = event.target.closest('[data-board-report-thread]');
    if (reportThread) {
      openAdminBoardReport({ threadId: reportThread.dataset.boardReportThread, postId: null });
      return;
    }
    const reportPost = event.target.closest('[data-board-report-post]');
    if (reportPost) {
      openAdminBoardReport({ threadId: null, postId: reportPost.dataset.boardReportPost });
      return;
    }
    const author = event.target.closest('[data-board-open-user]');
    if (author) {
      await openBoardAuthorUser(author.dataset.boardOpenUser, author.dataset.boardOpenUserName || '');
      return;
    }
    const editThread = event.target.closest('[data-board-edit-thread]');
    if (editThread && adminBoardCurrentData?.thread) {
      openAdminBoardEditor({ type:'thread', item:adminBoardCurrentData.thread });
      return;
    }
    const deleteThread = event.target.closest('[data-board-delete-thread]');
    if (deleteThread) {
      await deleteAdminBoardThread(deleteThread.dataset.boardDeleteThread);
      return;
    }
    const editReply = event.target.closest('[data-board-edit-reply]');
    if (editReply) {
      const reply = (adminBoardCurrentData?.replies || []).find(row => row.id === editReply.dataset.boardEditReply);
      if (reply) openAdminBoardEditor({ type:'reply', item:reply });
      return;
    }
    const deleteReply = event.target.closest('[data-board-delete-reply]');
    if (deleteReply) {
      await deleteAdminBoardReply(deleteReply.dataset.boardDeleteReply);
      return;
    }
    if (event.target.closest('#btnAdminBoardReply')) {
      await submitAdminBoardReply();
    }
  });

  $('adminBoardThreadBody')?.addEventListener('change', event => {
    if (event.target?.id !== 'adminBoardReplyImages') return;
    adminBoardReplyFiles = Array.from(event.target.files || []).slice(0, adminBoard.BOARD_IMAGE_MAX_COUNT);
    renderSelectedBoardFiles('adminBoardReplySelectedImages', adminBoardReplyFiles);
  });
}
