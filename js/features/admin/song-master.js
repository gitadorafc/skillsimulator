// 管理画面の曲マスター一覧と保存。
import { $, escapeHtml } from '../../utils/dom.js';
import { INITIAL_GROUPS, MASTER_PARTS } from '../../utils/song-constants.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { appState } from '../../core/state.js';
import { activeVersionId } from '../../core/version-and-instrument.js';
import { renderAdminMasterTable } from '../../admin-renderer.js';
import { deleteMasterSongTitle, getAdminSongMasterPage, saveMasterSongRows } from '../../admin.js';
import { formatLevel } from '../../scores.js';
import { openAdminJacket } from './jackets.js';
import { isMobileAdminMaster, openAdminMasterMobile } from './song-master-mobile.js';
import { renderAdminSongPickerCandidates } from './song-picker.js';

export const saveMasterSongRow = row => saveMasterSongRows([row], activeVersionId);
const ADMIN_SONG_PAGE_SIZE = 100;
let adminNewSongRowVisible = false;
export let adminMasterRows = [];
let adminSongSearchTimer = null;
const adminMasterInitialFilter = $('adminMasterInitialFilter');

function collectMasterSongRow(tr) {
  const levels = {};
  MASTER_PARTS.forEach(part => {
    levels[part] = tr.querySelector(`[data-master-level="${part}"]`)?.value ?? '';
  });

  const initialGroup = tr.querySelector('[data-master-initial]')?.value || '';
  const orderRaw = tr.querySelector('[data-master-order]')?.value ?? '';
  const officialOrder = String(orderRaw).trim() === ''
    ? null
    : Number(String(orderRaw).replace(/,/g, ''));
  if (officialOrder != null && (!Number.isFinite(officialOrder) || officialOrder < 0)) {
    throw new Error('並び順は0以上の数値で入力してください。');
  }
  if (!initialGroup) throw new Error('頭文字を選択してください。');
  if (officialOrder == null) throw new Error('並び順を入力してください。');

  return {
    originalTitle: tr.dataset.originalTitle || '',
    title: tr.querySelector('[data-master-title]')?.value || '',
    initialGroup,
    officialOrder,
    isHot: Boolean(tr.querySelector('[data-master-hot]')?.checked),
    levels
  };
}

async function saveVisibleMasterSongs() {
  const rows = Array.from(
    $('adminBody').querySelectorAll('tr[data-master-row]')
  ).map(collectMasterSongRow);

  if (!rows.length) throw new Error('保存対象の曲がありません。');

  const savedCount = await saveMasterSongRows(rows, activeVersionId);
  appState.adminSongPickerKey = '';
  appState.adminSongPickerChoices = [];
  await loadAdminSongs();
  return savedCount;
}

export async function loadAdminSongs() {
  $('adminBody').classList.add('admin-body-table');
  $('adminBody').innerHTML = '<div class="empty-state">読み込み中...</div>';

  try {
    const keyword = $('adminSongSearch').value;
    const result = await getAdminSongMasterPage(
      keyword,
      appState.adminSongPage,
      ADMIN_SONG_PAGE_SIZE,
      activeVersionId,
      $('adminSongTypeFilter')?.value || '',
      $('adminSongImageFilter')?.value || '',
      $('adminMasterInitialFilter')?.value || ''
    );

    const rows = result.rows;
    adminMasterRows = rows;
    const totalPages = Math.max(1, Math.ceil(result.total / result.pageSize));

    // 検索結果が減って現在ページが範囲外になった場合は先頭へ戻す
    if (appState.adminSongPage >= totalPages && appState.adminSongPage > 0) {
      appState.adminSongPage = 0;
      return loadAdminSongs();
    }

    $('adminBody').innerHTML = renderAdminMasterTable({
      rows,
      totalCount: result.total,
      totalPages,
      currentPage: appState.adminSongPage,
      parts: MASTER_PARTS,
      newSongRowVisible: adminNewSongRowVisible,
      formatLevel
    });

    if (!rows.length && !adminNewSongRowVisible) {
      $('adminBody').innerHTML = '<div class="empty-state">該当する曲がありません</div>';
      return;
    }

    const pager = $('adminBody').querySelector('.admin-master-pager');
    pager?.addEventListener('click', async event => {
      const navButton = event.target.closest('[data-admin-master-page]');
      if (!navButton || navButton.disabled) return;
      const nextPage = navButton.dataset.adminMasterPage === 'prev'
        ? appState.adminSongPage - 1
        : appState.adminSongPage + 1;

      if (!Number.isInteger(nextPage) || nextPage < 0 || nextPage >= totalPages) return;
      appState.adminSongPage = nextPage;
      await loadAdminSongs();
      $('adminBody').scrollTo({ top:0, left:0, behavior:'auto' });
    });

    pager?.addEventListener('change', async event => {
      const select = event.target.closest('[data-admin-master-page-select]');
      if (!select) return;
      const nextPage = Number(select.value);
      if (!Number.isInteger(nextPage) || nextPage < 0 || nextPage >= totalPages) return;
      appState.adminSongPage = nextPage;
      await loadAdminSongs();
      $('adminBody').scrollTo({ top:0, left:0, behavior:'auto' });
    });
  } catch (e) {
    $('adminBody').innerHTML = `<div class="empty-state">取得失敗: ${escapeHtml(e.message)}</div>`;
  }
}

// 曲マスター表の各行のボタン。
async function handleMasterTableClick(e) {
  const adminJacketOpen = e.target.closest('[data-admin-jacket-open]');
  const adminMasterMobileOpen = e.target.closest('[data-admin-master-mobile-open]');
  const adminRegisterMasterRow = e.target.closest('[data-admin-register-master-row]');
  const adminCancelMasterRow = e.target.closest('[data-admin-cancel-master-row]');
  const adminSaveMasterRow = e.target.closest('[data-admin-save-master-row]');
  const adminDeleteMasterRow = e.target.closest('[data-admin-delete-master-row]');

  if (adminJacketOpen) { openAdminJacket(adminMasterRows[Number(adminJacketOpen.dataset.adminJacketOpen)]); return; }

  if (adminMasterMobileOpen) {
    const index = Number(adminMasterMobileOpen.dataset.adminMasterMobileOpen);
    const row = adminMasterRows[index];
    if (row) openAdminMasterMobile(row, index);
    return;
  }

  if (adminRegisterMasterRow) {
    const tr = adminRegisterMasterRow.closest('tr[data-master-new-row]');
    if (!tr) return;

    try {
      adminRegisterMasterRow.disabled = true;
      await saveMasterSongRow(collectMasterSongRow(tr));
      appState.adminSongPickerKey = '';
      appState.adminSongPickerChoices = [];
      adminNewSongRowVisible = false;
      await loadAdminSongs();
      await showSiteDialog('新規曲を登録しました。', '登録完了');
    } catch (e) {
      await showSiteDialog('新規曲の登録に失敗しました: ' + e.message, 'エラー');
    } finally {
      if (adminRegisterMasterRow.isConnected) {
        adminRegisterMasterRow.disabled = false;
      }
    }
    return;
  }

  if (adminCancelMasterRow) {
    adminNewSongRowVisible = false;
    await loadAdminSongs();
    return;
  }

  if (adminSaveMasterRow) {
    const tr = adminSaveMasterRow.closest('tr[data-master-row]');
    if (!tr) return;

    try {
      adminSaveMasterRow.disabled = true;
      await saveMasterSongRow(collectMasterSongRow(tr));
      appState.adminSongPickerKey = '';
      appState.adminSongPickerChoices = [];
      await loadAdminSongs();
    } catch (e) {
      await showSiteDialog('曲マスター保存に失敗しました: ' + e.message, 'エラー');
    } finally {
      adminSaveMasterRow.disabled = false;
    }
  }

  if (adminDeleteMasterRow) {
    const tr = adminDeleteMasterRow.closest('tr[data-master-row]');
    if (!tr) return;
    const title = tr.dataset.originalTitle;
    if (!await showSiteConfirm(
      `「${title}」の全パートを曲マスターから削除しますか？\n登録済みユーザー記録も影響を受けるため注意してください。`,
      '曲マスター削除',
      '削除する'
    )) return;

    try {
      await deleteMasterSongTitle(title, activeVersionId);
      await loadAdminSongs();
    } catch (e) {
      await showSiteDialog('曲マスター削除に失敗しました: ' + e.message, 'エラー');
    }
  }
}

export function bindAdminSongMasterEvents() {
  $('adminSongSearch').addEventListener('input', () => {
    clearTimeout(adminSongSearchTimer);
    appState.adminSongPage = 0;
    adminSongSearchTimer = setTimeout(loadAdminSongs,250);
  });

  if (adminMasterInitialFilter) {
    for (const group of INITIAL_GROUPS) {
      adminMasterInitialFilter.add(new Option(group, group));
    }
    adminMasterInitialFilter.addEventListener('change', () => {
      appState.adminSongPage = 0;
      loadAdminSongs();
    });
  }
  $('adminSongImageFilter')?.addEventListener('change', () => { appState.adminSongPage = 0; loadAdminSongs(); });
  $('adminSongTypeFilter')?.addEventListener('change', () => {
    appState.adminSongPage = 0;
    loadAdminSongs();
  });

  $('btnAdminAddSong').addEventListener('click', async () => {
    if (isMobileAdminMaster()) {
      openAdminMasterMobile();
      return;
    }
    adminNewSongRowVisible = true;
    appState.adminSongPage = 0;
    $('adminSongSearch').value = '';
    await loadAdminSongs();
    const titleInput = $('adminBody').querySelector('[data-master-new-row] [data-master-title]');
    titleInput?.focus();
  });

  $('btnAdminSaveAllSongs')?.addEventListener('click', async () => {
    const button = $('btnAdminSaveAllSongs');
    const originalText = button.textContent;
    try {
      button.disabled = true;
      button.textContent = '保存中...';
      const savedCount = await saveVisibleMasterSongs();
      await showSiteDialog(
        `表示中の${savedCount}曲をまとめて保存しました。`,
        '保存完了'
      );
    } catch (error) {
      await showSiteDialog(
        '曲マスターの一括保存に失敗しました: ' + error.message,
        'エラー'
      );
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  });
  $('adminSongInitialFilter')?.addEventListener('change', () => {
    renderAdminSongPickerCandidates();
  });

  document.addEventListener('click', handleMasterTableClick);
}
