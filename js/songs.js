import { supabase } from './supabase.js';
import { normalizeSongTitle } from './song-title.js';
import { getAdminSongCatalogCached } from './features/songs/song-catalog.js';
import { PARTS, partsForInstrument } from './utils/song-constants.js';

// 曲マスターから、表記ゆれ（空白・波ダッシュ）を吸収して曲名が一致する最初の行を探す。
// 保存済みの正式曲名は変更しない。大文字小文字・全角英数字は区別する。
// Supabaseの標準取得上限は1,000件。曲マスターがそれを超えても
// 後半の曲を新規曲と誤判定しないよう、全ページ照合する。
async function findNormalizedSong(title, part, versionId = null) {
  const normalized = normalizeSongTitle(title);
  if (!normalized || !part || !versionId) return null;

  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase.from('songs')
      .select('id,is_hot,title,part,level,version_id')
      .eq('part', part)
      .eq('version_id', versionId)
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) throw error;

    const match = (data ?? []).find(row => normalizeSongTitle(row.title) === normalized);
    if (match) return match;
    if (!data || data.length < pageSize) return null;
  }
}

// 読み込み済みの曲一覧から、表記ゆれを吸収して曲を探す。part を渡すと、その譜面がある曲だけを探す。
async function findCatalogSong(title, versionId, part = null) {
  if (!versionId) return null;
  const normalized = normalizeSongTitle(title);
  const songs = await getAdminSongCatalogCached(versionId);
  return songs.find(song => normalizeSongTitle(song.title) === normalized
    && (!part || song.levels[part] != null)) ?? null;
}

// 曲データにあるパートの一覧。曲が無いときや、この機種の譜面が1つも無いときは null。
export async function getSongParts(title, instrument, versionId) {
  const normalized = normalizeSongTitle(title);
  if (!normalized || !versionId) return null;
  const { data, error } = await supabase.from('songs')
    .select('part')
    .eq('title', normalized)
    .eq('version_id', versionId);
  if (error) throw error;
  // 完全一致が無いときだけ、曲名の表記ゆれを吸収して探す。
  const found = data?.length
    ? data.map(row => row.part)
    : Object.entries((await findCatalogSong(normalized, versionId))?.levels ?? {})
      .filter(([, level]) => level != null).map(([part]) => part);
  const parts = partsForInstrument(instrument).filter(part => found.includes(part));
  return parts.length ? parts : null;
}

export async function searchSongTitles(keyword = '', instrument = 'GF', versionId = null) {
  const clean = String(keyword || '').trim();
  if (!clean) return [];

  let query = supabase
    .from('songs')
    .select('title,is_hot,part')
    .ilike('title', `%${clean}%`)
    .in('part', partsForInstrument(instrument))
    .eq('version_id', versionId)
    .order('title', { ascending: true })
    .limit(200);

  const { data, error } = await query;
  if (error) throw error;

  // 譜面ごとではなく曲名ごとに1件だけ返す
  const map = new Map();
  for (const row of data ?? []) {
    if (!map.has(row.title)) {
      map.set(row.title, {
        title: row.title,
        is_hot: Boolean(row.is_hot)
      });
    } else if (row.is_hot) {
      map.get(row.title).is_hot = true;
    }
  }

  return Array.from(map.values()).slice(0, 30);
}

export async function getSongByTitleAndPart(title, part, versionId = null) {
  const cleanTitle = normalizeSongTitle(title);
  if (!cleanTitle || !part) return null;

  const findExact = async exactTitle => {
    const { data, error } = await supabase
      .from('songs')
      .select('id,is_hot,title,part,level,version_id')
      .eq('title', exactTitle)
      .eq('part', part)
      .eq('version_id', versionId)
      .maybeSingle();
    if (error) throw error;
    return data;
  };

  // まず完全一致。見つからないときだけ、曲名の表記ゆれを吸収して再照合する。
  const exact = await findExact(cleanTitle);
  if (exact) return exact;
  const song = await findCatalogSong(cleanTitle, versionId, part);
  return song && song.title !== cleanTitle ? findExact(song.title) : null;
}

export async function requestSongMaster({ title, part, proposedLevel, versionId }) {
  const cleanTitle = normalizeSongTitle(title);
  const numericLevel = Number(proposedLevel);

  if (!cleanTitle) throw new Error('曲名を入力してください。');
  if (!PARTS.includes(part)) throw new Error('Partを選択してください。');
  if (!Number.isFinite(numericLevel) || numericLevel <= 0 || numericLevel > 9.99) {
    throw new Error('難易度は0.01～9.99の範囲で入力してください。');
  }

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) throw new Error('ログイン情報を取得できません。');

  // 申請作成直前にもマスターを再確認。
  // 手動登録側で取りこぼしても、既存譜面があれば新規申請を作らない。
  const existingSong = await findNormalizedSong(cleanTitle, part, versionId);
  if (existingSong) {
    return {
      existing_song_id: existingSong.id,
      title: existingSong.title,
      part: existingSong.part,
      level: existingSong.level,
      is_hot: Boolean(existingSong.is_hot)
    };
  }

  // 同じ曲の別パートが既にある場合は、マスター側の正式表記を申請に使用。
  const canonicalTitle = (await findCatalogSong(cleanTitle, versionId))?.title;

  const payload = {
    requester_id: userData.user.id,
    title: canonicalTitle || cleanTitle,
    part,
    version_id: versionId,
    proposed_level: Math.floor((numericLevel + Number.EPSILON) * 100) / 100
  };

  if (!payload.version_id) {
    throw new Error('バージョン情報を取得できませんでした。ページを再読み込みして再度お試しください。');
  }

  const { data, error } = await supabase
    .from('song_requests')
    .insert(payload)
    .select('id,title,part,proposed_level,status')
    .single();

  if (!error) return data;

  if (error.code === '23505') {
    const { data: existing, error: findError } = await supabase
      .from('song_requests')
      .select('id,title,part,proposed_level,status')
      .eq('requester_id', userData.user.id)
      .eq('title', payload.title)
      .eq('part', part)
      .eq('version_id', versionId)
      .eq('status', 'pending')
      .maybeSingle();

    if (findError) throw findError;
    if (existing) return existing;
  }

  throw error;
}


export async function requestSongLevelCorrection({ songId, proposedLevel, versionId = null }) {
  const numericLevel = Number(proposedLevel);
  if (!songId) throw new Error('対象譜面を取得できません。');
  if (!Number.isFinite(numericLevel) || numericLevel <= 0 || numericLevel > 9.99) {
    throw new Error('難易度は0.01～9.99の範囲で入力してください。');
  }

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) throw new Error('ログイン情報を取得できません。');

  const { data: song, error: songError } = await supabase
    .from('songs')
    .select('id,title,part,level,version_id')
    .eq('id', songId)
    .single();
  if (songError) throw songError;

  const payload = {
    requester_id: userData.user.id,
    title: song.title,
    part: song.part,
    version_id: song.version_id || versionId,
    proposed_level: Math.floor((numericLevel + Number.EPSILON) * 100) / 100,
    request_type: 'level_correction',
    current_song_id: song.id
  };

  const { data, error } = await supabase
    .from('song_requests')
    .insert(payload)
    .select('id,title,part,version_id,proposed_level,status,request_type,current_song_id')
    .single();

  if (!error) return data;

  if (error.code === '23505') {
    throw new Error('この譜面の難易度修正依頼は既に送信されています。');
  }
  throw error;
}
