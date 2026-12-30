// 管理画面の登録依頼の承認・却下。
import { $ } from '../../utils/dom.js';
import { PARTS } from '../../utils/song-constants.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { renderAdminRequestList } from '../../admin-renderer.js';
import { approveSongRequest, getPendingSongRequests, rejectSongRequest } from '../../admin.js';
import { formatLevel } from '../../scores.js';
import { normalizeSongTitle } from '../../song-title.js';
import { supabase } from '../../supabase.js';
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

    const corrections = adminRequests.filter(req => req.request_type === 'level_correction' && req.current_song_id);
    if (corrections.length) {
      const { data } = await supabase
        .from('songs')
        .select('id,level')
        .in('id', [...new Set(corrections.map(req => req.current_song_id))]);
      const levels = new Map((data ?? []).map(song => [song.id, song.level]));
      for (const req of corrections) req.current_level = levels.get(req.current_song_id) ?? null;
    }
    return renderAdminRequestList({ requests: adminRequests, parts: PARTS, formatLevel });
  }, { quiet });
}

async function approveEditedNewSongRequest(requestId, req, title, part, level, isHot) {
  const partChanged = part !== req.part;

  if (partChanged) {
    const { data, error } = await supabase
      .from('song_requests')
      .update({ part })
      .eq('id', requestId)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('対象の登録依頼が見つかりません。');
  }

  try {
    const { error } = await supabase.rpc('approve_song_request_with_title', {
      p_request_id: requestId,
      p_title: title,
      p_level: level,
      p_is_hot: isHot
    });
    if (error) throw error;
  } catch (error) {
    if (partChanged) {
      await supabase
        .from('song_requests')
        .update({ part: req.part })
        .eq('id', requestId)
        .eq('status', 'pending');
    }
    throw error;
  }
}

// 承認で増えた譜面の位置を決める。同じ曲の別パートに位置があればそれに合わせ、無ければ選んでもらう。
async function placeApprovedSong(rawTitle, versionId) {
  const title = normalizeSongTitle(rawTitle);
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

// 「承認」と「HOTで承認」の共通処理。
async function approveAdminRequest(requestId, isHot) {
  try {
    const req = adminRequests.find(r => r.id === requestId);
    const isLevelCorrection = req?.request_type === 'level_correction';
    const level = $(`requestLevel_${requestId}`).value;
    const title = isLevelCorrection
      ? req.title
      : ($(`requestTitle_${requestId}`)?.value || '').trim();
    const part = isLevelCorrection
      ? req.part
      : ($(`requestPart_${requestId}`)?.value || '');

    const numericLevel = Number(level);
    if (!title) throw new Error('承認する曲名を入力してください。');
    if (!PARTS.includes(part)) throw new Error('承認するパートを選択してください。');
    if (!Number.isFinite(numericLevel) || numericLevel <= 0 || numericLevel > 9.99) {
      throw new Error('難易度は0.01～9.99の範囲で入力してください。');
    }

    const changes = [];
    if (req && title !== req.title) changes.push(`曲名を「${req.title}」から「${title}」へ`);
    if (req && part !== req.part) changes.push(`パートを「${req.part}」から「${part}」へ`);
    const category = isHot ? 'HOT曲' : 'OTHER';
    const confirmText = changes.length
      ? `${changes.join('、')}修正して、${category}として承認しますか？`
      : `この登録依頼を${category}として承認しますか？`;
    if (!await showSiteConfirm(confirmText, isHot ? 'HOT承認' : '登録依頼の承認', '承認する')) return;

    if (isLevelCorrection) {
      await approveSongRequest(requestId, level, isHot);
    } else {
      await approveEditedNewSongRequest(requestId, req, title, part, numericLevel, isHot);
    }
    await loadAdminRequests({ quiet: true });
    if (!isLevelCorrection) {
      await placeApprovedSong(title, req.version_id).catch(error => showSiteDialog(
        `承認は完了しましたが、並べる位置を保存できませんでした: ${error.message}\n曲マスターの「位置」から設定してください。`, 'エラー'));
    }
  } catch (e) {
    await showSiteDialog(`${isHot ? 'HOT承認' : '承認'}に失敗しました: ` + e.message, 'エラー');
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

  if (adminRejectRequest) {
    if (!await showSiteConfirm('この登録依頼を却下しますか？', '登録依頼の却下', '却下する')) return;
    try {
      await rejectSongRequest(adminRejectRequest.dataset.adminRejectRequest);
      await loadAdminRequests({ quiet: true });
    } catch (e) {
      await showSiteDialog('却下に失敗しました: ' + e.message, 'エラー');
    }
  }
}

export function bindAdminSongRequestsEvents() {
  $('adminRequestSearch').addEventListener('input', () => {
    clearTimeout(adminRequestSearchTimer);
    adminRequestSearchTimer = setTimeout(() => loadAdminRequests(), 250);
  });

  document.addEventListener('click', handleRequestClick);
}
