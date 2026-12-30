// スキル画像の保存履歴・共有画面。
import { $, escapeHtml } from '../../utils/dom.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { closeMenu, openMenu } from '../../core/menu.js';
import { activeInstrument, activeVersion, activeVersionId } from '../../core/version-and-instrument.js';
import {
  formatSkillHistoryDate, isSameSkillTarget, renderSkillHistoryRows, serializeSkillHistoryRow
} from '../../skill-history.js';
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
// 表示中の比較。{ instrument, rows（新しい順）, oldId, newId（空は「いま」）, current, files }
let comparison = null;
let comparisonRequestSeq = 0;
let syncComparisons = [];

function releaseSkillHistoryPreview() {
  if (skillHistoryPreviewUrl) URL.revokeObjectURL(skillHistoryPreviewUrl);
  skillHistoryPreviewUrl = '';
  skillHistoryPreviewFile = null;
  skillHistoryPreviewSnapshot = null;
  const image = $('skillHistoryPreviewImage');
  if (image) image.removeAttribute('src');
}

function resetComparison() {
  comparison = null;
  comparisonRequestSeq++;
  syncComparisons = [];
  $('skillHistoryMask').classList.remove('after-sync');
  $('skillHistoryCompareControls').classList.add('hidden');
  $('skillHistoryPreviewStatus').textContent = '';
  $('skillHistoryPreviewImage').classList.remove('is-stale');
  $('btnShareSkillHistory').disabled = false;
}

function showSkillHistoryListView() {
  releaseSkillHistoryPreview();
  resetComparison();
  $('skillHistoryPreviewView').classList.add('hidden');
  $('skillHistoryListView').classList.remove('hidden');
  $('skillHistoryTitle').textContent = '共有・保存';
  $('skillHistoryContext').textContent = '';
  $('btnCloseSkillHistory').textContent = '戻る';
}

function renderSkillHistoryList() {
  const list = $('skillHistoryList');
  list.innerHTML = renderSkillHistoryRows(skillHistoryRows, getTotalSkillRank);
  const count = skillHistoryRows.length;
  $('skillHistoryListTitle').textContent = `${skillHistoryInstrument}の保存履歴${count ? `　${count}件` : ''}`;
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
    status.textContent = '';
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
  resetComparison();
  $('skillHistoryPreviewView').classList.add('hidden');
  $('skillHistoryListView').classList.remove('hidden');
  if (returnToMenu) openMenu();
}

function updateSkillHistoryInstrument(instrument, reload = true) {
  skillHistoryInstrument = instrument === 'DM' ? 'DM' : 'GF';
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

// いまのスキル対象。対象曲がなければnull。
function captureCurrentTarget(instrument) {
  const target = totals(instrument);
  if (target.hotRows.length + target.otherRows.length === 0) return null;
  return {
    ...target,
    instrument,
    versionId: activeVersionId,
    versionName: String(activeVersion?.name || '').trim(),
    username: String($('headerUsername')?.textContent || '').trim()
  };
}

async function saveSkillHistory(target) {
  const { error } = await supabase.rpc('save_my_skill_target_snapshot', {
    p_instrument: target.instrument,
    p_version_id: target.versionId,
    p_version_name: target.versionName,
    p_total_skill: Number(target.total) || 0,
    p_hot_skill: Number(target.hot) || 0,
    p_other_skill: Number(target.other) || 0,
    p_snapshot_data: {
      schema_version: 1,
      username: target.username,
      version_name: target.versionName,
      hot_rows: target.hotRows.map(serializeSkillHistoryRow),
      other_rows: target.otherRows.map(serializeSkillHistoryRow)
    }
  });
  if (error) throw error;
}

async function saveSkillHistoryForInstrument(instrument) {
  const target = captureCurrentTarget(instrument);
  if (!target) throw new Error(`${instrument}に保存できるスキル対象がありません。`);
  await saveSkillHistory(target);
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
    $('skillHistoryTitle').textContent = '保存したスキル対象';
    $('skillHistoryContext').textContent = `${snapshot.instrument} / ${formatSkillHistoryDate(snapshot.savedAt)} / ${Number(snapshot.total).toFixed(2)}`;
    status.textContent = '';
    document.querySelector('.skill-history-body')?.scrollTo({ top: 0, behavior: 'auto' });
  } catch (error) {
    console.error('skill history preview failed:', error);
    status.textContent = '';
    await showSiteDialog(`履歴画像を生成できませんでした：${error?.message || '不明なエラー'}`, 'エラー');
  }
}

// 同じ機種・同じバージョンの履歴を、新しい順にすべて取得する。
async function fetchComparableRows(instrument, versionName) {
  const pageSize = 100;
  const rows = [];
  for (;;) {
    const { data, error } = await supabase.rpc('list_my_skill_target_snapshots', {
      p_instrument: instrument, p_limit: pageSize, p_offset: rows.length
    });
    if (error) throw error;
    rows.push(...(data || []));
    if ((data || []).length < pageSize) break;
  }
  return rows.filter(row => row.instrument === instrument && row.version_name === versionName);
}

function renderComparisonControls() {
  const { instrument, rows, oldId, newId, current } = comparison;
  const option = (row, selectedId, otherId) => {
    const id = escapeHtml(row.snapshot_id);
    const text = `${formatSkillHistoryDate(row.saved_at)}　${Number(row.total_skill).toFixed(2)}`;
    return `<option value="${id}"${row.snapshot_id === selectedId ? ' selected' : ''}${row.snapshot_id === otherId ? ' disabled' : ''}>${text}</option>`;
  };
  const now = current
    ? `<option value=""${newId ? '' : ' selected'}>いま　${Number(current.total).toFixed(2)}</option>` : '';
  $('skillHistoryCompareNew').innerHTML = now + rows.map(row => option(row, newId, oldId)).join('');
  $('skillHistoryCompareOld').innerHTML = rows.map(row => option(row, oldId, newId)).join('');

  $('skillHistorySyncChoices').classList.toggle('hidden', syncComparisons.length < 2);
  document.querySelectorAll('[data-sync-comparison]').forEach(button => {
    const active = button.dataset.syncComparison === instrument;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

// 比較画像を作る。同じ組み合わせは作り直さない。
function createComparisonImage({ instrument, oldId, newId, current, files }) {
  const key = `${oldId}/${newId}`;
  if (!files.has(key)) {
    const task = (async () => {
      const [baseline, target] = await Promise.all([
        getSkillHistorySnapshot(oldId),
        newId ? getSkillHistorySnapshot(newId) : current
      ]);
      return { file: await createSkillShareFile(instrument, target, baseline), total: target.total };
    })();
    task.catch(() => files.delete(key));
    files.set(key, task);
  }
  return files.get(key);
}

async function renderComparison() {
  const shown = comparison;
  const requestSeq = ++comparisonRequestSeq;
  const status = $('skillHistoryPreviewStatus');
  const image = $('skillHistoryPreviewImage');
  const shareButton = $('btnShareSkillHistory');
  renderComparisonControls();
  $('skillHistoryContext').textContent = `${shown.instrument} / ${shown.rows[0].version_name}`;
  status.textContent = '比較画像を作成しています...';
  image.classList.add('is-stale');
  shareButton.disabled = true;
  try {
    const { file, total } = await createComparisonImage(shown);
    if (requestSeq !== comparisonRequestSeq) return;
    releaseSkillHistoryPreview();
    skillHistoryPreviewFile = file;
    skillHistoryPreviewUrl = URL.createObjectURL(file);
    skillHistoryPreviewSnapshot = { instrument: shown.instrument, total };
    image.src = skillHistoryPreviewUrl;
    status.textContent = '';
    shareButton.disabled = false;
  } catch (error) {
    if (requestSeq !== comparisonRequestSeq) return;
    console.error('skill history comparison failed:', error);
    releaseSkillHistoryPreview();
    status.textContent = `比較画像を作成できませんでした：${error?.message || '不明なエラー'}`;
  } finally {
    if (requestSeq === comparisonRequestSeq) image.classList.remove('is-stale');
  }
}

function showComparisonView(title) {
  releaseSkillHistoryPreview();
  $('skillHistoryListView').classList.add('hidden');
  $('skillHistoryPreviewView').classList.remove('hidden');
  $('skillHistoryCompareControls').classList.remove('hidden');
  $('skillHistoryTitle').textContent = title;
  document.querySelector('.skill-history-body')?.scrollTo({ top: 0, behavior: 'auto' });
  return renderComparison();
}

async function openSkillHistoryComparison(snapshotId) {
  const status = $('skillHistoryStatus');
  const row = skillHistoryRows.find(item => item.snapshot_id === snapshotId);
  if (!row) return;
  status.textContent = '履歴を読み込んでいます...';
  try {
    const { instrument, version_name: versionName } = row;
    const rows = await fetchComparableRows(instrument, versionName);
    const index = rows.findIndex(item => item.snapshot_id === snapshotId);
    if (index < 0) throw new Error('履歴が見つかりません。');
    const now = captureCurrentTarget(instrument);
    const current = now && now.versionName === versionName ? now : null;

    // ふだんは「いま」と比べる。別バージョンの履歴など「いま」と比べられないときは、前後の履歴と比べる。
    let oldId = snapshotId;
    let newId = '';
    if (!current) {
      if (rows.length < 2) {
        status.textContent = '';
        await showSiteDialog(`${versionName}の${instrument}の履歴がほかにないため、比較できません。\n比較できるのは、同じ機種・同じバージョンの履歴どうしです。`, '履歴の比較');
        return;
      }
      const newer = Math.max(index, 1) - 1;
      newId = rows[newer].snapshot_id;
      oldId = rows[newer + 1].snapshot_id;
    }
    comparison = { instrument, rows, oldId, newId, current, files: new Map() };
    status.textContent = '';
    await showComparisonView('履歴を比較');
  } catch (error) {
    console.error('skill history comparison failed:', error);
    status.textContent = '';
    await showSiteDialog(`比較できませんでした：${error?.message || '不明なエラー'}`, 'エラー');
  }
}

function handleComparisonChange() {
  let oldId = $('skillHistoryCompareOld').value;
  let newId = $('skillHistoryCompareNew').value;
  // 選んだ順番に関係なく、古いほうを「前」にする。履歴は新しい順に並んでいる。
  const position = id => comparison.rows.findIndex(row => row.snapshot_id === id);
  if (newId && position(newId) > position(oldId)) [oldId, newId] = [newId, oldId];
  Object.assign(comparison, { oldId, newId });
  renderComparison().catch(console.error);
}

// 同期のあと、前回の履歴からスキル値か対象曲が変わった機種だけを保存する。
// 同期そのものは終わっているので、ここで失敗しても例外は投げず、failedで知らせる。
export async function saveSkillHistoryAfterSync(instruments) {
  // 保存中に画面が操作されても、同期直後の内容を使う。
  const targets = instruments.map(captureCurrentTarget).filter(Boolean);
  const result = { saved: [], failed: [], comparisons: [] };
  for (const current of targets) {
    const { instrument } = current;
    try {
      const rows = await fetchComparableRows(instrument, current.versionName);
      const oldId = rows[0]?.snapshot_id;
      if (oldId && isSameSkillTarget(await getSkillHistorySnapshot(oldId), current)) continue;
      await saveSkillHistory(current);
      result.saved.push(instrument);
      // 初めての保存では比べる相手がないので、比較は出さない。
      if (oldId) result.comparisons.push({ instrument, rows, oldId, newId: '', current, files: new Map() });
    } catch (error) {
      console.error('skill history auto save failed:', error);
      result.failed.push(instrument);
    }
  }
  // 表示中の機種を先に出す。完了のお知らせを読んでいる間に、画像を作り始めておく。
  result.comparisons.sort((a, b) => (b.instrument === activeInstrument) - (a.instrument === activeInstrument));
  if (result.comparisons.length) createComparisonImage(result.comparisons[0]).catch(() => {});
  return result;
}

export async function openSyncComparison(comparisons) {
  syncComparisons = comparisons;
  comparison = comparisons[0];
  // メニューからではなく同期から開いた印。「戻る」でメイン画面へ戻る。
  $('skillHistoryMask').classList.add('after-sync');
  $('skillHistoryMask').style.display = 'flex';
  await showComparisonView('前回の保存と比較');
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
    if (syncComparisons.length) {
      closeSkillHistory();
      return;
    }
    if (!$('skillHistoryPreviewView').classList.contains('hidden')) {
      showSkillHistoryListView();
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
  $('skillHistoryCompareOld').addEventListener('change', handleComparisonChange);
  $('skillHistoryCompareNew').addEventListener('change', handleComparisonChange);
  document.querySelectorAll('[data-sync-comparison]').forEach(button => {
    button.addEventListener('click', () => {
      comparison = syncComparisons.find(item => item.instrument === button.dataset.syncComparison);
      renderComparison().catch(console.error);
    });
  });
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
