// 管理画面の開閉とタブ切り替え。
import { $ } from '../../utils/dom.js';
import { showSiteDialog } from '../../core/dialogs.js';
import { appState } from '../../core/state.js';
import { ensureAdminCsvTools } from './csv.js';
import { loadAdminFeedback } from './feedback.js';
import { loadAdminSettingUsage } from './setting-usage.js';
import { closeAdminMasterMobile } from './song-master-mobile.js';
import { loadAdminSongs } from './song-master.js';
import { loadAdminRequests } from './song-requests.js';
import { loadAdminUsers } from './users.js';
import { loadAdminVersionManager } from './versions.js';
import { loadAdminBoard } from '../board/board-moderation.js';

export let adminTab = 'songs';

async function openAdmin() {
  if (!appState.adminEnabled) return;
  // The shared admin-new-ui class is used by all signed-in users, so only
  // styles exclusively scoped to the admin dialog are deferred.
  try {
    const { ensureAdminDialogStyles } = await import('../../admin-style-loader.js');
    await ensureAdminDialogStyles();
    // Do not expose the admin screen until its admin-only CSV module is ready.
    await ensureAdminCsvTools();
  } catch (error) {
    console.error('管理者画面のCSS読み込みに失敗しました:', error);
    await showSiteDialog('管理者画面の読み込みに失敗しました。通信状態をご確認のうえ、再度お試しください。', 'エラー');
    return;
  }
  $('adminModal').style.display = 'flex';
  await switchAdminTab('songs');
}

export function closeAdmin() {
  $('adminModal').style.display = 'none';
  closeAdminMasterMobile();
  $('adminPasswordMask').style.display = 'none';
  $('adminCsvMask').style.display = 'none';
}

async function switchAdminTab(tab) {
  adminTab = tab;
  $('adminModal')?.setAttribute('data-admin-tab', tab);
  document.querySelectorAll('.admin-tab').forEach(
    b => b.classList.toggle('active', b.dataset.adminTab === tab)
  );
  $('adminSongToolbar').classList.toggle('hidden', tab !== 'songs');
  $('adminRequestToolbar').classList.toggle('hidden', tab !== 'requests');
  $('adminUserToolbar').classList.toggle('hidden', tab !== 'users');
  $('adminBoardToolbar')?.classList.toggle('hidden', tab !== 'board');

  if (tab === 'songs') await loadAdminSongs();
  else if (tab === 'requests') await loadAdminRequests();
  else if (tab === 'users') await loadAdminUsers();
  else if (tab === 'board') await loadAdminBoard();
  else if (tab === 'feedback') await loadAdminFeedback();
  else if (tab === 'settings') await loadAdminSettingUsage();
  else if (tab === 'versions') await loadAdminVersionManager();
}

export function bindAdminScreenEvents() {
  $('btnAdmin').addEventListener('click', openAdmin);

  $('btnCloseAdmin').addEventListener('click', closeAdmin);

  document.querySelectorAll('.admin-tab').forEach(btn => {
    btn.addEventListener('click', () => switchAdminTab(btn.dataset.adminTab));
  });
}
