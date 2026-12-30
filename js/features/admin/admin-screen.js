// 管理画面の開閉とタブ切り替え。
import { $ } from '../../utils/dom.js';
import { showSiteDialog } from '../../core/dialogs.js';
import { appState } from '../../core/state.js';
import { supabase } from '../../supabase.js';
import { getPendingSongRequests } from '../../admin.js';
import { listAdminBoardReports } from '../../admin-board.js';
import { setAdminTabCount } from './admin-body.js';
import { ensureAdminCsvTools } from './csv.js';
import { loadAdminFeedback } from './feedback.js';
import { loadAdminSettingUsage } from './setting-usage.js';
import { closeAdminSongForm } from './song-form.js';
import { confirmDiscardMasterEdits, loadAdminSongs } from './song-master.js';
import { hideMoveToast } from './song-move.js';
import { closeSongPosition } from './song-position.js';
import { loadAdminRequests } from './song-requests.js';
import { loadAdminUsers } from './users.js';
import { loadAdminVersionManager } from './versions.js';
import { loadAdminBoard } from '../board/board-moderation.js';
import { primaryAdminEnabled } from './admin-access.js';

export let adminTab = 'songs';

const TAB_LOADERS = {
  songs: () => loadAdminSongs(),
  requests: () => loadAdminRequests(),
  users: options => loadAdminUsers(options),
  board: () => loadAdminBoard(),
  feedback: () => loadAdminFeedback(),
  settings: () => loadAdminSettingUsage(),
  versions: () => loadAdminVersionManager()
};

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
  void refreshTabCounts();
  await switchAdminTab('songs');
}

export function closeAdmin() {
  $('adminModal').style.display = 'none';
  $('adminBody').innerHTML = '';
  closeSongPosition();
  hideMoveToast();
  closeAdminSongForm();
  $('adminPasswordMask').style.display = 'none';
  $('adminCsvMask').style.display = 'none';
}

// 対応が必要な件数を、タブと「管理」ボタンに出す。
export async function refreshTabCounts() {
  const countRows = async query => {
    const { data, error } = await query;
    if (error) throw error;
    return data?.length || 0;
  };
  const counts = {
    requests: async () => (await getPendingSongRequests()).length,
    feedback: () => countRows(supabase.from('user_feedback').select('id').neq('status', 'resolved')),
    board: async () => (await listAdminBoardReports()).length
  };
  await Promise.all(Object.entries(counts).map(async ([tab, count]) => {
    try {
      setAdminTabCount(tab, await count());
    } catch (error) {
      console.warn(`[admin] ${tab} の件数を取得できませんでした:`, error);
    }
  }));
}

async function switchAdminTab(tab) {
  adminTab = tab;
  hideMoveToast();
  document.querySelectorAll('.admin-tab').forEach(
    b => b.classList.toggle('active', b.dataset.adminTab === tab)
  );
  document.querySelectorAll('[data-admin-toolbar]').forEach(
    toolbar => toolbar.classList.toggle('hidden', toolbar.dataset.adminToolbar !== tab)
  );
  $('adminBulkDeleteArea').classList.toggle('hidden', tab !== 'versions' || !primaryAdminEnabled);
  await TAB_LOADERS[tab]();
}

export function bindAdminScreenEvents() {
  $('btnAdmin').addEventListener('click', openAdmin);

  $('btnCloseAdmin').addEventListener('click', async () => {
    if (await confirmDiscardMasterEdits()) closeAdmin();
  });

  $('btnAdminReload').addEventListener('click', () => {
    void refreshTabCounts();
    TAB_LOADERS[adminTab]({ refresh: true });
  });

  document.querySelectorAll('.admin-tab').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (await confirmDiscardMasterEdits()) await switchAdminTab(btn.dataset.adminTab);
    });
  });
}
