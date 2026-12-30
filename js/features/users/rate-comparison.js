// 曲の詳細・達成率の比較画面。
import { $, escapeHtml } from '../../utils/dom.js';
import { showSiteDialog } from '../../core/dialogs.js';
import { appState } from '../../core/state.js';
import { activeInstrument, activeVersionId } from '../../core/version-and-instrument.js';
import { createCommentHistory } from '../../comment-history.js';
import {
  renderOptionSummary,
  renderOptionSummaryNote,
  renderPersonalBest,
  renderPersonalBestNote,
  renderRateComparisonLoading,
  renderRateComparisonRows
} from '../../score-detail-renderer.js';
import { getSongOptionDistribution, getSongPersonalBestHistory, getSongRateComparison } from '../../users.js';
import { openScoreModal } from '../records/score-form.js';
import { getRivalCount } from './rivals.js';

let rateComparisonEditScoreId = null;
let rateComparisonRequestSeq = 0;
const commentHistory = createCommentHistory($('rateCommentHistory'), $('rateScoreHistory'));

// The score detail editor is available only for the logged-in user's own record.
function resolveAdminComparisonScoreId({songId, part, editScoreId, scores}) {
  const ownScores = Array.isArray(scores) ? scores : [];
  const requested = editScoreId && ownScores.find(row => String(row.score_id) === String(editScoreId));
  if (requested) return String(requested.score_id);
  const own = ownScores.find(row => String(row.song_id) === String(songId) && String(row.part) === String(part));
  return own ? String(own.score_id) : null;
}

// 読み込み中に置いておく行数。自分とライバルの人数で、ライバルを未取得のときは前に開いた曲の行数を使う。
const rowCountKey = () => `gitadora_rate_rows_${activeInstrument}`;
const expectedRowCount = () => {
  const rivals = getRivalCount(activeInstrument);
  return rivals === null ? Number(localStorage.getItem(rowCountKey())) || 4 : rivals + 1;
};
const rememberRowCount = count => {
  if (count > (Number(localStorage.getItem(rowCountKey())) || 0)) localStorage.setItem(rowCountKey(), count);
};

// 読み込み中の表示で決まった高さのまま使い、データが届いても画面の大きさと位置を変えない。
function openAtFixedHeight() {
  const mask = $('rateCompareMask');
  const dialog = mask.querySelector('.rate-compare-dialog');
  dialog.style.height = '';
  mask.style.display = 'flex';
  mask.querySelector('.rate-compare-scroll').scrollTop = 0;
  dialog.style.height = getComputedStyle(dialog).height;
}

export async function openRateComparison(songId, title, part, editScoreId = null) {
  const requestSeq = ++rateComparisonRequestSeq;
  const candidateEditScoreId = resolveAdminComparisonScoreId({songId, part, editScoreId, scores: appState.scores});
  rateComparisonEditScoreId = candidateEditScoreId && appState.scores.some(row => String(row.score_id) === String(candidateEditScoreId))
    ? String(candidateEditScoreId)
    : null;
  $('rateCompareTitle').textContent = `${title} / ${part}`;
  $('rateCompareEditArea')?.classList.toggle('hidden', !rateComparisonEditScoreId);
  $('btnEditRateCompare')?.classList.toggle('hidden', !rateComparisonEditScoreId);
  void commentHistory.open(songId, activeVersionId);
  $('ratePersonalBest').innerHTML = renderPersonalBestNote('…');
  $('rateOptionSummary').innerHTML = renderOptionSummaryNote('…');
  $('rateCompareBody').innerHTML = renderRateComparisonLoading(expectedRowCount());
  openAtFixedHeight();

  try {
    // Rate比較は自分+自分が登録したライバルのみ。
    // オプション割合はライバル登録に関係なく全ユーザーを集計。
    const [rows, optionRows, personalBest] = await Promise.all([
      getSongRateComparison(songId),
      getSongOptionDistribution(songId),
      getSongPersonalBestHistory(songId)
    ]);

    if (requestSeq !== rateComparisonRequestSeq) return;

    $('ratePersonalBest').innerHTML = renderPersonalBest(personalBest, part);
    $('rateOptionSummary').innerHTML = renderOptionSummary(optionRows, part);
    $('rateCompareBody').innerHTML = renderRateComparisonRows(rows);
    rememberRowCount(rows?.length ?? 0);
  } catch (e) {
    if (requestSeq !== rateComparisonRequestSeq) return;
    $('ratePersonalBest').innerHTML = renderPersonalBestNote('—');
    $('rateOptionSummary').innerHTML = renderOptionSummaryNote('—');
    $('rateCompareBody').innerHTML = `<div class="empty-state">比較データの取得に失敗しました: ${escapeHtml(e.message)}</div>`;
  }
}

export function closeRateComparison() {
  rateComparisonRequestSeq++;
  commentHistory.reset();
  $('rateCompareMask').style.display = 'none';
  rateComparisonEditScoreId = null;
  $('rateCompareEditArea')?.classList.add('hidden');
  $('btnEditRateCompare')?.classList.add('hidden');
}

export function bindRateComparisonEvents() {
  $('btnCloseRateCompare').addEventListener('click', closeRateComparison);
  $('btnEditRateCompare')?.addEventListener('click', async () => {
    const score = appState.scores.find(row => String(row.score_id) === String(rateComparisonEditScoreId));
    if (!score) {
      await showSiteDialog('編集する登録データを取得できませんでした。', 'エラー');
      return;
    }

    closeRateComparison();
    openScoreModal(score);
  });
  $('rateCompareMask').addEventListener('click', e => {
    if (e.target === $('rateCompareMask')) closeRateComparison();
  });
}
