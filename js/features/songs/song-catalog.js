// 曲一覧とお気に入り曲。
import { $ } from '../../utils/dom.js';
import { renderPagerControls } from '../../utils/pager.js';
import { showSiteDialog } from '../../core/dialogs.js';
import { closeMenu, openMenu } from '../../core/menu.js';
import { currentUserId } from '../../core/session.js';
import { appState } from '../../core/state.js';
import {
  activeInstrument, activeVersion, activeVersionId, switchInstrument
} from '../../core/version-and-instrument.js';
import { limitCatalogLevels, syncCatalogSegments, closeCatalogFilters, setupAdminCatalogFilters } from '../../admin-catalog-filters.js';
import { getAdminJacketUrls, loadAdminRegisteredJackets } from '../../admin-register-ui.js';
import { getPartColorClass } from '../../card-renderer.js';
import {
  buildSongCatalogEntries, filterSongCatalogEntries, groupSongCatalogRows, matchedCatalogParts, renderSongCatalogDetails, searchSongCatalog
} from '../../song-catalog.js';
import { supabase } from '../../supabase.js';
import { INITIAL_GROUPS, partsForInstrument } from '../../utils/song-constants.js';
import { loadScores } from '../records/record-list.js';
import { openScoreModal } from '../records/score-form.js';
import { selectSongTitle } from '../records/song-suggest.js';
import { readStoredSongCatalog, storeSongCatalog } from './song-catalog-storage.js';

const SONG_CATALOG_PAGE_SIZE = 100;
const adminCatalogRequests = new Map();
let adminCatalogArtworkInitialized = false;
export const songCatalogState = { rows: [], songs: null, versionId: null, page: 0, loading: false, requestId: 0, favoriteSlot: 0, renderedSlot: null, pendingFavoriteUpdate: false };
const songFavoriteState = { userId: null, versionId: null, names: {}, titles: [null, new Set(), new Set(), new Set()] };

export function getAdminSongCatalogCached(versionId) {
  if (adminCatalogRequests.has(versionId)) return adminCatalogRequests.get(versionId);
  const request = loadSongCatalog(versionId).catch(error => {
    if (adminCatalogRequests.get(versionId) === request) adminCatalogRequests.delete(versionId);
    throw error;
  });
  adminCatalogRequests.set(versionId, request);
  // Limit stale versions to keep the browser's memory bounded.
  while (adminCatalogRequests.size > 3) adminCatalogRequests.delete(adminCatalogRequests.keys().next().value);
  return request;
}

function favoriteListName(slot) {
  return songFavoriteState.names[slot] || `お気に入りリスト${slot}`;
}

// お気に入りは1つの画面にまとめ、上の3つのボタンでリストを切り替える。
let lastFavoriteSlot = 1;

function renderFavoriteTabs() {
  document.querySelectorAll('[data-favorite-tab]').forEach(button => {
    const slot = Number(button.dataset.favoriteTab);
    button.textContent = favoriteListName(slot).replace(/^お気に入り(?=リスト\d$)/, '');
    button.classList.toggle('active', slot === songCatalogState.favoriteSlot);
    button.setAttribute('aria-pressed', String(slot === songCatalogState.favoriteSlot));
  });
}

export async function loadSongFavorites(versionId = activeVersionId) {
  const userId = currentUserId;
  if (!userId || !versionId) throw new Error('ログイン状態とバージョンを確認してください。');
  if (songFavoriteState.userId === userId && songFavoriteState.versionId === versionId) return;
  const [lists, songs] = await Promise.all([
    supabase.from('song_favorite_lists').select('slot,name').eq('user_id', userId).eq('version_id', versionId),
    (async () => {
      const rows = [];
      for (let from = 0; ; from += 1000) {
        const page = await supabase.from('song_favorites').select('slot,song_title')
          .eq('user_id', userId).eq('version_id', versionId)
          .order('slot').order('song_title').range(from, from + 999);
        if (page.error) return page;
        rows.push(...(page.data || []));
        if ((page.data || []).length < 1000) return { data: rows, error: null };
      }
    })()
  ]);
  if (lists.error) throw lists.error;
  if (songs.error) throw songs.error;
  if (currentUserId !== userId || activeVersionId !== versionId) return;
  songFavoriteState.userId = userId;
  songFavoriteState.versionId = versionId;
  songFavoriteState.names = Object.fromEntries((lists.data || []).map(row => [row.slot, row.name]));
  songFavoriteState.titles = [null, new Set(), new Set(), new Set()];
  for (const row of songs.data || []) songFavoriteState.titles[row.slot]?.add(row.song_title);
  renderFavoriteTabs();
}

function refreshFavoriteButtons(row) {
  const title = row.dataset.catalogTitle;
  row.querySelectorAll('[data-favorite-slot]').forEach(button => {
    const slot = Number(button.dataset.favoriteSlot);
    const selected = songFavoriteState.titles[slot]?.has(title) || false;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
    button.setAttribute('aria-label', `${favoriteListName(slot)}に${selected ? '登録済み・タップで解除' : '追加'}`);
    button.title = favoriteListName(slot);
  });
}

// 曲データが変わったかどうかを調べる値。取得できなければ null を返し、保存データは使わない。
async function getSongCatalogRevision(versionId) {
  const { data, error } = await supabase.rpc('get_song_catalog_revision', { p_version_id: versionId });
  if (error) {
    console.warn('曲一覧の更新確認に失敗しました:', error);
    return null;
  }
  return data || null;
}

// 端末に保存した曲一覧が最新ならそれを使い、曲データが変わっていればダウンロードし直す。
async function loadSongCatalog(versionId) {
  const [revision, stored] = await Promise.all([
    getSongCatalogRevision(versionId), readStoredSongCatalog(versionId)
  ]);
  if (revision && stored?.revision === revision) return stored.songs;
  const songs = await downloadSongCatalog(versionId);
  if (revision) void storeSongCatalog(versionId, revision, songs);
  return songs;
}

async function downloadSongCatalog(versionId) {
  const pageSize = 1000;
  const select = 'title,part,level,initial_group,official_order,is_hot';
  const fetchPage = from => supabase.from('songs').select(select, { count: from === 0 ? 'exact' : undefined })
    .eq('version_id', versionId).order('id', { ascending: true }).range(from, from + pageSize - 1);
  const first = await fetchPage(0);
  if (first.error) throw first.error;
  const rows = [...(first.data || [])];
  const total = first.count ?? rows.length;
  // 同時要求を4ページに抑えつつ、1,000譜面を超えるバージョンも最後まで取得する。
  for (let from = pageSize; from < total; from += pageSize * 4) {
    const offsets = Array.from({ length: Math.min(4, Math.ceil((total - from) / pageSize)) }, (_, index) => from + index * pageSize);
    const pages = await Promise.all(offsets.map(fetchPage));
    for (const page of pages) {
      if (page.error) throw page.error;
      rows.push(...(page.data || []));
    }
  }
  return groupSongCatalogRows(rows);
}

function scrollSongCatalogToTop() {
  $('songCatalogBody').scrollTo({ top: 0, left: 0, behavior: 'instant' });
}

function renderSongCatalog() {
  const list = $('songCatalogList');
  const pager = $('songCatalogPager');
  list.replaceChildren();
  pager.replaceChildren();
  const total = songCatalogState.rows.length;
  if (!total) return;
  const totalPages = Math.ceil(total / SONG_CATALOG_PAGE_SIZE);
  songCatalogState.page = Math.min(songCatalogState.page, totalPages - 1);
  const offset = songCatalogState.page * SONG_CATALOG_PAGE_SIZE;
  const fragment = document.createDocumentFragment();
  for (const entry of songCatalogState.rows.slice(offset, offset + SONG_CATALOG_PAGE_SIZE)) {
    const row = document.createElement('details');
    row.className = `song-catalog-row${entry.part ? ' with-level' : ''}`;
    row.dataset.catalogTitle = entry.title;
    const summary = document.createElement('summary');
    const title = document.createElement('span');
    title.className = 'song-catalog-title';
    title.textContent = entry.title;
    const urls = getAdminJacketUrls(entry.title);
    const jacket = document.createElement('span');
    jacket.className = 'admin-catalog-jacket';
    if (urls.length) {
      const img = document.createElement('img');
      img.loading = 'lazy'; img.decoding = 'async'; img.alt = '';
      img.src = urls[0];
      if (urls[1]) img.dataset.fallback = urls[1];
      jacket.append(img);
    } else jacket.textContent = '♫';
    summary.append(jacket);
    const name = document.createElement('span');
    name.className = 'song-catalog-name';
    name.append(title);
    const matched = matchedCatalogParts(entry.song, songCatalogState.range);
    row.dataset.matchedParts = (entry.part ? [entry.part] : matched).join(',');
    if (!entry.part && matched.length) {
      const chips = document.createElement('span');
      chips.className = 'song-catalog-matches';
      chips.append(...matched.map(part => {
        const chip = document.createElement('span');
        chip.className = `p-badge ${getPartColorClass(part)}`;
        chip.dataset.part = part;
        chip.textContent = `${part} ${Number(entry.song.levels[part]).toFixed(2)}`;
        return chip;
      }));
      name.append(chips);
    }
    summary.append(name);
    if (entry.part) {
      const part = document.createElement('span');
      part.className = `song-catalog-part p-badge ${getPartColorClass(entry.part)}`;
      part.textContent = entry.part;
      part.dataset.part = entry.part;
      const level = document.createElement('b');
      level.className = 'song-catalog-level';
      level.textContent = entry.level.toFixed(2);
      summary.append(part, level);
    }
    const detail = document.createElement('div');
    detail.className = 'song-catalog-detail';
    row.append(summary, detail);
    refreshFavoriteButtons(row);
    fragment.append(row);
  }
  list.append(fragment);
  pager.innerHTML = `${totalPages > 1
    ? `<div class="user-pager-main">${renderPagerControls({ totalPages, currentPage: songCatalogState.page })}</div>` : ''}
    <div class="user-list-page-summary">${offset + 1}～${Math.min(offset + SONG_CATALOG_PAGE_SIZE, total)}件 / ${total}件</div>`;
}

// お気に入りがまだ1曲もないときは、入れ方を案内する。
function emptyCatalogMessage() {
  const slot = songCatalogState.favoriteSlot;
  return slot && !songFavoriteState.titles[slot].size
    ? 'まだ曲がありません。「曲データ一覧」で曲を開くと、下の1・2・3のボタンで追加できます。'
    : '該当する曲がありません。';
}

async function showSongCatalog() {
  if (songCatalogState.loading) {
    if (songCatalogState.favoriteSlot) songCatalogState.pendingFavoriteUpdate = true;
    return;
  }
  songCatalogState.pendingFavoriteUpdate = false;
  const versionId = activeVersionId;
  const requestId = ++songCatalogState.requestId;
  const button = $('btnShowSongCatalog');
  songCatalogState.loading = true;
  button.disabled = true;
  button.textContent = '取得中...';
  songCatalogState.rows = [];
  renderSongCatalog();
  $('songCatalogStatus').textContent = '曲データを取得中...';
  try {
    const songs = songCatalogState.versionId === versionId && songCatalogState.songs
      ? songCatalogState.songs : await getAdminSongCatalogCached(versionId);
    if (requestId !== songCatalogState.requestId || versionId !== activeVersionId) return;
    songCatalogState.songs = songs;
    songCatalogState.versionId = versionId;
    // 読み込み中に入力された条件も反映できるよう、取得後に読み取る。
    const mode = $('songCatalogMode').value;
    const instrument = $('songCatalogInstrument').value;
    const parts = partsForInstrument(instrument);
    const direction = $('songCatalogDirection').value;
    const keyword = $('songCatalogSearch').value;
    const initial = $('songCatalogInitial').value;
    const hotFilter = $('songCatalogHotFilter').value;
    const minInput = $('songCatalogMinLevel');
    const maxInput = $('songCatalogMaxLevel');
    const minLevel = !minInput.value.trim() ? null : Number(minInput.value);
    const maxLevel = !maxInput.value.trim() ? null : Number(maxInput.value);
    if ((
      (minLevel != null && (!minInput.checkValidity() || !Number.isFinite(minLevel)))
      || (maxLevel != null && (!maxInput.checkValidity() || !Number.isFinite(maxLevel)))
      || (minLevel != null && maxLevel != null && minLevel > maxLevel)
    )) {
      $('songCatalogStatus').textContent = '難易度は0～9.99で入力し、下限を上限以下にしてください。';
      return;
    }
    const visibleSongs = songCatalogState.favoriteSlot
      ? songs.filter(song => songFavoriteState.titles[songCatalogState.favoriteSlot].has(song.title)) : songs;
    const filteredSongs = searchSongCatalog(visibleSongs, keyword, initial)
      .filter(song => hotFilter === 'all' || song.is_hot === (hotFilter === 'hot'))
      .filter(song => parts.some(part => song.levels[part] != null));
    const entries = buildSongCatalogEntries(filteredSongs, mode === 'title' ? 'title' : instrument.toLowerCase(), direction);
    songCatalogState.rows = minLevel == null && maxLevel == null
      ? entries : filterSongCatalogEntries(entries, minLevel, maxLevel, parts);
    songCatalogState.range = minLevel == null && maxLevel == null
      ? null : { min: minLevel, max: maxLevel, parts };
    songCatalogState.renderedSlot = songCatalogState.favoriteSlot;
    songCatalogState.page = 0;
    $('songCatalogStatus').textContent = songCatalogState.rows.length ? '' : emptyCatalogMessage();
    $('songCatalogCondition').textContent = [
      instrument, $('songCatalogMode').selectedOptions[0].textContent, $('songCatalogDirection').selectedOptions[0].textContent,
      ...(initial ? [initial] : []),
      ...(hotFilter === 'all' ? [] : [$('songCatalogHotFilter').selectedOptions[0].textContent]),
      ...(minLevel == null && maxLevel == null ? [] : [`${minLevel ?? ''}～${maxLevel ?? ''}`])
    ].join('・');
    renderSongCatalog();
    scrollSongCatalogToTop();
  } catch (error) {
    if (requestId === songCatalogState.requestId) {
      console.error('song catalog load failed:', error);
      $('songCatalogStatus').textContent = `取得に失敗しました：${error?.message || '不明なエラー'}`;
    }
  } finally {
    if (requestId === songCatalogState.requestId) {
      songCatalogState.loading = false;
      button.disabled = false;
      button.textContent = $('songCatalogMode').value === 'title' ? '一覧を表示' : 'この条件で表示';
      if (songCatalogState.pendingFavoriteUpdate && songCatalogState.favoriteSlot) showSongCatalog();
    }
  }
}

async function openSongCatalog(favoriteSlot = 0) {
  closeMenu();
  const previousSlot = songCatalogState.renderedSlot;
  const canReuseRows = previousSlot === favoriteSlot &&
    songCatalogState.versionId === activeVersionId && songCatalogState.rows.length > 0 &&
    songCatalogState.openedInstrument === activeInstrument;
  songCatalogState.openedInstrument = activeInstrument;
  songCatalogState.favoriteSlot = favoriteSlot;
  const openingRequestId = ++songCatalogState.requestId;
  songCatalogState.loading = false;
  songCatalogState.pendingFavoriteUpdate = false;
  $('btnShowSongCatalog').disabled = false;
  $('btnShowSongCatalog').textContent = '一覧を表示';
  if (!canReuseRows) {
    songCatalogState.rows = [];
    songCatalogState.page = 0;
  }
  if (!canReuseRows) {
    $('songCatalogMode').value = 'title';
    $('songCatalogInstrument').value = activeInstrument;
    $('songCatalogDirection').value = 'asc';
    $('songCatalogHotFilter').value = 'all';
    $('songCatalogMinLevel').value = '';
    $('songCatalogMaxLevel').value = '';
    $('songCatalogInitial').value = '';
    $('songCatalogSearch').value = '';
  }
  if (favoriteSlot) lastFavoriteSlot = favoriteSlot;
  $('songCatalogTitle').textContent = favoriteSlot ? 'お気に入り' : '曲データ一覧';
  $('songCatalogFavoriteTabs').classList.toggle('hidden', !favoriteSlot);
  renderFavoriteTabs();
  $('songCatalogFavoriteName').classList.toggle('hidden', !favoriteSlot);
  $('btnShowSongCatalog').classList.toggle('hidden', !!favoriteSlot);
  $('songCatalogFavoriteNameInput').value = favoriteSlot ? favoriteListName(favoriteSlot) : '';
  $('songCatalogVersion').textContent = activeVersion?.name || '';
  $('songCatalogStatus').textContent = '';
  setupAdminCatalogFilters(!!favoriteSlot);
  if (!canReuseRows || !$('songCatalogList').children.length) renderSongCatalog();
  $('songCatalogMask').style.display = 'flex';
  if (!adminCatalogArtworkInitialized) {
    void loadAdminRegisteredJackets(supabase).then(() => {
      adminCatalogArtworkInitialized = true;
      // Update already-rendered catalog rows even when the user has closed the
      // panel. The next opening must not retain empty jacket placeholders.
      if (songCatalogState.rows.length && songCatalogState.favoriteSlot === favoriteSlot) renderSongCatalog();
    });
  }
  try {
    await loadSongFavorites();
    if (openingRequestId !== songCatalogState.requestId || songCatalogState.favoriteSlot !== favoriteSlot ||
        $('songCatalogMask').style.display !== 'flex') return;
    if (songCatalogState.rows.length) document.querySelectorAll('.song-catalog-row').forEach(refreshFavoriteButtons);
    if (favoriteSlot && songCatalogState.favoriteSlot === favoriteSlot && $('songCatalogMask').style.display === 'flex') {
      $('songCatalogFavoriteNameInput').value = favoriteListName(favoriteSlot);
      if (!canReuseRows) await showSongCatalog();
    } else if (!favoriteSlot && !canReuseRows) {
      await showSongCatalog();
    }
  } catch (error) {
    $('songCatalogStatus').textContent = `お気に入りを読み込めませんでした：${error?.message || '不明なエラー'}`;
  }
}

function closeSongCatalog(returnToMenu = false) {
  appState.catalogScoreReturn = null;
  ++songCatalogState.requestId;
  songCatalogState.loading = false;
  $('songCatalogMask').style.display = 'none';
  songCatalogState.favoriteSlot = 0;
  if (returnToMenu) openMenu();
}

async function toggleCatalogFavorite(button) {
  const row = button.closest('.song-catalog-row');
  const title = row?.dataset.catalogTitle;
  const slot = Number(button.dataset.favoriteSlot);
  if (!title || ![1, 2, 3].includes(slot) || button.disabled) return;
  button.disabled = true;
  const userId = currentUserId;
  const versionId = activeVersionId;
  try {
    await loadSongFavorites(versionId);
    if (userId !== currentUserId || versionId !== activeVersionId) return;
    const selected = songFavoriteState.titles[slot].has(title);
    let query;
    if (selected) {
      query = supabase.from('song_favorites').delete()
        .eq('user_id', userId).eq('version_id', versionId).eq('slot', slot).eq('song_title', title);
    } else {
      query = supabase.from('song_favorites').insert({ user_id: userId, version_id: versionId, slot, song_title: title });
    }
    const { error } = await query;
    if (error) throw error;
    if (userId !== currentUserId || versionId !== activeVersionId) return;
    if (selected) songFavoriteState.titles[slot].delete(title);
    else songFavoriteState.titles[slot].add(title);
    document.querySelectorAll('.song-catalog-row').forEach(item => {
      if (item.dataset.catalogTitle === title) refreshFavoriteButtons(item);
    });
    if (songCatalogState.favoriteSlot === slot && selected) {
      // 解除後もソート・難易度条件を保ったまま一覧に反映する。
      const visible = songCatalogState.rows.filter(entry => entry.title !== title);
      songCatalogState.rows = visible;
      renderSongCatalog();
      if (!visible.length) $('songCatalogStatus').textContent = emptyCatalogMessage();
    }
  } catch (error) {
    $('songCatalogStatus').textContent = `お気に入りを変更できませんでした：${error?.message || '不明なエラー'}`;
  } finally {
    button.disabled = false;
  }
}

async function saveCatalogFavoriteName() {
  const slot = songCatalogState.favoriteSlot;
  const userId = currentUserId;
  const versionId = activeVersionId;
  const name = $('songCatalogFavoriteNameInput').value.trim();
  if (!slot || !name || name.length > 24) {
    $('songCatalogStatus').textContent = 'リスト名は1～24文字で入力してください。';
    return;
  }
  const button = $('btnSaveSongCatalogFavoriteName');
  button.disabled = true;
  try {
    const { error } = await supabase.from('song_favorite_lists')
      .upsert({ user_id: userId, version_id: versionId, slot, name }, { onConflict: 'user_id,version_id,slot' });
    if (error) throw error;
    if (userId !== currentUserId || versionId !== activeVersionId || slot !== songCatalogState.favoriteSlot) return;
    songFavoriteState.names[slot] = name;
    $('songCatalogStatus').textContent = 'リスト名を保存しました。';
    renderFavoriteTabs();
    document.querySelectorAll('.song-catalog-row').forEach(refreshFavoriteButtons);
  } catch (error) {
    $('songCatalogStatus').textContent = `リスト名を保存できませんでした：${error?.message || '不明なエラー'}`;
  } finally {
    button.disabled = false;
  }
}

async function openCatalogScore(title, part) {
  const instrument = part.endsWith('-D') ? 'DM' : 'GF';
  if (instrument !== activeInstrument) await switchInstrument(instrument);
  await loadScores({ silent: true });
  const score = appState.scores.find(item => item.title === title && item.part === part);
  appState.catalogScoreReturn = { userId: currentUserId, versionId: activeVersionId };
  $('songCatalogMask').style.display = 'none';
  openScoreModal(score || null, true);
  if (!score) {
    $('partSelect').value = part;
    await selectSongTitle(title);
  }
}

export function bindSongCatalogEvents() {
  $('btnMenuSongCatalog').addEventListener('click', () => openSongCatalog());
  $('btnMenuSongFavorites').addEventListener('click', () => openSongCatalog(lastFavoriteSlot));
  $('songCatalogFavoriteTabs').addEventListener('click', event => {
    const slot = Number(event.target.closest('[data-favorite-tab]')?.dataset.favoriteTab);
    if (slot && slot !== songCatalogState.favoriteSlot) openSongCatalog(slot);
  });
  $('btnSaveSongCatalogFavoriteName').addEventListener('click', saveCatalogFavoriteName);
  $('songCatalogList').addEventListener('click', event => {
    const favorite = event.target.closest('[data-favorite-slot]');
    if (favorite) {
      event.preventDefault();
      toggleCatalogFavorite(favorite);
      return;
    }
    const level = event.target.closest('[data-catalog-part]');
    if (level) {
      event.preventDefault();
      const title = level.closest('.song-catalog-row')?.dataset.catalogTitle;
      if (title) openCatalogScore(title, level.dataset.catalogPart).catch(async error => {
        await showSiteDialog(`登録画面を開けませんでした：${error?.message || '不明なエラー'}`, 'エラー');
      });
    }
  });
  $('btnCloseSongCatalog').addEventListener('click', () => closeSongCatalog(true));
  $('songCatalogMask').addEventListener('click', event => {
    if (event.target === $('songCatalogMask')) closeSongCatalog();
  });
  $('btnShowSongCatalog').addEventListener('click', async () => {
    await showSongCatalog();
    // 条件の入力に誤りがあるときは、直せるように開いたままにする。
    if (!$('songCatalogStatus').textContent) closeCatalogFilters();
  });
  $('songCatalogHotFilter').addEventListener('change', () => {
    if (songCatalogState.favoriteSlot) showSongCatalog();
  });
  $('songCatalogMode').addEventListener('change', event => {
    $('songCatalogDirection').value = event.target.value === 'title' ? 'asc' : 'desc';
    $('btnShowSongCatalog').textContent = event.target.value === 'title' ? '一覧を表示' : 'この条件で表示';
    if (songCatalogState.favoriteSlot) showSongCatalog();
  });
  $('songCatalogInstrument').addEventListener('change', () => {
    if (songCatalogState.favoriteSlot) showSongCatalog();
  });
  limitCatalogLevels($('songCatalogMinLevel'), $('songCatalogMaxLevel'));
  $('btnResetSongCatalog').addEventListener('click', () => {
    $('songCatalogMode').value = 'title';
    $('songCatalogInstrument').value = activeInstrument;
    $('songCatalogDirection').value = 'asc';
    $('songCatalogHotFilter').value = 'all';
    for (const id of ['songCatalogMinLevel', 'songCatalogMaxLevel', 'songCatalogInitial']) $(id).value = '';
    syncCatalogSegments();
    showSongCatalog();
  });
  $('songCatalogInitial').append(...INITIAL_GROUPS.map(group => new Option(group, group)));
  $('songCatalogInitial').addEventListener('change', () => {
    if (songCatalogState.favoriteSlot) showSongCatalog();
  });
  let searchTimer = 0;
  $('songCatalogSearch').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      if ($('songCatalogMask').style.display === 'flex') showSongCatalog();
    }, 250);
  });
  $('songCatalogDirection').addEventListener('change', () => {
    if (songCatalogState.favoriteSlot) showSongCatalog();
  });
  for (const id of ['songCatalogMinLevel', 'songCatalogMaxLevel']) {
    $(id).addEventListener('input', () => {
      if (songCatalogState.favoriteSlot) showSongCatalog();
    });
  }
  $('songCatalogList').addEventListener('toggle', event => {
    const row = event.target;
    if (!row.matches?.('.song-catalog-row') || !row.open) return;
    const detail = row.querySelector('.song-catalog-detail');
    if (!detail || detail.dataset.built) return;
    const entry = songCatalogState.rows.find(item => item.title === row.dataset.catalogTitle);
    if (!entry) return;
    detail.innerHTML = renderSongCatalogDetails(entry.song, (row.dataset.matchedParts || '').split(','));
    detail.dataset.built = '1';
    refreshFavoriteButtons(row);
  }, true);
  $('songCatalogList').addEventListener('error', event => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.closest('.admin-catalog-jacket')) return;
    if (img.dataset.fallback && !img.dataset.fallbackUsed) {
      img.dataset.fallbackUsed = '1';
      img.src = img.dataset.fallback;
    } else img.replaceWith(document.createTextNode('♫'));
  }, true);

  $('songCatalogPager').addEventListener('click', event => {
    const button = event.target.closest('[data-user-page]');
    if (!button || button.disabled) return;
    const next = songCatalogState.page + (button.dataset.userPage === 'next' ? 1 : -1);
    if (next < 0 || next >= Math.ceil(songCatalogState.rows.length / SONG_CATALOG_PAGE_SIZE)) return;
    songCatalogState.page = next;
    renderSongCatalog();
    scrollSongCatalogToTop();
  });
  $('songCatalogPager').addEventListener('change', event => {
    const select = event.target.closest('[data-user-page-select]');
    if (!select) return;
    songCatalogState.page = Number(select.value);
    renderSongCatalog();
    scrollSongCatalogToTop();
  });
}
