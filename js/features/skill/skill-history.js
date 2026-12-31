// スキル画像の保存履歴・共有画面。
import { $ } from '../../utils/dom.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { closeMenu, openMenu } from '../../core/menu.js';
import { activeInstrument, activeVersion, activeVersionId } from '../../core/version-and-instrument.js';
import {
  CURRENT_HISTORY_ID, formatSkillHistoryDate, isSameSkillTarget, renderCurrentSkillRow, renderSkillHistoryRows,
  serializeSkillHistoryRow
} from '../../skill-history.js';
import { isAppleMobile, saveGeneratedSkillFile, shareGeneratedSkillFiles } from '../../skill-share.js';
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
// 比較する2つ。選んだ順に並べ、「現在」はCURRENT_HISTORY_ID、保存履歴はsnapshot_idで持つ。
let comparisonSelection = [];
let historyLoadSeq = 0;
// 「現在」を保存できるか。changed: 前回の保存から変わった / saved: 変わっていない / wait: 確認中・保存中・対象曲なし
let currentSaveState = 'wait';
let saveStateSeq = 0;
let listScrollTop = 0;
// 表示中の比較。{ instrument, versionName, oldId, newId, current（newIdが「現在」のとき）, image }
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

function setImageActionsDisabled(disabled) {
  $('btnShareSkillHistory').disabled = disabled;
  $('btnSaveSkillHistoryImage').disabled = disabled;
}

function resetComparison() {
  comparison = null;
  comparisonRequestSeq++;
  syncComparisons = [];
  $('skillHistoryMask').classList.remove('after-sync');
  $('skillHistorySyncChoices').classList.add('hidden');
  $('skillHistoryPreviewStatus').textContent = '';
  $('skillHistoryPreviewImage').classList.remove('is-stale');
  setImageActionsDisabled(false);
}

function showSkillHistoryListView() {
  releaseSkillHistoryPreview();
  resetComparison();
  $('skillHistoryPreviewView').classList.add('hidden');
  $('skillHistoryListView').classList.remove('hidden');
  $('skillHistoryTitle').textContent = '共有・保存';
  $('skillHistoryContext').textContent = '';
  $('btnCloseSkillHistory').textContent = '戻る';
  document.querySelector('.skill-history-body').scrollTop = listScrollTop;
}

function showPreviewView(title) {
  const body = document.querySelector('.skill-history-body');
  if (!$('skillHistoryListView').classList.contains('hidden')) listScrollTop = body.scrollTop;
  $('skillHistoryListView').classList.add('hidden');
  $('skillHistoryPreviewView').classList.remove('hidden');
  $('skillHistoryTitle').textContent = title;
  body.scrollTop = 0;
}

const selectedInstruments = () => skillUnifiedSelection === 'BOTH' ? ['GF', 'DM'] : [skillUnifiedSelection];

// 「現在」の行。「両方」ではGFとDMの値を並べ、保存と共有を2機種まとめて行う。
function renderCurrentRow() {
  $('skillHistoryCurrent').innerHTML = renderCurrentSkillRow(
    selectedInstruments().map(instrument => ({ instrument, total: totals(instrument).total })),
    getTotalSkillRank
  );
  renderSaveButton();
}

function renderSaveButton() {
  const button = document.querySelector('[data-current-skill-action="save"]');
  button.disabled = currentSaveState !== 'changed';
  button.textContent = currentSaveState === 'saved' ? '保存済み' : '保存';
}

const currentTargets = () => selectedInstruments().map(captureCurrentTarget).filter(Boolean);

// 前回の保存から変わっていなければ、「保存」を「保存済み」にして押せなくする。
async function refreshSaveState() {
  const requestSeq = ++saveStateSeq;
  const targets = currentTargets();
  let state = 'wait';
  currentSaveState = state;
  renderSaveButton();
  if (targets.length) {
    try {
      const unchanged = await Promise.all(targets.map(async target => (await checkLatestHistory(target)).unchanged));
      state = unchanged.every(Boolean) ? 'saved' : 'changed';
    } catch (error) {
      // 確認できなくても保存は試せるようにする。保存するときにもう一度確認する。
      console.warn('skill history save state check failed:', error);
      state = 'changed';
    }
  }
  if (requestSeq !== saveStateSeq) return;
  currentSaveState = state;
  renderSaveButton();
}

// 選択の印と「比較」ボタンの状態を、いまの選択に合わせる。messageがなければ選び方を案内する。
function updateComparisonSelection(message = '') {
  document.querySelectorAll('[data-select-skill-history]').forEach(button => {
    const checked = comparisonSelection.includes(button.dataset.selectSkillHistory);
    button.setAttribute('aria-checked', String(checked));
    button.closest('.skill-history-row').classList.toggle('is-selected', checked);
  });
  $('btnCompareSkillHistory').disabled = comparisonSelection.length !== 2;
  $('skillHistoryStatus').textContent = message
    || (skillUnifiedSelection === 'BOTH' ? ''
      : comparisonSelection.length === 2 ? '2つ選択中です。'
        : comparisonSelection.length === 1 ? '比べたいものをあと1つ選んでください。'
          : '比べたいものを2つ選んでください。');
}

const historyVersionName = id => id === CURRENT_HISTORY_ID
  ? captureCurrentTarget(skillHistoryInstrument)?.versionName
  : skillHistoryRows.find(row => row.snapshot_id === id)?.version_name;

function toggleComparisonSelection(id) {
  if (comparisonSelection.includes(id)) {
    comparisonSelection = comparisonSelection.filter(item => item !== id);
    updateComparisonSelection();
    return;
  }
  const versionName = historyVersionName(id);
  if (!versionName) {
    updateComparisonSelection(`${skillHistoryInstrument}のスキル対象がまだありません。`);
    return;
  }
  // バージョンが違うものとは比べられないので、いま押したほうから選び直す。
  if (comparisonSelection.some(item => historyVersionName(item) !== versionName)) {
    comparisonSelection = [id];
    updateComparisonSelection(`${versionName}の履歴から、あと1つ選んでください。`);
    return;
  }
  // 3つ目を選んだら、先に選んだほうを外す。
  comparisonSelection = [...comparisonSelection, id].slice(-2);
  updateComparisonSelection();
}

function renderSkillHistoryList() {
  $('skillHistoryList').innerHTML = renderSkillHistoryRows(
    skillHistoryRows, getTotalSkillRank, String(activeVersion?.name || '').trim()
  );
  const count = skillHistoryRows.length;
  $('skillHistoryListTitle').textContent = `${skillHistoryInstrument}の保存履歴${count ? `　${count}件` : ''}`;
  updateComparisonSelection();
}

async function loadSkillHistory(reset = false) {
  const requestSeq = ++historyLoadSeq;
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
    // 機種を切り替えたあとに届いた、前の機種の応答は使わない。
    if (requestSeq !== historyLoadSeq) return;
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
    comparisonSelection = comparisonSelection.filter(historyVersionName);
    updateComparisonSelection();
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
  listScrollTop = 0;
  showSkillHistoryListView();
  $('skillHistoryMask').style.display = 'flex';
  await selectSkillHistoryInstrument(activeInstrument);
}

export function closeSkillHistory(returnToMenu = false) {
  releaseSkillHistoryPreview();
  $('skillHistoryMask').style.display = 'none';
  resetComparison();
  $('skillHistoryPreviewView').classList.add('hidden');
  $('skillHistoryListView').classList.remove('hidden');
  if (returnToMenu) openMenu();
}

async function selectSkillHistoryInstrument(selection) {
  skillUnifiedSelection = selection;
  document.querySelectorAll('[data-skill-unified-selection]').forEach(button => {
    const active = button.dataset.skillUnifiedSelection === selection;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  const both = selection === 'BOTH';
  // 「両方」では比較も保存履歴も使えないので出さない。
  $('btnCompareSkillHistory').classList.toggle('hidden', both);
  $('skillHistorySaved').classList.toggle('hidden', both);
  // 「現在」を先に選んでおき、履歴を1つ押すだけで現在と比べられるようにする。
  comparisonSelection = !both && captureCurrentTarget(selection) ? [CURRENT_HISTORY_ID] : [];
  renderCurrentRow();
  updateComparisonSelection();
  const saveStateCheck = refreshSaveState();
  if (!both) {
    skillHistoryInstrument = selection;
    await loadSkillHistory(true);
  }
  await saveStateCheck;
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

// 同じ機種・同じバージョンの最新の履歴と、そこから変わっていないかを調べる。
async function checkLatestHistory(target) {
  const latestId = await findLatestHistoryId(target.instrument, target.versionName);
  const unchanged = Boolean(latestId) && isSameSkillTarget(await getSkillHistorySnapshot(latestId), target);
  return { latestId, unchanged };
}

async function saveCurrentTargets() {
  // 押したあとに変わらないよう、先に内容を決めておく。変わっていない機種は保存しない。
  const targets = currentTargets();
  const saved = [];
  for (const target of targets) {
    if ((await checkLatestHistory(target)).unchanged) continue;
    await saveSkillHistory(target);
    saved.push(target.instrument);
  }
  return saved;
}

async function executeUnifiedSkillAction(action) {
  const selection = skillUnifiedSelection;
  const buttons = [...document.querySelectorAll('[data-current-skill-action]')];
  const source = buttons.find(button => button.dataset.currentSkillAction === action);
  const original = source.textContent;
  buttons.forEach(button => { button.disabled = true; });
  source.textContent = action === 'share' ? '作成中' : '保存中';
  try {
    if (action === 'share') {
      await shareSkillImage(selection);
      return;
    }
    const saved = await saveCurrentTargets();
    // 保存中に機種を切り替えていたら、切り替えた先の表示をそのまま使う。
    if (selection !== skillUnifiedSelection) return;
    // 開いたときと同じ表示に戻す。離れた所に古い選択が残らないようにする。
    await selectSkillHistoryInstrument(selection);
    if (saved.length) updateComparisonSelection(`${saved.join('・')}の現在のスキル対象を保存しました。`);
  } catch (error) {
    console.error('unified skill share/save failed:', error);
    await showSiteDialog(`処理できませんでした：${error?.message || '不明なエラー'}`, 'エラー');
  } finally {
    buttons.forEach(button => { button.disabled = false; });
    source.textContent = original;
    renderSaveButton();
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
    showPreviewView('保存したスキル対象');
    $('skillHistoryContext').textContent = `${snapshot.instrument} / ${formatSkillHistoryDate(snapshot.savedAt)} / ${Number(snapshot.total).toFixed(2)}`;
    updateComparisonSelection();
  } catch (error) {
    console.error('skill history preview failed:', error);
    updateComparisonSelection();
    await showSiteDialog(`履歴画像を生成できませんでした：${error?.message || '不明なエラー'}`, 'エラー');
  }
}

// 同じ機種・同じバージョンで、いちばん新しい履歴のid。
async function findLatestHistoryId(instrument, versionName) {
  const { data, error } = await supabase.rpc('list_my_skill_target_snapshots', {
    p_instrument: instrument, p_limit: 100, p_offset: 0
  });
  if (error) throw error;
  return (data || []).find(row => row.instrument === instrument && row.version_name === versionName)?.snapshot_id;
}

// 比較画像を作る。同じ比較では作り直さない。
function createComparisonImage(target) {
  target.image ??= (async () => {
    const [baseline, latest] = await Promise.all([
      getSkillHistorySnapshot(target.oldId),
      target.current || getSkillHistorySnapshot(target.newId)
    ]);
    return { file: await createSkillShareFile(target.instrument, latest, baseline), total: latest.total };
  })();
  target.image.catch(() => { target.image = null; });
  return target.image;
}

async function renderComparison() {
  const shown = comparison;
  const requestSeq = ++comparisonRequestSeq;
  const status = $('skillHistoryPreviewStatus');
  const image = $('skillHistoryPreviewImage');
  $('skillHistorySyncChoices').classList.toggle('hidden', syncComparisons.length < 2);
  document.querySelectorAll('[data-sync-comparison]').forEach(button => {
    const active = button.dataset.syncComparison === shown.instrument;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  $('skillHistoryContext').textContent = `${shown.instrument} / ${shown.versionName}`;
  status.textContent = '比較画像を作成しています...';
  image.classList.add('is-stale');
  setImageActionsDisabled(true);
  try {
    const { file, total } = await createComparisonImage(shown);
    if (requestSeq !== comparisonRequestSeq) return;
    releaseSkillHistoryPreview();
    skillHistoryPreviewFile = file;
    skillHistoryPreviewUrl = URL.createObjectURL(file);
    skillHistoryPreviewSnapshot = { instrument: shown.instrument, total };
    image.src = skillHistoryPreviewUrl;
    status.textContent = '';
    setImageActionsDisabled(false);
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
  showPreviewView(title);
  return renderComparison();
}

async function compareSelectedHistories() {
  if (comparisonSelection.length !== 2) return;
  // 選んだ順番に関係なく、古いほうを前にする。一覧は「現在」、新しい履歴、古い履歴の順。
  const position = id => skillHistoryRows.findIndex(row => row.snapshot_id === id);
  const [newId, oldId] = [...comparisonSelection].sort((a, b) => position(a) - position(b));
  comparison = {
    instrument: skillHistoryInstrument,
    versionName: historyVersionName(oldId),
    oldId,
    newId,
    current: newId === CURRENT_HISTORY_ID ? captureCurrentTarget(skillHistoryInstrument) : null
  };
  await showComparisonView('履歴を比較');
}

// 同期のあと、前回の履歴からスキル値か対象曲が変わった機種だけを保存する。
// 同期そのものは終わっているので、ここで失敗しても例外は投げず、failedで知らせる。
export async function saveSkillHistoryAfterSync(instruments) {
  // 保存中に画面が操作されても、同期直後の内容を使う。
  const targets = instruments.map(captureCurrentTarget).filter(Boolean);
  const result = { saved: [], failed: [], comparisons: [] };
  // GFとDMは互いに関係しないので同時に保存する。結果はいつもGF・DMの順にそろえる。
  const outcomes = await Promise.all(targets.map(async current => {
    try {
      const { latestId, unchanged } = await checkLatestHistory(current);
      if (!unchanged) await saveSkillHistory(current);
      return { current, saved: !unchanged, oldId: latestId };
    } catch (error) {
      console.error('skill history auto save failed:', error);
      return { current, failed: true };
    }
  }));
  for (const { current, saved, failed, oldId } of outcomes) {
    const { instrument } = current;
    if (failed) result.failed.push(instrument);
    if (!saved) continue;
    result.saved.push(instrument);
    // 初めての保存では比べる相手がないので、比較は出さない。
    if (oldId) result.comparisons.push({ instrument, versionName: current.versionName, oldId, current });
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

async function saveSkillHistoryPreview() {
  if (!skillHistoryPreviewFile) return;
  const status = $('skillHistoryPreviewStatus');
  status.textContent = '';
  setImageActionsDisabled(true);
  try {
    status.textContent = await saveGeneratedSkillFile(skillHistoryPreviewFile);
  } catch (error) {
    console.error('skill image save failed:', error);
    status.textContent = '保存できませんでした。下の画像を長押しして保存してください。';
  } finally {
    setImageActionsDisabled(false);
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
    await Promise.all([loadSkillHistory(true), refreshSaveState()]);
    updateComparisonSelection('履歴を削除しました。');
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
      selectSkillHistoryInstrument(button.dataset.skillUnifiedSelection).catch(console.error);
    });
  });

  $('btnCompareSkillHistory').addEventListener('click', () => compareSelectedHistories().catch(console.error));
  $('btnLoadMoreSkillHistory').addEventListener('click', () => loadSkillHistory(false));
  $('btnShareSkillHistory').addEventListener('click', shareSkillHistoryPreview);
  $('btnSaveSkillHistoryImage').addEventListener('click', saveSkillHistoryPreview);
  $('skillHistorySaveHint').classList.toggle('hidden', !isAppleMobile());
  document.querySelectorAll('[data-sync-comparison]').forEach(button => {
    button.addEventListener('click', () => {
      comparison = syncComparisons.find(item => item.instrument === button.dataset.syncComparison);
      renderComparison().catch(console.error);
    });
  });
  $('skillHistoryListView').addEventListener('click', event => {
    const selectButton = event.target.closest('[data-select-skill-history]');
    const actionButton = event.target.closest('[data-current-skill-action]');
    const openButton = event.target.closest('[data-open-skill-history]');
    const deleteButton = event.target.closest('[data-delete-skill-history]');
    if (selectButton) {
      toggleComparisonSelection(selectButton.dataset.selectSkillHistory);
      return;
    }
    if (actionButton) {
      executeUnifiedSkillAction(actionButton.dataset.currentSkillAction).catch(console.error);
      return;
    }
    if (deleteButton) {
      deleteSkillHistory(deleteButton.dataset.deleteSkillHistory).catch(console.error);
      return;
    }
    if (openButton) {
      openSkillHistoryPreview(openButton.dataset.openSkillHistory).catch(console.error);
    }
  });
}
