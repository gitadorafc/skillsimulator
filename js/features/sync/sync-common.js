// 公式サイトとの同期で共通に使う送信先と保存処理。
import { activeVersion, activeVersionId } from '../../core/version-and-instrument.js';
import { supabase } from '../../supabase.js';
import { getGfDefaultOption } from '../settings/display-settings.js';

export const EAMUSEMENT_ORIGIN = 'https://p.eagate.573.jp';
const SKILL_SYNC_CHUNK_SIZE = 50;
const SYNC_RETRY_WAIT_MS = 1000;

export function getEamusementSlug() {
  return activeVersion?.eamusement_slug || 'gitadora_galaxywave_delta';
}

export function getEamusementSyncEntry() {
  return `https://p.eagate.573.jp/game/gfdm/${getEamusementSlug()}/p/playdata/skill.html?gtype=gf&stype=1`;
}

// 公式と曲データの内容が違い、管理者の確認を待つスコアがあるときに、完了のお知らせへ足す文。
export function pendingSyncNotice(pending) {
  return pending
    ? `\n\n保留中: ${pending}件\n公式サイトと曲データの内容が違うため、管理者が確認するまで保留になります。`
    : '';
}

// 1回分を保存する。DBの制限時間を超えたときは半分ずつに分け、通信断のときは少し待ってやり直す。
// どちらも同じ内容をもう一度送るだけなので、途中まで保存されていても二重にならない。
async function saveSyncChunk(chunk, attempt = 1) {
  const { data, error } = await supabase.rpc('sync_skill_records', {
    p_records: chunk,
    p_version_id: activeVersionId,
    p_default_gf_option: getGfDefaultOption()
  });
  if (!error) return [Array.isArray(data) ? data[0] : data];
  if (error.code === '57014' && chunk.length > 10) {
    const middle = Math.ceil(chunk.length / 2);
    return [...await saveSyncChunk(chunk.slice(0, middle)), ...await saveSyncChunk(chunk.slice(middle))];
  }
  // 通信が届かなかったときは、DBのエラー番号が付かない。
  if (!error.code && attempt < 3) {
    await new Promise(resolve => setTimeout(resolve, SYNC_RETRY_WAIT_MS * attempt));
    return saveSyncChunk(chunk, attempt + 1);
  }
  throw error;
}

// 同期データをSKILL_SYNC_CHUNK_SIZE件ずつ保存し、件数を合計して返す。
// 1回の件数が多すぎるとDBの制限時間を超えることがあるため、小分けにして順番に保存する。
// 同じデータを再同期しても既存行は更新されるため、途中失敗後の再実行も安全。
export async function saveSyncRows(rows, { onProgress = null, describeError = null } = {}) {
  const totalCounts = { saved: 0, requested: 0, pending: 0, skipped: 0 };
  for (let offset = 0; offset < rows.length; offset += SKILL_SYNC_CHUNK_SIZE) {
    const chunk = rows.slice(offset, offset + SKILL_SYNC_CHUNK_SIZE);
    const end = offset + chunk.length;
    onProgress?.(offset + 1, end);
    let results;
    try {
      results = await saveSyncChunk(chunk);
    } catch (error) {
      throw describeError ? describeError(error, offset + 1, end) : error;
    }
    for (const result of results) {
      totalCounts.saved += Number(result?.saved_count) || 0;
      totalCounts.requested += Number(result?.requested_count) || 0;
      totalCounts.pending += Number(result?.pending_count) || 0;
      totalCounts.skipped += Number(result?.skipped_count) || 0;
    }
  }
  return totalCounts;
}
