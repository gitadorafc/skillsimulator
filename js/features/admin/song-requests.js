// 管理画面の登録依頼と、公式サイト同期で見つかった違いの承認・却下。
import { $ } from '../../utils/dom.js';
import { PARTS } from '../../utils/song-constants.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { renderAdminRequestList } from '../../admin-renderer.js';
import { approveSongRequest, getPendingSongRequests, rejectSongRequest } from '../../admin.js';
import { formatLevel } from '../../scores.js';
import { normalizeSongTitle } from '../../song-title.js';
import { loadAdminBody, setAdminTabCount } from './admin-body.js';
import { guessInitialGroup, moveSong } from './song-order.js';
import { openSongPosition } from './song-position.js';

let adminRequests = [];
let adminRequestSearchTimer = null;

export async function loadAdminRequests({ quiet = false } = {}) {
  await loadAdminBody(async () => {
    const keyword = $('adminRequestSearch').value;
    adminRequests = await getPendingSongRequests(keyword);
    if (!keyword.trim()) setAdminTabCount('requests', adminRequests.length);

    return renderAdminRequestList({ requests: adminRequests, parts: PARTS, formatLevel });
  }, { quiet });
}

// 承認すると曲データへ反映し、保留中だった全員のスコアを正式に表示する。
function approvalQuestion(req, { title, part, level, isHot }) {
  if (req.kind === 'new') {
    const changes = [];
    if (title !== req.title) changes.push(`曲名を「${req.title}」から「${title}」へ`);
    if (part !== req.part) changes.push(`パートを「${req.part}」から「${part}」へ`);
    const category = isHot ? 'HOT曲' : 'OTHER';
    return changes.length
      ? `${changes.join('、')}修正して、${category}として承認しますか？`
      : `この登録依頼を${category}として承認しますか？`;
  }
  const changes = [];
  if (req.kind === 'level') changes.push(`${req.part}の難易度を${formatLevel(level)}`);
  if (isHot !== null) changes.push(`曲全体を${isHot ? 'HOT' : 'OTHER'}`);
  return `「${req.title}」の${changes.join('、')}にして、保留中のスコアを正式に登録しますか？`;
}

// 「承認」と「HOTで承認」の共通処理。
async function approveAdminRequest(requestId, asHot) {
  try {
    const req = adminRequests.find(r => r.id === requestId);
    if (!req) return;
    const hotChoice = $(`requestHot_${requestId}`)?.value;
    const values = {
      title: ($(`requestTitle_${requestId}`)?.value ?? req.title).trim(),
      part: $(`requestPart_${requestId}`)?.value ?? req.part,
      level: Number($(`requestLevel_${requestId}`)?.value ?? req.levels[0].level),
      isHot: req.kind === 'new' ? asHot : (hotChoice ? hotChoice === 'true' : null)
    };
    if (!values.title) throw new Error('承認する曲名を入力してください。');
    if (!PARTS.includes(values.part)) throw new Error('承認するパートを選択してください。');
    if (!Number.isFinite(values.level) || values.level <= 0 || values.level > 9.99) {
      throw new Error('難易度は0.01～9.99の範囲で入力してください。');
    }
    if (!await showSiteConfirm(approvalQuestion(req, values), asHot ? 'HOT承認' : '承認', '承認する')) return;

    await approveSongRequest(requestId, values);
    await loadAdminRequests({ quiet: true });
  } catch (e) {
    await showSiteDialog(`${asHot ? 'HOT承認' : '承認'}に失敗しました: ` + e.message, 'エラー');
  }
}

async function rejectAdminRequest(requestId) {
  const req = adminRequests.find(r => r.id === requestId);
  if (!req) return;
  const question = req.kind === 'new'
    ? 'この登録依頼を却下しますか？\n依頼と一緒に保存されたスコアも消えます。'
    : '曲データを変えずに却下しますか？\n保留中のスコアは今の曲データで登録され、同じ違いは今後知らせません。';
  if (!await showSiteConfirm(question, '却下', '却下する')) return;
  try {
    await rejectSongRequest(requestId);
    await loadAdminRequests({ quiet: true });
  } catch (e) {
    await showSiteDialog('却下に失敗しました: ' + e.message, 'エラー');
  }
}

// 登録依頼の「承認」「HOTで承認」「却下」。
async function handleRequestClick(e) {
  const adminApproveRequest = e.target.closest('[data-admin-approve-request]');
  const adminHotRequest = e.target.closest('[data-admin-hot-request]');
  const adminRejectRequest = e.target.closest('[data-admin-reject-request]');

  if (adminApproveRequest) {
    await approveAdminRequest(adminApproveRequest.dataset.adminApproveRequest, false);
  }

  if (adminHotRequest) {
    await approveAdminRequest(adminHotRequest.dataset.adminHotRequest, true);
  }

  if (adminRejectRequest) await rejectAdminRequest(adminRejectRequest.dataset.adminRejectRequest);
}

export function bindAdminSongRequestsEvents() {
  $('adminRequestSearch').addEventListener('input', () => {
    clearTimeout(adminRequestSearchTimer);
    adminRequestSearchTimer = setTimeout(() => loadAdminRequests(), 250);
  });

  document.addEventListener('click', handleRequestClick);
}
