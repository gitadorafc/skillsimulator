import { supabase } from './supabase.js';

export async function listUserSummaries(keyword = '', instrument = 'GF', versionId = null) {
  const { data, error } = await supabase.rpc('list_user_summaries', {
    p_search: String(keyword || '').trim(),
    p_instrument: instrument,
    p_version_id: versionId
  });
  if (error) throw error;
  return data ?? [];
}

export async function getUserSkillTargets(userId, instrument = 'GF', versionId = null) {
  const { data, error } = await supabase.rpc('get_user_skill_targets', {
    p_user_id: userId,
    p_instrument: instrument,
    p_version_id: versionId
  });
  if (error) throw error;
  return data ?? [];
}

// 指定した曲がスキル対象に入っているプレイヤー。
export async function getSkillTargetPlayers(title, instrument = 'GF', versionId = null) {
  const { data, error } = await supabase.rpc('get_skill_target_players', {
    p_title: title,
    p_instrument: instrument,
    p_version_id: versionId
  });
  if (error) throw error;
  return data ?? [];
}

export async function getSongRateComparison(songId) {
  const { data, error } = await supabase.rpc('get_song_rate_comparison', {
    p_song_id: songId
  });
  if (error) throw error;
  return data ?? [];
}

export async function getSongPersonalBestHistory(songId) {
  const { data, error } = await supabase.rpc('get_song_personal_best_history_v2', {
    p_song_id: songId
  });
  if (error) throw error;
  return data?.[0] ?? null;
}

// GF・DMのライバルと、それぞれの合計スキル。
export async function getMyRivals(versionId = null) {
  const { data, error } = await supabase.rpc('get_my_rivals', {
    p_version_id: versionId
  });
  if (error) throw error;
  return data ?? [];
}

export async function removeFavorite(favoriteUserId, instrument = 'GF') {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) throw new Error('ログイン情報を取得できません。');

  const { error } = await supabase
    .from('user_favorites')
    .delete()
    .eq('user_id', userData.user.id)
    .eq('favorite_user_id', favoriteUserId)
    .eq('instrument', instrument);

  if (error) throw error;
}

export async function getSongOptionDistribution(songId) {
  const { data, error } = await supabase.rpc('get_song_option_distribution', {
    p_song_id: songId
  });
  if (error) throw error;
  return data ?? [];
}
