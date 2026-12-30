// 曲の詳細・達成率の比較画面。
import { $, escapeHtml } from '../../utils/dom.js';
import { showSiteDialog } from '../../core/dialogs.js';
import { appState } from '../../core/state.js';
import { activeVersionId } from '../../core/version-and-instrument.js';
import { createCommentHistory } from '../../comment-history.js';
import { renderOptionSummary, renderPersonalBest, renderRateComparisonRows } from '../../score-detail-renderer.js';
import { getSongOptionDistribution, getSongPersonalBestHistory, getSongRateComparison } from '../../users.js';
import { openScoreModal } from '../records/score-form.js';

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
  $('ratePersonalBest').classList.add('hidden');
  $('ratePersonalBest').innerHTML = '';
  $('rateOptionSummary').innerHTML =
    '<div class="option-share-title">オプション利用割合を読み込み中...</div>';
  $('rateCompareBody').innerHTML = '<div class="empty-state">読み込み中...</div>';
  $('rateCompareMask').style.display = 'flex';

  try {
    // Rate比較は自分+自分が登録したライバルのみ。
    // オプション割合はライバル登録に関係なく全ユーザーを集計。
    const [rows, optionRows, personalBest] = await Promise.all([
      getSongRateComparison(songId),
      getSongOptionDistribution(songId),
      getSongPersonalBestHistory(songId)
    ]);

    if (requestSeq !== rateComparisonRequestSeq) return;

    const personalBestMarkup = renderPersonalBest(personalBest, part);
    if (personalBestMarkup) {
      $('ratePersonalBest').classList.remove('hidden');
      $('ratePersonalBest').innerHTML = personalBestMarkup;
    } else {
      $('ratePersonalBest').classList.add('hidden');
      $('ratePersonalBest').innerHTML = '';
    }

    $('rateOptionSummary').innerHTML = renderOptionSummary(optionRows, part);
    $('rateCompareBody').innerHTML = renderRateComparisonRows(rows);
  } catch (e) {
    if (requestSeq !== rateComparisonRequestSeq) return;
    $('rateOptionSummary').innerHTML = '';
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
