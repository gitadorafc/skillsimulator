// 管理画面の曲マスター一覧と保存。
import { $ } from '../../utils/dom.js';
import { INITIAL_GROUPS, MASTER_PARTS } from '../../utils/song-constants.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { appState } from '../../core/state.js';
import { activeVersionId } from '../../core/version-and-instrument.js';
import { renderAdminMasterTable } from '../../admin-renderer.js';
import { deleteMasterSongTitle, getAdminSongMasterPage, saveMasterSongRows } from '../../admin.js';
import { formatLevel } from '../../scores.js';
import { loadAdminBody } from './admin-body.js';
import { openAdminJacket } from './jackets.js';
import { isMobileAdminMaster, openAdminMasterMobile } from './song-master-mobile.js';
import { renderAdminSongPickerCandidates } from './song-picker.js';

export const saveMasterSongRow = row => saveMasterSongRows([row], activeVersionId);
const ADMIN_SONG_PAGE_SIZE = 100;
let adminNewSongRowVisible = false;
export let adminMasterRows = [];
let adminSongSearchTimer = null;
const FILTER_IDS = ['adminSongSearch', 'adminMasterInitialFilter', 'adminSongTypeFilter', 'adminSongImageFilter'];
let appliedFilters = ['', '', '', ''];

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
  const title = tr.querySelector('[data-master-title]')?.value || '';
  const label = title ? `「${title}」の` : '';
  if (officialOrder != null && (!Number.isFinite(officialOrder) || officialOrder < 0)) {
    throw new Error(`${label}並び順は0以上の数値で入力してください。`);
  }
  if (!initialGroup) throw new Error(`${label}頭文字を選択してください。`);
  if (officialOrder == null) throw new Error(`${label}並び順を入力してください。`);

  return {
    originalTitle: tr.dataset.originalTitle || '',
    title,
    initialGroup,
    officialOrder,
    isHot: Boolean(tr.querySelector('[data-master-hot]')?.checked),
    levels
  };
}

// 表の入力欄は、描画したときの値（defaultValue など）と比べて変更の有無を調べる。
const rowControls = tr => [...tr.querySelectorAll('input, select')];
const isEdited = control => control.type === 'checkbox'
  ? control.checked !== control.defaultChecked
  : control.tagName === 'SELECT'
    ? !control.selectedOptions[0]?.defaultSelected && Boolean(control.value || control.querySelector('[selected]'))
    : control.value !== control.defaultValue;
const editedRows = () => [...$('adminBody').querySelectorAll('tr[data-master-row], tr[data-master-new-row]')]
  .filter(tr => rowControls(tr).some(isEdited));

function updateMasterEditState() {
  const edited = new Set(editedRows());
  for (const tr of $('adminBody').querySelectorAll('tr[data-master-row]')) {
    tr.classList.toggle('is-edited', edited.has(tr));
    tr.querySelector('[data-admin-save-master-row]').disabled = !edited.has(tr);
  }
  const count = [...edited].filter(tr => tr.matches('[data-master-row]')).length;
  const button = $('btnAdminSaveAllSongs');
  button.disabled = !count;
  button.textContent = count ? `変更を保存（${count}曲）` : '変更を保存';
}

// ページ移動・絞り込み・タブ切り替えの前に、表の未保存の変更を捨ててよいか確認する。
export async function confirmDiscardMasterEdits() {
  const count = editedRows().length;
  return !count || await showSiteConfirm(
    `${count}曲の変更がまだ保存されていません。保存せずに移動しますか？`,
    '保存していない変更',
    '保存せずに移動'
  );
}

function collectMasterEdits() {
  return new Map(editedRows().map(tr => [
    tr.dataset.originalTitle ?? null,
    rowControls(tr).map(control => control.type === 'checkbox' ? control.checked : control.value)
  ]));
}

function restoreMasterEdits(edits) {
  for (const tr of $('adminBody').querySelectorAll('tr[data-master-row], tr[data-master-new-row]')) {
    const values = edits.get(tr.dataset.originalTitle ?? null);
    if (!values) continue;
    rowControls(tr).forEach((control, index) => {
      if (control.type === 'checkbox') control.checked = values[index];
      else control.value = values[index];
    });
  }
}

async function saveEditedMasterSongs() {
  const targets = editedRows().filter(tr => tr.matches('[data-master-row]'));
  const rows = targets.map(collectMasterSongRow);
  if (!rows.length) throw new Error('変更した曲がありません。');

  const savedCount = await saveMasterSongRows(rows, activeVersionId);
  await reloadAfterSave(targets);
  return savedCount;
}

// 保存・削除した行だけ入力内容を捨てて読み直す。ほかの行の未保存の変更は残す。
async function reloadAfterSave(rows) {
  appState.adminSongPickerKey = '';
  appState.adminSongPickerChoices = [];
  for (const tr of rows) tr.remove();
  await loadAdminSongs({ quiet: true });
}

export async function loadAdminSongs({ quiet = false, discardEdits = false } = {}) {
  const edits = discardEdits ? new Map() : collectMasterEdits();
  appliedFilters = FILTER_IDS.map(id => $(id).value);
  let isPageOutOfRange = false;

  const shown = await loadAdminBody(async () => {
    const [keyword, initial, type, image] = appliedFilters;
    const result = await getAdminSongMasterPage(
      keyword, appState.adminSongPage, ADMIN_SONG_PAGE_SIZE, activeVersionId, type, image, initial
    );
    // 該当曲が減って現在のページがなくなると0件が返るので、先頭のページを読み直す。
    if (!result.rows.length && appState.adminSongPage > 0) {
      isPageOutOfRange = true;
      return '';
    }
    adminMasterRows = result.rows;
    if (!result.rows.length && !adminNewSongRowVisible) {
      return '<div class="empty-state">該当する曲がありません</div>';
    }
    return renderAdminMasterTable({
      rows: result.rows,
      totalCount: result.total,
      totalPages: Math.max(1, Math.ceil(result.total / result.pageSize)),
      currentPage: appState.adminSongPage,
      parts: MASTER_PARTS,
      newSongRowVisible: adminNewSongRowVisible,
      formatLevel
    });
  }, { table: true, quiet });

  if (shown && isPageOutOfRange) {
    appState.adminSongPage = 0;
    return loadAdminSongs({ quiet, discardEdits });
  }
  if (shown) restoreMasterEdits(edits);
  updateMasterEditState();
}

// 検索・絞り込み・ページ移動。未保存の変更を残す場合は、検索欄を元の条件へ戻す。
async function moveMasterPage(page) {
  if (!await confirmDiscardMasterEdits()) {
    FILTER_IDS.forEach((id, index) => { $(id).value = appliedFilters[index]; });
    const select = $('adminBody').querySelector('[data-admin-master-page-select]');
    if (select) select.value = String(appState.adminSongPage);
    return;
  }
  adminNewSongRowVisible = false;
  appState.adminSongPage = page;
  await loadAdminSongs({ discardEdits: true });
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
      adminNewSongRowVisible = false;
      await reloadAfterSave([tr]);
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
    adminCancelMasterRow.closest('tr').remove();
    updateMasterEditState();
    return;
  }

  if (adminSaveMasterRow) {
    const tr = adminSaveMasterRow.closest('tr[data-master-row]');
    if (!tr) return;

    try {
      adminSaveMasterRow.disabled = true;
      await saveMasterSongRow(collectMasterSongRow(tr));
      await reloadAfterSave([tr]);
    } catch (e) {
      adminSaveMasterRow.disabled = false;
      await showSiteDialog('曲マスター保存に失敗しました: ' + e.message, 'エラー');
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
      await reloadAfterSave([tr]);
    } catch (e) {
      await showSiteDialog('曲マスター削除に失敗しました: ' + e.message, 'エラー');
    }
  }
}

export function bindAdminSongMasterEvents() {
  $('adminSongSearch').addEventListener('input', () => {
    clearTimeout(adminSongSearchTimer);
    adminSongSearchTimer = setTimeout(() => moveMasterPage(0), 250);
  });
  for (const group of INITIAL_GROUPS) $('adminMasterInitialFilter').add(new Option(group, group));
  for (const id of FILTER_IDS.slice(1)) $(id).addEventListener('change', () => moveMasterPage(0));

  $('adminBody').addEventListener('input', event => {
    if (event.target.closest('#adminMasterTable')) updateMasterEditState();
  });
  $('adminBody').addEventListener('change', event => {
    if (event.target.closest('#adminMasterTable')) updateMasterEditState();
    const pageSelect = event.target.closest('[data-admin-master-page-select]');
    if (pageSelect) moveMasterPage(Number(pageSelect.value));
  });
  $('adminBody').addEventListener('click', event => {
    const button = event.target.closest('[data-admin-master-page]');
    if (button) moveMasterPage(appState.adminSongPage + (button.dataset.adminMasterPage === 'prev' ? -1 : 1));
  });

  $('btnAdminAddSong').addEventListener('click', async () => {
    if (isMobileAdminMaster()) {
      openAdminMasterMobile();
      return;
    }
    adminNewSongRowVisible = true;
    await loadAdminSongs({ quiet: true });
    $('adminBody').scrollTo({ top: 0, left: 0 });
    const titleInput = $('adminBody').querySelector('[data-master-new-row] [data-master-title]');
    titleInput?.focus();
  });

  $('btnAdminSaveAllSongs')?.addEventListener('click', async () => {
    const button = $('btnAdminSaveAllSongs');
    try {
      button.disabled = true;
      button.textContent = '保存中...';
      const savedCount = await saveEditedMasterSongs();
      await showSiteDialog(`変更した${savedCount}曲を保存しました。`, '保存完了');
    } catch (error) {
      updateMasterEditState();
      await showSiteDialog('曲マスターの保存に失敗しました: ' + error.message, 'エラー');
    }
  });
  $('adminSongInitialFilter')?.addEventListener('change', () => {
    renderAdminSongPickerCandidates();
  });

  document.addEventListener('click', handleMasterTableClick);
}
