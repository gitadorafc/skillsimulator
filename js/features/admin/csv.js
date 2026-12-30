// 曲マスターのCSVダウンロードと取り込み。
import { $ } from '../../utils/dom.js';
import { MASTER_PARTS } from '../../utils/song-constants.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { appState } from '../../core/state.js';
import {
  activeVersion, activeVersionId, loadGameVersionOptions, switchGameVersion
} from '../../core/version-and-instrument.js';
import { renderAdminCsvVersionOptions as renderAdminCsvVersionOptionsMarkup } from '../../admin-renderer.js';
import {
  createGameVersion, getAdminSongIdentities, getAdminSongIdentitiesByIds, getAdminSongMasterPage,
  saveMasterSongRows
} from '../../admin.js';
import { formatLevel } from '../../scores.js';
import { loadAdminSongs } from './song-master.js';

// Admin CSV processing is loaded only after the authenticated admin entrypoint.
// Keep helpers behind one lazy boundary; no admin CSV code is fetched by normal users.
let adminCsvToolsPromise = null;
let adminCsvTools = null;
const csvEscape = value => requireAdminCsvTools().csvEscape(value);
const parseMasterCsv = (...args) => requireAdminCsvTools().parseMasterCsv(...args);
const MASTER_CSV_HEADERS = [
  '曲ID', '曲名', '頭文字', '並び順', 'HOT', ...MASTER_PARTS
];

export function ensureAdminCsvTools() {
  if (!adminCsvToolsPromise) {
    adminCsvToolsPromise = import('../../admin-csv.js').then(tools => (adminCsvTools = tools)).catch(error => {
      adminCsvToolsPromise = null; // retry if the network request failed
      throw error;
    });
  }
  return adminCsvToolsPromise;
}

function requireAdminCsvTools() {
  if (!appState.adminEnabled || !adminCsvTools) {
    throw new Error('管理者CSVの読み込みが完了していません。');
  }
  return adminCsvTools;
}

async function loadAllAdminMasterRows(versionId) {
  const rows = [];
  const pageSize = 200;

  for (let page = 0; ; page += 1) {
    const result = await getAdminSongMasterPage('', page, pageSize, versionId, '');
    rows.push(...result.rows);
    if (rows.length >= result.total || result.rows.length < pageSize) break;
  }

  return rows;
}

async function buildMasterImportRows(parsedRows, targetVersionId, allowSourceVersionIds = false) {
  const [targetRows, targetIdentities, requestedIdentities] = await Promise.all([
    loadAllAdminMasterRows(targetVersionId),
    getAdminSongIdentities(targetVersionId),
    getAdminSongIdentitiesByIds(parsedRows.map(row => row.songId).filter(Boolean))
  ]);

  const targetRowsByTitle = new Map(targetRows.map(row => [row.title, row]));
  const targetIdentityById = new Map(targetIdentities.map(row => [row.id, row]));
  const requestedIdentityById = new Map(requestedIdentities.map(row => [row.id, row]));
  const sourceVersionMaps = new Map();

  if (allowSourceVersionIds) {
    const sourceVersionIds = [...new Set(
      requestedIdentities
        .map(row => row.version_id)
        .filter(versionId => versionId && versionId !== targetVersionId)
    )];
    for (const versionId of sourceVersionIds) {
      const sourceRows = await loadAllAdminMasterRows(versionId);
      sourceVersionMaps.set(versionId, new Map(sourceRows.map(row => [row.title, row])));
    }
  }

  return parsedRows.map(row => {
    let identity = null;
    let baseline = null;
    let targetBaseline = null;

    if (row.songId) {
      identity = targetIdentityById.get(row.songId) || requestedIdentityById.get(row.songId);
      if (!identity) throw new Error(`${row.rowNumber}行目の曲IDが見つかりません。`);
      if (identity.version_id !== targetVersionId && !allowSourceVersionIds) {
        throw new Error(`${row.rowNumber}行目の曲IDは選択したバージョンのものではありません。`);
      }

      targetBaseline = targetRowsByTitle.get(identity.title) || null;
      baseline = targetBaseline;
      if (!baseline && allowSourceVersionIds) {
        baseline = sourceVersionMaps.get(identity.version_id)?.get(identity.title) || null;
      }
      if (!baseline) throw new Error(`${row.rowNumber}行目の曲IDに対応する曲データがありません。`);
    } else {
      targetBaseline = targetRowsByTitle.get(row.title) || null;
      baseline = targetBaseline;
    }

    const title = row.title ?? baseline?.title ?? '';
    const initialGroup = row.initialGroup ?? baseline?.initial_group ?? '';
    const officialOrder = row.officialOrder ?? baseline?.official_order ?? null;
    const isHot = row.isHot ?? Boolean(baseline?.is_hot);
    const levels = {};

    MASTER_PARTS.forEach(part => {
      const incoming = row.levels[part];
      levels[part] = incoming == null
        ? (baseline?.levels?.[part] != null ? formatLevel(baseline.levels[part]) : '')
        : incoming;
    });

    if (!title) throw new Error(`${row.rowNumber}行目の曲名がありません。`);
    if (!baseline && !initialGroup) {
      throw new Error(`${row.rowNumber}行目の新規曲には頭文字が必要です。`);
    }
    if (!baseline && officialOrder == null) {
      throw new Error(`${row.rowNumber}行目の新規曲には並び順が必要です。`);
    }
    if (!MASTER_PARTS.some(part => String(levels[part] ?? '').trim() !== '')) {
      throw new Error(`${row.rowNumber}行目は全難易度が空になります。`);
    }

    return {
      originalTitle: targetBaseline?.title || '',
      title,
      initialGroup,
      officialOrder,
      isHot,
      levels
    };
  });
}

async function downloadAdminMasterCsv() {
  const button = $('btnAdminCsvDownload');
  const originalText = button.textContent;
  try {
    button.disabled = true;
    button.textContent = '作成中...';

    const [rows, identities] = await Promise.all([
      loadAllAdminMasterRows(activeVersionId),
      getAdminSongIdentities(activeVersionId)
    ]);
    const representativeIdByTitle = new Map();
    identities.forEach(row => {
      if (!representativeIdByTitle.has(row.title)) representativeIdByTitle.set(row.title, row.id);
    });

    const lines = [MASTER_CSV_HEADERS.map(csvEscape).join(',')];
    rows.forEach(row => {
      const values = [
        representativeIdByTitle.get(row.title) || '',
        row.title,
        row.initial_group || '',
        row.official_order ?? '',
        row.is_hot ? '1' : '0',
        ...MASTER_PARTS.map(part => row.levels?.[part] != null ? formatLevel(row.levels[part]) : '')
      ];
      lines.push(values.map(csvEscape).join(','));
    });

    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type:'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const code = String(activeVersion?.code || 'VERSION').replace(/[^A-Z0-9_-]/gi, '_');
    anchor.href = url;
    anchor.download = `gitadora_song_master_${code}_${date}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    await showSiteDialog(`${rows.length}曲のCSVをダウンロードしました。`, 'CSV作成完了');
  } catch (error) {
    await showSiteDialog('CSVの作成に失敗しました: ' + error.message, 'エラー');
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}

function renderAdminCsvVersionOptions() {
  const select = $('adminCsvVersion');
  select.innerHTML = renderAdminCsvVersionOptionsMarkup(appState.gameVersions);
  select.value = activeVersionId;
  toggleAdminCsvNewVersionFields();
}

function toggleAdminCsvNewVersionFields() {
  const isNew = $('adminCsvVersion').value === '__NEW__';
  $('adminCsvNewVersionFields').classList.toggle('hidden', !isNew);
}

function openAdminCsvUpload() {
  renderAdminCsvVersionOptions();
  $('adminCsvFile').value = '';
  $('adminCsvCode').value = '';
  $('adminCsvName').value = '';
  $('adminCsvSlug').value = '';
  $('adminCsvMakeCurrent').checked = true;
  $('adminCsvStatus').textContent = '';
  $('adminCsvMask').style.display = 'flex';
}

function closeAdminCsvUpload() {
  $('adminCsvMask').style.display = 'none';
  $('adminBoardThreadMask') && ($('adminBoardThreadMask').style.display = 'none');
  $('adminBoardEditorMask') && ($('adminBoardEditorMask').style.display = 'none');
}

async function importAdminMasterCsv() {
  const file = $('adminCsvFile').files?.[0];
  if (!file) throw new Error('アップロードするCSVを選択してください。');

  const parsedRows = parseMasterCsv(await file.text(), MASTER_PARTS);
  const creatingVersion = $('adminCsvVersion').value === '__NEW__';
  const targetLabel = creatingVersion
    ? ($('adminCsvName').value.trim() || '新しいバージョン')
    : appState.gameVersions.find(version => version.id === $('adminCsvVersion').value)?.name;
  const confirmed = await showSiteConfirm(
    `${targetLabel}へ${parsedRows.length}曲を追加・更新します。\nCSVに含まれない曲と、空欄の項目は変更しません。`,
    '曲マスターCSV取込',
    '取込を開始'
  );
  if (!confirmed) return;

  let targetVersionId = $('adminCsvVersion').value;
  if (creatingVersion) {
    const created = await createGameVersion({
      code: $('adminCsvCode').value,
      name: $('adminCsvName').value,
      eamusementSlug: $('adminCsvSlug').value,
      makeCurrent: $('adminCsvMakeCurrent').checked
    });
    if (!created?.id) throw new Error('新しいバージョンを追加できませんでした。');
    targetVersionId = created.id;
  }

  const mergedRows = await buildMasterImportRows(parsedRows, targetVersionId, creatingVersion);
  const chunkSize = 20;
  let saved = 0;

  const isStatementTimeout = error =>
    String(error?.code || '') === '57014' ||
    /statement timeout|canceling statement due to statement timeout/i.test(
      String(error?.message || error || '')
    );

  // 通常は20曲ずつ処理し、DBがタイムアウトした範囲だけ半分へ分割する。
  // 20 → 10 → 5 → 2/3 → 1曲と縮小するため、一部の重いデータで
  // CSV全体が停止せず、完了済みチャンクも再処理しない。
  const saveChunkWithFallback = async rows => {
    try {
      await saveMasterSongRows(rows, targetVersionId);
      saved += rows.length;
      $('adminCsvStatus').textContent = `${saved} / ${mergedRows.length}曲を処理済み`;
    } catch (error) {
      if (!isStatementTimeout(error) || rows.length <= 1) throw error;

      const middle = Math.ceil(rows.length / 2);
      $('adminCsvStatus').textContent =
        `${saved} / ${mergedRows.length}曲を処理済み（処理単位を縮小して再試行中）`;
      await saveChunkWithFallback(rows.slice(0, middle));
      await saveChunkWithFallback(rows.slice(middle));
    }
  };

  for (let index = 0; index < mergedRows.length; index += chunkSize) {
    const chunk = mergedRows.slice(index, index + chunkSize);
    $('adminCsvStatus').textContent = `${saved} / ${mergedRows.length}曲を処理済み`;
    try {
      await saveChunkWithFallback(chunk);
    } catch (error) {
      throw new Error(`${saved}曲処理後に停止しました。${error.message}`);
    }
  }

  if (creatingVersion) await loadGameVersionOptions();
  if (targetVersionId !== activeVersionId) {
    await switchGameVersion(targetVersionId);
    $('versionSelect').value = targetVersionId;
  } else {
    appState.adminSongPage = 0;
    await loadAdminSongs();
  }

  appState.adminSongPickerKey = '';
  appState.adminSongPickerChoices = [];
  closeAdminCsvUpload();
  await showSiteDialog(`${saved}曲を追加・更新しました。`, 'CSV取込完了');
}

export function bindAdminCsvEvents() {
  $('btnAdminCsvDownload')?.addEventListener('click', downloadAdminMasterCsv);
  $('btnAdminCsvUpload')?.addEventListener('click', openAdminCsvUpload);
  $('adminCsvVersion')?.addEventListener('change', toggleAdminCsvNewVersionFields);
  $('btnAdminCsvCancel')?.addEventListener('click', closeAdminCsvUpload);
  $('adminCsvMask')?.addEventListener('click', event => {
    if (event.target === $('adminCsvMask')) closeAdminCsvUpload();
  });
  $('adminCsvFile')?.addEventListener('change', async event => {
    const file = event.target.files?.[0];
    if (!file) {
      $('adminCsvStatus').textContent = '';
      return;
    }
    try {
      const rows = parseMasterCsv(await file.text(), MASTER_PARTS);
      const updates = rows.filter(row => row.songId).length;
      const additions = rows.length - updates;
      $('adminCsvStatus').textContent = `${rows.length}曲（更新${updates}・新規${additions}）`;
    } catch (error) {
      $('adminCsvStatus').textContent = error.message;
    }
  });
  $('btnAdminCsvImport')?.addEventListener('click', async () => {
    const button = $('btnAdminCsvImport');
    const originalText = button.textContent;
    try {
      button.disabled = true;
      button.textContent = '処理中...';
      await importAdminMasterCsv();
    } catch (error) {
      await showSiteDialog('CSVの取込に失敗しました: ' + error.message, 'エラー');
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  });
}
