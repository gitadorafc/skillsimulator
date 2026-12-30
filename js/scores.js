import { compareSkillRows } from './skill-targets.js';
import { supabase, getSessionUserWithRetry } from './supabase.js';

export function calcSkill(level, achievementRate) {
  const value = Number(level) * 20 * Number(achievementRate) / 100;
  return Math.floor((value + Number.EPSILON) * 100) / 100;
}

export const formatLevel = value => Number(value).toFixed(2);
export const formatRate = value => Number(value).toFixed(2);
export const formatSkill = value => Number(value).toFixed(2);

export async function getMyScores(versionId = null) {
  await getSessionUserWithRetry();

  // 大量のsong_idを.in()でURLへ並べると、理論値アカウントのような
  // 数千件の登録でURL長上限を超える。結合済みVIEWをページ取得する。
  const pageSize = 1000;
  const rows = [];
  let from = 0;

  while (true) {
    let query = supabase
      .from('my_score_details')
      .select('score_id,user_id,song_id,song_request_id,is_hot,title,part,level,achievement_rate,fc,play_option,skill,pending_master,request_status,created_at,updated_at,version_id,official_order')
      .order('updated_at', { ascending: false })
      .range(from, from + pageSize - 1);

    if (versionId) query = query.eq('version_id', versionId);

    const { data, error } = await query;
    if (error) throw error;

    const page = data ?? [];
    rows.push(...page);

    if (page.length < pageSize) break;
    from += pageSize;
  }

  const result = [];

  for (const row of rows) {
    const level = Number(row.level);
    const rate = Number(row.achievement_rate);

    if (!Number.isFinite(level) || !Number.isFinite(rate)) continue;

    result.push({
      score_id: row.score_id,
      user_id: row.user_id,
      song_id: row.song_id,
      song_request_id: row.song_request_id,
      is_hot: Boolean(row.is_hot),
      title: row.title ?? '',
      part: row.part ?? '',
      level,
      achievement_rate: rate,
      fc: row.fc,
      play_option: row.play_option,
      skill: Number.isFinite(Number(row.skill)) ? Number(row.skill) : calcSkill(level, rate),
      pending_master: Boolean(row.pending_master),
      request_status: row.request_status ?? null,
      created_at: row.created_at,
      updated_at: row.updated_at,
      official_order: row.official_order == null ? null : Number(row.official_order),
      version_id: row.version_id ?? null
    });
  }

  return result.sort(compareSkillRows);
}

export async function saveScore({
  scoreId,
  songId = null,
  requestId = null,
  achievementRate,
  fc = '',
  playOption = 'NORMAL',
  keepChart = false
}) {
  const rate = Number(achievementRate);

  if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
    throw new Error('達成率は0.00〜100.00の範囲で入力してください。');
  }

  if (!keepChart && !songId && !requestId) {
    throw new Error('曲マスターまたは登録依頼が必要です。');
  }

  if (songId && requestId) {
    throw new Error('曲マスターと登録依頼を同時には指定できません。');
  }

  const payload = {
    // 保留中のスコアの編集では、どの譜面のスコアかを変えない。開いている間に承認されても元へ戻さないため。
    ...(keepChart ? {} : { song_id: songId, song_request_id: requestId }),
    // 達成率は小数第2位までを保持する。浮動小数点誤差による0.01%の切り捨てを防ぐ。
    achievement_rate: Math.floor(rate * 100 + 1e-9) / 100,
    fc: fc || null,
    play_option: playOption || 'NORMAL'
  };

  const sessionUser = await getSessionUserWithRetry();

  // 同じ譜面がすでに登録済みなら上書きせず、既存レコードを残してエラーを表示する。
  // DBに (user_id, song_request_id) のUNIQUE制約が無い環境でも保存できるよう、
  // upsert(onConflict) は使わず、既存確認 → update / insert を明示的に行う。
  if (songId) await assertChartNotRegistered(sessionUser.id, scoreId, 'song_id', songId, 'songs');
  if (requestId) await assertChartNotRegistered(sessionUser.id, scoreId, 'song_request_id', requestId, 'song_requests');

  const query = scoreId
    ? supabase.from('user_scores').update(payload).eq('id', scoreId)
    : supabase.from('user_scores').insert({ user_id: sessionUser.id, ...payload });
  const { data, error } = await query.select('id').maybeSingle();

  if (error) throw error;
  if (!data) throw new Error('この登録は承認されたか、削除されています。画面を更新してください。');
  return data.id;
}

// 編集中のレコード（scoreId）以外に同じ譜面の登録があればエラーにする。
async function assertChartNotRegistered(userId, scoreId, column, chartId, chartTable) {
  const { data: existingRows, error: existingError } = await supabase
    .from('user_scores')
    .select('id')
    .eq('user_id', userId)
    .eq(column, chartId)
    .limit(2);
  if (existingError) throw existingError;
  if (!(existingRows ?? []).some(row => row.id !== scoreId)) return;

  const { data: chart, error: chartError } = await supabase
    .from(chartTable)
    .select('part')
    .eq('id', chartId)
    .single();
  if (chartError) throw chartError;
  throw new Error(`この曲の${chart?.part || '選択したパート'}は既に登録されています`);
}

export async function deleteScore(scoreId) {
  const { error } = await supabase
    .from('user_scores')
    .delete()
    .eq('id', scoreId);

  if (error) throw error;
}
