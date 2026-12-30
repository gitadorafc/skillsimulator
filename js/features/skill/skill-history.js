// スキル画像の保存履歴・共有画面。
import { $ } from '../../utils/dom.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { closeMenu, openMenu } from '../../core/menu.js';
import { activeInstrument, activeVersion, activeVersionId } from '../../core/version-and-instrument.js';
import { formatSkillHistoryDate, renderSkillHistoryRows, serializeSkillHistoryRow } from '../../skill-history.js';
import { shareGeneratedSkillFiles } from '../../skill-share.js';
import { supabase } from '../../supabase.js';
import { createSkillShareFile, shareSkillImage } from './skill-share-actions.js';
import { getTotalSkillRank, totals } from './skill-view.js';

const SKILL_HISTORY_PAGE_SIZE = 50;
let skillHistoryRows = [];
let skillHistoryOffset = 0;
let skillHistoryInstrument = 'GF';
let skillUnifiedSelection = 'GF';
let skillHistoryPreviewFile = null;
let skillHistoryPreviewUrl = '';
let skillHistoryPreviewSnapshot = null;

function releaseSkillHistoryPreview() {
  if (skillHistoryPreviewUrl) URL.revokeObjectURL(skillHistoryPreviewUrl);
  skillHistoryPreviewUrl = '';
  skillHistoryPreviewFile = null;
  skillHistoryPreviewSnapshot = null;
  const image = $('skillHistoryPreviewImage');
  if (image) image.removeAttribute('src');
}

function showSkillHistoryListView() {
  releaseSkillHistoryPreview();
  $('skillHistoryPreviewView').classList.add('hidden');
  $('skillHistoryListView').classList.remove('hidden');
  $('skillHistoryTitle').textContent = '現在のスキル対象を共有・保存';
  $('skillHistoryContext').textContent = '';
  $('btnCloseSkillHistory').textContent = '戻る';
}

function renderSkillHistoryList() {
  const list = $('skillHistoryList');
  list.innerHTML = renderSkillHistoryRows(skillHistoryRows, getTotalSkillRank);
}

async function loadSkillHistory(reset = false) {
  if (reset) {
    skillHistoryRows = [];
    skillHistoryOffset = 0;
    renderSkillHistoryList();
  }

  const moreButton = $('btnLoadMoreSkillHistory');
  const status = $('skillHistoryStatus');
  moreButton.disabled = true;
  status.textContent = '履歴を読み込んでいます...';

  try {
    const { data, error } = await supabase.rpc('list_my_skill_target_snapshots', {
      p_instrument: skillHistoryInstrument,
      p_limit: SKILL_HISTORY_PAGE_SIZE,
      p_offset: skillHistoryOffset
    });
    if (error) throw error;

    const rows = (data || []).map(row => ({
      ...row,
      instrument: String(row.instrument || ''),
      total_skill: Number(row.total_skill) || 0
    }));
    skillHistoryRows.push(...rows);
    skillHistoryOffset += rows.length;
    renderSkillHistoryList();
    moreButton.classList.toggle('hidden', rows.length < SKILL_HISTORY_PAGE_SIZE);
    status.textContent = `${skillHistoryInstrument}の履歴 ${skillHistoryRows.length}件`;
  } catch (error) {
    console.error('skill history load failed:', error);
    moreButton.classList.add('hidden');
    status.textContent = /list_my_skill_target_snapshots|schema cache|PGRST202/i.test(String(error?.message || ''))
      ? 'Supabaseで v37_skill_target_history_admin_preview.sql を実行してください。'
      : `履歴を取得できませんでした：${error?.message || '不明なエラー'}`;
  } finally {
    moreButton.disabled = false;
  }
}

async function openSkillHistory() {
  closeMenu();
  showSkillHistoryListView();
  updateSkillHistoryInstrument(activeInstrument, false);
  updateUnifiedSkillSelection(activeInstrument, false);
  $('skillHistoryStatus').textContent = '';
  $('skillHistoryMask').style.display = 'flex';
  await loadSkillHistory(true);
}

export function closeSkillHistory(returnToMenu = false) {
  releaseSkillHistoryPreview();
  $('skillHistoryMask').style.display = 'none';
  $('skillHistoryPreviewView').classList.add('hidden');
  $('skillHistoryListView').classList.remove('hidden');
  if (returnToMenu) openMenu();
}

function updateSkillHistoryInstrument(instrument, reload = true) {
  skillHistoryInstrument = instrument === 'DM' ? 'DM' : 'GF';
  if ($('skillHistoryListTitle')) {
    $('skillHistoryListTitle').textContent = `保存履歴（${skillHistoryInstrument}）`;
  }
  if (reload) loadSkillHistory(true).catch(console.error);
}

function updateUnifiedSkillSelection(selection, reload = true) {
  skillUnifiedSelection = ['GF', 'DM', 'BOTH'].includes(selection) ? selection : activeInstrument;
  document.querySelectorAll('[data-skill-unified-selection]').forEach(button => {
    const active = button.dataset.skillUnifiedSelection === skillUnifiedSelection;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  // 「両方」は共有・保存対象だけを変え、現在表示中の履歴タブは維持する。
  if (skillUnifiedSelection !== 'BOTH') {
    updateSkillHistoryInstrument(skillUnifiedSelection, reload);
  }
}

async function saveSkillHistoryForInstrument(instrument) {
  const target = totals(instrument);
  if (target.hotRows.length + target.otherRows.length === 0) {
    throw new Error(`${instrument}に保存できるスキル対象がありません。`);
  }
  const snapshotData = {
    schema_version: 1,
    username: String($('headerUsername')?.textContent || '').trim(),
    version_name: String(activeVersion?.name || ''),
    hot_rows: target.hotRows.map(serializeSkillHistoryRow),
    other_rows: target.otherRows.map(serializeSkillHistoryRow)
  };
  const { error } = await supabase.rpc('save_my_skill_target_snapshot', {
    p_instrument: instrument,
    p_version_id: activeVersionId,
    p_version_name: activeVersion?.name || '',
    p_total_skill: Number(target.total) || 0,
    p_hot_skill: Number(target.hot) || 0,
    p_other_skill: Number(target.other) || 0,
    p_snapshot_data: snapshotData
  });
  if (error) throw error;
}

async function executeUnifiedSkillAction(action) {
  const buttons = [
    $('btnUnifiedSkillShare'),
    $('btnUnifiedSkillSave'),
    $('btnUnifiedSkillSaveShare')
  ].filter(Boolean);
  const source = action === 'share'
    ? $('btnUnifiedSkillShare')
    : action === 'save'
      ? $('btnUnifiedSkillSave')
      : $('btnUnifiedSkillSaveShare');
  const original = source.textContent;
  const instruments = skillUnifiedSelection === 'BOTH' ? ['GF', 'DM'] : [skillUnifiedSelection];
  buttons.forEach(button => { button.disabled = true; });
  source.textContent = action === 'share' ? '生成中...' : '保存中...';
  try {
    if (action !== 'share') {
      for (const instrument of instruments) await saveSkillHistoryForInstrument(instrument);
      await loadSkillHistory(true);
      $('skillHistoryStatus').textContent = `${instruments.join('・')}の現在のスキル対象を保存しました。`;
    }
    if (action !== 'save') {
      source.textContent = '共有中...';
      await shareSkillImage(skillUnifiedSelection);
    }
  } catch (error) {
    console.error('unified skill share/save failed:', error);
    await showSiteDialog(`処理できませんでした：${error?.message || '不明なエラー'}`, 'エラー');
  } finally {
    buttons.forEach(button => { button.disabled = false; });
    source.textContent = original;
  }
}

async function getSkillHistorySnapshot(snapshotId) {
  const { data, error } = await supabase.rpc('get_my_skill_target_snapshot', {
    p_snapshot_id: snapshotId
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('履歴が見つかりません。');
  const stored = typeof row.snapshot_data === 'string'
    ? JSON.parse(row.snapshot_data)
    : (row.snapshot_data || {});
  return {
    snapshotId: row.snapshot_id || snapshotId,
    versionId: row.version_id || null,
    instrument: row.instrument,
    versionName: row.version_name || stored.version_name || '',
    username: stored.username || '',
    savedAt: row.saved_at,
    total: Number(row.total_skill) || 0,
    hot: Number(row.hot_skill) || 0,
    other: Number(row.other_skill) || 0,
    hotRows: Array.isArray(stored.hot_rows) ? stored.hot_rows : [],
    otherRows: Array.isArray(stored.other_rows) ? stored.other_rows : []
  };
}

async function openSkillHistoryPreview(snapshotId) {
  const status = $('skillHistoryStatus');
  status.textContent = '共有画像を生成しています...';
  try {
    const snapshot = await getSkillHistorySnapshot(snapshotId);

    releaseSkillHistoryPreview();
    skillHistoryPreviewFile = await createSkillShareFile(snapshot.instrument, snapshot);
    skillHistoryPreviewUrl = URL.createObjectURL(skillHistoryPreviewFile);
    skillHistoryPreviewSnapshot = snapshot;
    $('skillHistoryPreviewImage').src = skillHistoryPreviewUrl;
    $('skillHistoryListView').classList.add('hidden');
    $('skillHistoryPreviewView').classList.remove('hidden');
    $('skillHistoryContext').textContent = `${snapshot.instrument} / ${formatSkillHistoryDate(snapshot.savedAt)} / ${Number(snapshot.total).toFixed(2)}`;
    status.textContent = '';
    document.querySelector('.skill-history-body')?.scrollTo({ top: 0, behavior: 'auto' });
  } catch (error) {
    console.error('skill history preview failed:', error);
    status.textContent = '';
    await showSiteDialog(`履歴画像を生成できませんでした：${error?.message || '不明なエラー'}`, 'エラー');
  }
}

async function openSkillHistoryComparison(snapshotId) {
  const status = $('skillHistoryStatus');
  status.textContent = '現在のスキル対象と比較しています...';
  try {
    const baseline = await getSkillHistorySnapshot(snapshotId);
    if (baseline.versionId && String(baseline.versionId) !== String(activeVersionId)) {
      throw new Error('現在参照中のバージョンと同じ履歴だけ比較できます。');
    }
    const current = totals(baseline.instrument);
    if (!current.hotRows.length && !current.otherRows.length) {
      throw new Error(`${baseline.instrument}に比較できる現在のスキル対象がありません。`);
    }
    releaseSkillHistoryPreview();
    skillHistoryPreviewFile = await createSkillShareFile(baseline.instrument, null, baseline);
    skillHistoryPreviewUrl = URL.createObjectURL(skillHistoryPreviewFile);
    skillHistoryPreviewSnapshot = {
      instrument: baseline.instrument,
      total: Number(current.total) || 0
    };
    $('skillHistoryPreviewImage').src = skillHistoryPreviewUrl;
    $('skillHistoryListView').classList.add('hidden');
    $('skillHistoryPreviewView').classList.remove('hidden');
    $('skillHistoryContext').textContent = `${baseline.instrument} / 現在と ${formatSkillHistoryDate(baseline.savedAt)} を比較`;
    status.textContent = '';
    document.querySelector('.skill-history-body')?.scrollTo({ top: 0, behavior: 'auto' });
  } catch (error) {
    console.error('skill history comparison failed:', error);
    status.textContent = '';
    await showSiteDialog(`比較画像を生成できませんでした：${error?.message || '不明なエラー'}`, 'エラー');
  }
}

async function shareSkillHistoryPreview() {
  if (!skillHistoryPreviewFile || !skillHistoryPreviewSnapshot) return;
  const button = $('btnShareSkillHistory');
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = '共有中...';
  try {
    const snapshot = skillHistoryPreviewSnapshot;
    await shareGeneratedSkillFiles(
      [skillHistoryPreviewFile],
      [`GITADORA ${snapshot.instrument} SKILL ${Number(snapshot.total).toFixed(2)}`],
      showSiteDialog
    );
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
}

async function deleteSkillHistory(snapshotId) {
  const row = skillHistoryRows.find(item => item.snapshot_id === snapshotId);
  const confirmed = await showSiteConfirm(
    `${formatSkillHistoryDate(row?.saved_at)}に保存したスキル対象履歴を削除しますか？`,
    '履歴の削除',
    '削除する'
  );
  if (!confirmed) return;

  try {
    const { error } = await supabase.rpc('delete_my_skill_target_snapshot', {
      p_snapshot_id: snapshotId
    });
    if (error) throw error;
    await loadSkillHistory(true);
    $('skillHistoryStatus').textContent = '履歴を削除しました。';
  } catch (error) {
    await showSiteDialog(`履歴を削除できませんでした：${error?.message || '不明なエラー'}`, 'エラー');
  }
}

export function bindSkillHistoryEvents() {
  $('btnMenuSkillShareHistory').addEventListener('click', openSkillHistory);

  $('btnCloseSkillHistory').addEventListener('click', () => {
    if (!$('skillHistoryPreviewView').classList.contains('hidden')) {
      showSkillHistoryListView();
      $('skillHistoryStatus').textContent = `${skillHistoryInstrument}の履歴 ${skillHistoryRows.length}件`;
      return;
    }
    closeSkillHistory(true);
  });
  $('skillHistoryMask').addEventListener('click', event => {
    if (event.target === $('skillHistoryMask')) closeSkillHistory();
  });

  document.querySelectorAll('[data-skill-unified-selection]').forEach(button => {
    button.addEventListener('click', () => {
      updateUnifiedSkillSelection(button.dataset.skillUnifiedSelection, true);
    });
  });

  $('btnUnifiedSkillShare').addEventListener('click', () => executeUnifiedSkillAction('share'));
  $('btnUnifiedSkillSave').addEventListener('click', () => executeUnifiedSkillAction('save'));
  $('btnUnifiedSkillSaveShare').addEventListener('click', () => executeUnifiedSkillAction('save-share'));
  $('btnLoadMoreSkillHistory').addEventListener('click', () => loadSkillHistory(false));
  $('btnShareSkillHistory').addEventListener('click', shareSkillHistoryPreview);
  $('skillHistoryList').addEventListener('click', event => {
    const openButton = event.target.closest('[data-open-skill-history]');
    const compareButton = event.target.closest('[data-compare-skill-history]');
    const deleteButton = event.target.closest('[data-delete-skill-history]');
    if (deleteButton) {
      deleteSkillHistory(deleteButton.dataset.deleteSkillHistory).catch(console.error);
      return;
    }
    if (compareButton) {
      openSkillHistoryComparison(compareButton.dataset.compareSkillHistory).catch(console.error);
      return;
    }
    if (openButton) {
      openSkillHistoryPreview(openButton.dataset.openSkillHistory).catch(console.error);
    }
  });
}
