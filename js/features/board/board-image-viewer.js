// 掲示板の画像の拡大表示。
import { $ } from '../../utils/dom.js';
import * as adminBoard from '../../admin-board.js';
import { adminBoardCurrentData } from './board-thread.js';

let adminBoardImageViewerItems = [];
let adminBoardImageViewerIndex = 0;
let adminBoardImageViewerTouchX = null;

function updateAdminBoardImageViewer() {
  const img = $('adminBoardImageViewerImage');
  const count = adminBoardImageViewerItems.length;
  if (!img || !count) return;
  adminBoardImageViewerIndex = (adminBoardImageViewerIndex + count) % count;
  const item = adminBoardImageViewerItems[adminBoardImageViewerIndex];
  img.src = item.url;
  $('adminBoardImageViewerCounter').textContent = `画像 ${adminBoardImageViewerIndex + 1} / ${count}`;
  $('btnAdminBoardImagePrev').classList.toggle('hidden', count <= 1);
  $('btnAdminBoardImageNext').classList.toggle('hidden', count <= 1);
  const jump = $('btnAdminBoardImageJump');
  if (jump) {
    jump.dataset.boardImageJumpPost = String(item.postNumber || 1);
    jump.textContent = `${item.postNumber || 1}.の投稿へ`;
  }
}

export function openAdminBoardImageViewerById(imageId) {
  adminBoardImageViewerItems = adminBoard.getThreadImageItems(adminBoardCurrentData);
  if (!adminBoardImageViewerItems.length) return;
  const found = adminBoardImageViewerItems.findIndex(item => String(item.id) === String(imageId));
  adminBoardImageViewerIndex = found >= 0 ? found : 0;
  updateAdminBoardImageViewer();
  $('adminBoardImageViewerMask').style.display = 'flex';
}

export function closeAdminBoardImageViewer() {
  if ($('adminBoardImageViewerMask')) $('adminBoardImageViewerMask').style.display = 'none';
  if ($('adminBoardImageViewerImage')) $('adminBoardImageViewerImage').removeAttribute('src');
  adminBoardImageViewerItems = [];
  adminBoardImageViewerIndex = 0;
  adminBoardImageViewerTouchX = null;
}

function stepAdminBoardImageViewer(delta) {
  if (adminBoardImageViewerItems.length <= 1) return;
  adminBoardImageViewerIndex += delta;
  updateAdminBoardImageViewer();
}

export function bindBoardImageViewerEvents() {
  $('btnAdminBoardImageViewerClose')?.addEventListener('click', closeAdminBoardImageViewer);
  $('btnAdminBoardImagePrev')?.addEventListener('click', () => stepAdminBoardImageViewer(-1));
  $('btnAdminBoardImageNext')?.addEventListener('click', () => stepAdminBoardImageViewer(1));

  $('adminBoardImageViewerMask')?.addEventListener('click', event => {
    if (event.target === $('adminBoardImageViewerMask')) closeAdminBoardImageViewer();
  });

  $('adminBoardImageViewerStage')?.addEventListener('touchstart', event => {
    adminBoardImageViewerTouchX = event.touches?.[0]?.clientX ?? null;
  }, { passive: true });
  $('adminBoardImageViewerStage')?.addEventListener('touchend', event => {
    if (adminBoardImageViewerTouchX == null) return;
    const endX = event.changedTouches?.[0]?.clientX;
    if (endX == null) return;
    const diff = endX - adminBoardImageViewerTouchX;
    adminBoardImageViewerTouchX = null;
    if (Math.abs(diff) < 40) return;
    stepAdminBoardImageViewer(diff > 0 ? -1 : 1);
  }, { passive: true });
}
