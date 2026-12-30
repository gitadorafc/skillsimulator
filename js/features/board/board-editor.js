// 掲示板の新規スレッド・編集画面。
import { $, escapeHtml } from '../../utils/dom.js';
import { activeTabName } from '../../core/tabs.js';
import * as adminBoard from '../../admin-board.js';
import { adminTab } from '../admin/admin-screen.js';
import { invalidateMainBoardCache, loadMainBoard } from './board-list.js';
import { loadAdminBoard } from './board-moderation.js';
import { adminBoardCurrentThreadId, openAdminBoardThread } from './board-thread.js';

let adminBoardEditorState = null;
let adminBoardEditorFiles = [];
let adminBoardPreviewUrls = [];

function renderBoardExistingImages(images) {
  const container = $('adminBoardExistingImages');
  if (!container) return;
  if (!images?.length) {
    container.innerHTML = '';
    return;
  }
  container.innerHTML = `<div class="admin-board-existing-title">現在の画像</div><div class="admin-board-existing-grid">${images.map(image => `
    <label class="admin-board-existing-item">
      <img src="${escapeHtml(image.signed_url || '')}" alt="現在の投稿画像">
      <span><input type="checkbox" data-board-remove-image="${image.id}"> 削除</span>
    </label>`).join('')}</div>`;
}

function clearAdminBoardPreviewUrls() {
  adminBoardPreviewUrls.forEach(url => URL.revokeObjectURL(url));
  adminBoardPreviewUrls = [];
}

export function renderSelectedBoardFiles(containerId, files) {
  const container = $(containerId);
  if (!container) return;
  clearAdminBoardPreviewUrls();
  container.innerHTML = adminBoard.renderSelectedFilePreview(files);
  Array.from(files || []).forEach((file, index) => {
    const img = container.querySelector(`[data-board-local-preview="${index}"]`);
    if (!img) return;
    const url = URL.createObjectURL(file);
    adminBoardPreviewUrls.push(url);
    img.src = url;
  });
}

export function openAdminBoardEditor({ type = 'thread', item = null } = {}) {
  adminBoardEditorState = { type, item };
  adminBoardEditorFiles = [];
  const isThread = type === 'thread';
  const editing = Boolean(item?.id);
  $('adminBoardEditorTitle').textContent = isThread
    ? (editing ? 'スレッド編集' : '新規スレッド')
    : '投稿編集';
  document.querySelector('label[for="adminBoardTitle"]')?.classList.toggle('hidden', !isThread);
  $('adminBoardTitle').classList.toggle('hidden', !isThread);
  $('adminBoardTitle').value = isThread ? (item?.title || '') : '';
  $('adminBoardBody').value = item?.body || '';
  $('adminBoardImages').value = '';
  $('adminBoardEditorStatus').textContent = '';
  $('btnAdminBoardSave').textContent = isThread && !editing ? '投稿する' : '保存する';
  renderBoardExistingImages(item?.images || []);
  renderSelectedBoardFiles('adminBoardSelectedImages', adminBoardEditorFiles);
  $('adminBoardEditorMask').style.display = 'flex';
}

function closeAdminBoardEditor() {
  $('adminBoardEditorMask').style.display = 'none';
  adminBoardEditorState = null;
  adminBoardEditorFiles = [];
  clearAdminBoardPreviewUrls();
}

function collectBoardEditorFiles() {
  return [...adminBoardEditorFiles];
}

function selectedBoardImageRemovals() {
  const ids = new Set(Array.from(document.querySelectorAll('[data-board-remove-image]:checked')).map(input => input.dataset.boardRemoveImage));
  return (adminBoardEditorState?.item?.images || []).filter(image => ids.has(image.id));
}

async function saveAdminBoardEditor() {
  const state = adminBoardEditorState;
  if (!state) return;
  const button = $('btnAdminBoardSave');
  const original = button.textContent;
  button.disabled = true;
  const isNewThread = state.type === 'thread' && !state.item?.id;
  button.textContent = isNewThread ? '投稿中...' : '保存中...';
  $('adminBoardEditorStatus').textContent = '';
  try {
    const body = $('adminBoardBody').value;
    const title = $('adminBoardTitle').value;
    const removeImages = selectedBoardImageRemovals();
    const remainingCount = (state.item?.images?.length || 0) - removeImages.length;
    const files = collectBoardEditorFiles();
    if (files.length && remainingCount + files.length > adminBoard.BOARD_IMAGE_MAX_COUNT) {
      throw new Error(`画像は1投稿につき${adminBoard.BOARD_IMAGE_MAX_COUNT}枚までです。`);
    }

    if (state.type === 'thread') {
      let threadId = state.item?.id;
      if (threadId) await adminBoard.updateAdminBoardThread(threadId, title, body);
      else threadId = await adminBoard.createAdminBoardThread(title, body);
      if (removeImages.length) await adminBoard.removeBoardImages(removeImages);
      if (files.length) await adminBoard.uploadBoardImages({ files, threadId, existingCount: remainingCount });
      closeAdminBoardEditor();
      if (adminTab === 'board' && $('adminModal').style.display !== 'none') await loadAdminBoard();
      invalidateMainBoardCache(threadId);
      if (activeTabName === 'BOARD') await loadMainBoard({ showLoading:false, force:true });
      await openAdminBoardThread(threadId, { force:true });
    } else {
      const postId = state.item?.id;
      await adminBoard.updateAdminBoardReply(postId, body);
      if (removeImages.length) await adminBoard.removeBoardImages(removeImages);
      if (files.length) await adminBoard.uploadBoardImages({ files, threadId: adminBoardCurrentThreadId, postId, existingCount: remainingCount });
      closeAdminBoardEditor();
      invalidateMainBoardCache(adminBoardCurrentThreadId);
      await openAdminBoardThread(adminBoardCurrentThreadId, { force:true });
      if (activeTabName === 'BOARD') await loadMainBoard({ showLoading:false, force:true });
      if (adminTab === 'board' && $('adminModal').style.display !== 'none') await loadAdminBoard();
    }
  } catch (error) {
    $('adminBoardEditorStatus').textContent = error?.message || String(error);
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

export function bindBoardEditorEvents() {
  $('btnBoardNewThread')?.addEventListener('click', () => openAdminBoardEditor({ type:'thread' }));

  $('btnAdminBoardEditorCancel')?.addEventListener('click', closeAdminBoardEditor);
  $('btnAdminBoardSave')?.addEventListener('click', saveAdminBoardEditor);
  $('btnAdminBoardEditorClose')?.addEventListener('click', closeAdminBoardEditor);
  $('adminBoardImages')?.addEventListener('change', event => {
    adminBoardEditorFiles = Array.from(event.target.files || []).slice(0, adminBoard.BOARD_IMAGE_MAX_COUNT);
    renderSelectedBoardFiles('adminBoardSelectedImages', adminBoardEditorFiles);
  });

  $('adminBoardEditorMask')?.addEventListener('click', event => {
    if (event.target === $('adminBoardEditorMask')) closeAdminBoardEditor();
  });
}
