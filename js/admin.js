import { supabase } from './supabase.js';
import { normalizeSongTitle } from './song-title.js';
import { listBoardUserStates } from './admin-board.js';

export async function isAdmin() {
  const { data, error } = await supabase.rpc('is_admin');
  if (error) throw error;
  return data === true;
}

export async function getAdminSongMasterPage(
  keyword = '',
  page = 0,
  pageSize = 100,
  versionId = null,
  typeFilter = '',
  imageFilter = '',
  initialFilter = ''
) {
  const selectedInitial = String(initialFilter || '').trim();
  // Existing DB RPC has no exact initial-group argument. For this admin-only
  // filter, fetch the filtered catalog in 200-row batches before paginating.
  // This keeps counts and pages exact without changing the database function.
  if (selectedInitial) {
    const requestedPage = Math.max(0, Number(page) || 0);
    const requestedSize = Math.min(200, Math.max(25, Number(pageSize) || 100));
    const fetchSize = 200;
    const firstPage = await getAdminSongMasterPage(
      keyword, 0, fetchSize, versionId, typeFilter, imageFilter
    );
    const catalogRows = [...firstPage.rows];
    const pageCount = Math.ceil(firstPage.total / fetchSize);
    // Bound parallel calls to avoid excessive database connections.
    for (let start = 1; start < pageCount; start += 4) {
      const pages = await Promise.all(
        Array.from({ length: Math.min(4, pageCount - start) }, (_, index) =>
          getAdminSongMasterPage(
            keyword, start + index, fetchSize, versionId, typeFilter, imageFilter
          )
        )
      );
      for (const result of pages) catalogRows.push(...result.rows);
    }
    const matches = catalogRows.filter(row => row.initial_group === selectedInitial);
    return {
      rows: matches.slice(requestedPage * requestedSize, (requestedPage + 1) * requestedSize),
      total: matches.length,
      page: requestedPage,
      pageSize: requestedSize
    };
  }

  const safePage = Math.max(0, Number(page) || 0);
  const safeSize = Math.min(200, Math.max(25, Number(pageSize) || 100));

  const { data, error } = await supabase.rpc('admin_list_song_master_jackets', {
    p_search: String(keyword || '').trim(),
    p_limit: safeSize,
    p_offset: safePage * safeSize,
    p_version_id: versionId,
    p_type_filter: String(typeFilter || '').trim().toUpperCase(),
    p_image_filter: String(imageFilter || '').trim().toUpperCase()
  });

  if (error) throw error;

  const rows = (data ?? []).map(row => ({
    title: row.title,
    initial_group: row.initial_group || '',
    official_order: row.official_order == null ? null : Number(row.official_order),
    is_hot: Boolean(row.is_hot),
    levels: row.levels ?? {},
    jacket_image_url: row.jacket_image_url || '',
    jacket_storage_path: row.jacket_storage_path || '',
    total_count: Number(row.total_count) || 0
  }));

  return {
    rows,
    total: rows[0]?.total_count ?? 0,
    page: safePage,
    pageSize: safeSize
  };
}

export async function getAdminSongPickerChoices(versionId, instrument = 'GF') {
  const all = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.rpc('list_song_picker_ordered', {
      p_version_id: versionId,
      p_instrument: instrument === 'DM' ? 'DM' : 'GF',
      p_limit: pageSize,
      p_offset: offset
    });
    if (error) throw error;
    all.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }

  return all.map(row => ({
    title: row.title,
    initialGroup: row.initial_group || '',
    officialOrder: row.official_order == null ? null : Number(row.official_order),
    isHot: Boolean(row.is_hot)
  }));
}

export async function createGameVersion({
  code,
  name,
  eamusementSlug,
  makeCurrent = true
}) {
  const cleanCode = String(code || '').trim().toUpperCase();
  const cleanName = String(name || '').trim();
  const cleanSlug = String(eamusementSlug || '').trim().toLowerCase();

  if (!/^[A-Z0-9_]+$/.test(cleanCode)) {
    throw new Error('バージョンコードは半角英大文字・数字・_で入力してください。');
  }
  if (!cleanName) throw new Error('表示名を入力してください。');
  if (!/^[a-z0-9_-]+$/.test(cleanSlug)) {
    throw new Error('e-amusementスラッグは半角英小文字・数字・_・-で入力してください。');
  }

  const { data, error } = await supabase.rpc('admin_create_game_version', {
    p_code: cleanCode,
    p_name: cleanName,
    p_eamusement_slug: cleanSlug,
    p_make_current: Boolean(makeCurrent)
  });
  if (error) throw error;
  return Array.isArray(data) ? data[0] : data;
}

export async function reorderGameVersions(orderedVersionIds) {
  const ids = (orderedVersionIds ?? []).map(id => String(id || '').trim()).filter(Boolean);
  if (!ids.length) throw new Error('並び替える対象がありません。');

  const { error } = await supabase.rpc('admin_reorder_game_versions', {
    p_version_ids: ids
  });
  if (error) throw error;
}

export async function deleteGameVersion(versionId) {
  const cleanId = String(versionId || '').trim();
  if (!cleanId) throw new Error('バージョンを選択してください。');

  const { error } = await supabase.rpc('admin_delete_game_version', {
    p_version_id: cleanId
  });
  if (error) throw error;
}

export async function getAdminSongIdentities(versionId) {
  const all = [];
  const pageSize = 1000;

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from('songs')
      .select('id,title,part,version_id')
      .eq('version_id', versionId)
      .order('title', { ascending: true })
      .order('part', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    all.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }

  return all;
}

export async function getAdminSongIdentitiesByIds(songIds) {
  const ids = [...new Set((songIds ?? []).map(value => String(value || '').trim()).filter(Boolean))];
  const all = [];
  const chunkSize = 100;

  for (let index = 0; index < ids.length; index += chunkSize) {
    const chunk = ids.slice(index, index + chunkSize);
    const { data, error } = await supabase
      .from('songs')
      .select('id,title,part,version_id')
      .in('id', chunk);
    if (error) throw error;
    all.push(...(data ?? []));
  }

  return all;
}

export async function saveMasterSongRows(rows, versionId) {
  const payload = (rows ?? []).map(row => ({
    original_title: normalizeSongTitle(row.originalTitle),
    title: normalizeSongTitle(row.title),
    initial_group: String(row.initialGroup || '').trim() || null,
    official_order: row.officialOrder == null || row.officialOrder === ''
      ? null
      : Number(row.officialOrder),
    is_hot: Boolean(row.isHot),
    levels: row.levels ?? {}
  }));

  const { data, error } = await supabase.rpc('admin_save_song_master_rows_atomic', {
    p_rows: payload,
    p_version_id: versionId
  });
  if (error) throw error;

  return Number(data) || 0;
}

// スキルの合計を含まない、すぐに返ってくる一覧。一度に返るのは ADMIN_ACCOUNT_LIMIT 人まで。
export const ADMIN_ACCOUNT_LIMIT = 1000;

export async function listAdminAccounts(keyword = '') {
  const { data, error } = await supabase.rpc('admin_list_users', { p_search: String(keyword || '').trim() });
  if (error) throw error;
  return data ?? [];
}

export async function getAdminUsers(keyword = '', versionId = null) {
  const search = String(keyword || '').trim();
  const [users, { data: summaries, error: summariesError }, boardStates] = await Promise.all([
    listAdminAccounts(search),
    supabase.rpc('list_user_summaries', {
      p_search: search,
      p_instrument: 'GF',
      p_version_id: versionId
    }),
    listBoardUserStates()
  ]);
  if (summariesError) throw summariesError;
  return mergeAdminUsers(users, summaries, boardStates);
}

export function mergeAdminUsers(users, summaries, boardStates) {
  const skillByUserId = new Map((summaries ?? []).map(row => [row.user_id, row]));
  const boardStateByUserId = new Map((boardStates ?? []).map(row => [row.user_id, row]));
  return users.map(user => {
    const skill = skillByUserId.get(user.id);
    const boardState = boardStateByUserId.get(user.id);
    return {
      ...user,
      gf_skill: Number(skill?.gf_skill) || 0,
      dm_skill: Number(skill?.dm_skill) || 0,
      board_posting_blocked: Boolean(boardState?.posting_blocked),
      board_blocked_reason: boardState?.blocked_reason || '',
      board_blocked_at: boardState?.blocked_at || null
    };
  });
}

export async function getAdminFeatureSettingUsage() {
  const { data, error } = await supabase.rpc('get_display_setting_usage');
  if (error) throw error;
  return data ?? [];
}

export async function getPendingSongRequests(keyword = '') {
  const rows = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    let query = supabase
    .from('song_requests')
    .select(`
      id,
      requester_id,
      title,
      part,
      proposed_level,
      status,
      created_at,
      request_type,
      current_song_id,
      version_id,
      game_versions!song_requests_version_id_fkey(name),
      profiles!song_requests_requester_id_fkey(username)
    `)
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .range(from, from + pageSize - 1);

    if (keyword.trim()) query = query.ilike('title', `%${keyword.trim()}%`);

    const { data, error } = await query;
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) return rows;
  }
}

export async function approveSongRequest(requestId, level, isHot = false) {
  const numericLevel = Number(level);
  if (!Number.isFinite(numericLevel)) throw new Error('難易度を入力してください。');

  const { data, error } = await supabase.rpc('approve_song_request', {
    p_request_id: requestId,
    p_level: Math.round((numericLevel + Number.EPSILON) * 100) / 100,
    p_is_hot: Boolean(isHot)
  });
  if (error) throw error;
  return data;
}

export async function rejectSongRequest(requestId) {
  const { data, error } = await supabase.rpc('reject_song_request', {
    p_request_id: requestId
  });
  if (error) throw error;
  return data;
}

export async function accountAdmin(action, payload = {}) {
  const { data, error } = await supabase.functions.invoke('account-admin', {
    body: { action, ...payload }
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function deleteMasterSongTitle(title, versionId) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) return;

  const { error } = await supabase
    .from('songs')
    .delete()
    .eq('title', cleanTitle)
    .eq('version_id', versionId);

  if (error) throw error;
}
