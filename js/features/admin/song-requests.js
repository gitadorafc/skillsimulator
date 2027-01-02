// 管理画面の登録依頼と、公式サイト同期で見つかった違いの承認・却下。
import { matchesSearch } from '../../utils/search-key.js';
import { $ } from '../../utils/dom.js';
import { PARTS } from '../../utils/song-constants.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { renderAdminRequestList } from '../../admin-renderer.js';
import {
  approveNewSong, approveSongDifference, getPendingSongRequests, rejectSongRequest
} from '../../admin.js';
import { formatLevel } from '../../scores.js';
import { supabase } from '../../supabase.js';
import { loadAdminBody, setAdminTabCount } from './admin-body.js';
import { guessInitialGroup, moveSong } from './song-order.js';
import { openSongPosition } from './song-position.js';

let adminRequests = [];
let adminRequestSearchTimer = null;

export async function loadAdminRequests({ quiet = false } = {}) {
  await loadAdminBody(async () => {
    const keyword = $('adminRequestSearch').value;
    const allRequests = await getPendingSongRequests();
    adminRequests = allRequests.filter(request => matchesSearch(request.title, keyword));
    if (!keyword.trim()) setAdminTabCount('requests', adminRequests.length);

    return renderAdminRequestList({ requests: adminRequests, parts: PARTS, formatLevel });
  }, { quiet });
}

function readLevel(input) {
  const level = Math.round((Number(input.value) + Number.EPSILON) * 100) / 100;
  if (!Number.isFinite(level) || level <= 0 || level > 9.99) {
    throw new Error('難易度は0.01～9.99の範囲で入力してください。');
  }
  return level;
}

function checkedChartRows(card) {
  const rows = [...card.querySelectorAll('[data-request-chart]')]
    .filter(row => row.querySelector('[data-chart-checked]').checked);
  if (!rows.length) throw new Error('譜面を1つ以上選んでください。');
  return rows;
}

function readHotChoice(requestId) {
  const choice = $(`requestHot_${requestId}`)?.value;
  return choice ? choice === 'true' : null;
}

// 承認で増えた譜面の位置を決める。同じ曲の別パートに位置があればそれに合わせ、無ければ選んでもらう。
async function placeApprovedSong(songId) {
  const { data: song, error: songError } = await supabase
    .from('songs')
    .select('title,version_id')
    .eq('id', songId)
    .single();
  if (songError) throw songError;
  const { title, version_id: versionId } = song;
  const { data, error } = await supabase
    .from('songs')
    .select('id,initial_group,official_order')
    .eq('version_id', versionId)
    .eq('title', title);
  if (error) throw error;
  const isPlaced = row => row.initial_group && row.official_order != null;
  const missing = (data ?? []).filter(row => !isPlaced(row));
  if (!missing.length) return;

  const placed = data.find(isPlaced);
  if (placed) {
    const { error: copyError } = await supabase
      .from('songs')
      .update({ initial_group: placed.initial_group, official_order: placed.official_order })
      .in('id', missing.map(row => row.id));
    if (copyError) throw copyError;
    return;
  }
  const placement = await openSongPosition({ title, initialGroup: guessInitialGroup(title), versionId });
  if (placement) await moveSong(versionId, title, placement);
}

// 以下の処理は、一覧の読み直しが必要なときに true を返す。
// 承認すると曲データへ反映し、保留中だった全員のスコアを正式に表示する。
async function approveNewSongRequest(req, button) {
  const title = $(`requestTitle_${req.id}`).value.trim();
  if (!title) throw new Error('承認する曲名を入力してください。');
  const charts = checkedChartRows(button.closest('[data-admin-request]')).map(row => ({
    part: row.dataset.requestChart,
    to_part: row.querySelector('[data-chart-part]').value,
    level: readLevel(row.querySelector('[data-chart-level]'))
  }));
  if (new Set(charts.map(chart => chart.to_part)).size < charts.length) {
    throw new Error('同じパートが重なっています。');
  }
  const isHot = button.dataset.hot ? button.dataset.hot === 'true' : readHotChoice(req.id);
  const category = isHot === null ? '' : `${isHot ? 'HOT' : 'OTHER'}の曲として、`;
  const chartText = charts.map(chart => `${chart.to_part} ${formatLevel(chart.level)}`).join('、');
  if (!await showSiteConfirm(`「${title}」を${category}次の譜面で登録しますか？\n${chartText}`, '承認', '承認する')) return false;
  const songId = await approveNewSong(req.id, { title, charts, isHot });
  await loadAdminRequests({ quiet: true });
  await placeApprovedSong(songId).catch(error => showSiteDialog(
    `承認は完了しましたが、並べる位置を保存できませんでした: ${error.message}\n曲マスターから設定してください。`, 'エラー'));
  return false;
}

async function approveDifferenceRequest(req) {
  const levelInput = $(`requestLevel_${req.id}`);
  const level = levelInput ? readLevel(levelInput) : req.levels[0].level;
  const isHot = readHotChoice(req.id);
  const changes = [];
  if (req.kind === 'level') changes.push(`${req.part}の難易度を${formatLevel(level)}`);
  if (isHot !== null) changes.push(`曲全体を${isHot ? 'HOT' : 'OTHER'}`);
  const question = `「${req.title}」の${changes.join('、')}にして、保留中のスコアを正式に登録しますか？`;
  if (!await showSiteConfirm(question, '承認', '承認する')) return false;
  await approveSongDifference(req.id, { level, isHot });
  return true;
}

async function rejectRequest(req, button) {
  let parts = null;
  let question = '曲データを変えずに却下しますか？\n保留中のスコアは今の曲データで登録され、同じ違いは今後知らせません。';
  if (req.kind === 'new') {
    parts = checkedChartRows(button.closest('[data-admin-request]')).map(row => row.dataset.requestChart);
    question = `「${req.title}」の${parts.join('、')}の依頼を却下しますか？\n依頼と一緒に保存されたスコアも消えます。`;
  }
  if (!await showSiteConfirm(question, '却下', '却下する')) return false;
  await rejectSongRequest(req.id, parts);
  return true;
}

async function handleRequestClick(e) {
  const titleButton = e.target.closest('[data-admin-request-title]');
  if (titleButton) {
    titleButton.closest('[data-admin-request]').querySelector('[id^="requestTitle_"]').value = titleButton.dataset.adminRequestTitle;
    return;
  }

  const button = e.target.closest('[data-admin-approve-request], [data-admin-reject-request]');
  if (!button) return;
  const approving = button.hasAttribute('data-admin-approve-request');
  const requestId = approving ? button.dataset.adminApproveRequest : button.dataset.adminRejectRequest;
  const req = adminRequests.find(request => request.id === requestId);
  if (!req) return;
  try {
    const handle = !approving ? rejectRequest : req.kind === 'new' ? approveNewSongRequest : approveDifferenceRequest;
    if (await handle(req, button)) await loadAdminRequests({ quiet: true });
  } catch (error) {
    await showSiteDialog(`${approving ? '承認' : '却下'}に失敗しました: ${error.message}`, 'エラー');
  }
}

export function bindAdminSongRequestsEvents() {
  $('adminRequestSearch').addEventListener('input', () => {
    clearTimeout(adminRequestSearchTimer);
    adminRequestSearchTimer = setTimeout(() => loadAdminRequests(), 250);
  });

  document.addEventListener('click', handleRequestClick);
}
