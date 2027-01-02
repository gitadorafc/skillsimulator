import { escapeHtml } from './utils/dom.js';
import { INITIAL_GROUPS, MASTER_PARTS } from './utils/song-constants.js';
import { getPartColorClass } from './card-renderer.js';

// 公開可能なsongsの譜面行を曲単位にまとめ、管理者画面と同じ公式順に並べる。
export function groupSongCatalogRows(rows) {
  const byTitle = new Map();
  for (const row of rows) {
    if (!byTitle.has(row.title)) byTitle.set(row.title, {
      title: row.title, initial_group: '', official_order: null, is_hot: Boolean(row.is_hot), levels: {}
    });
    const song = byTitle.get(row.title);
    if (row.initial_group && row.initial_group > song.initial_group) song.initial_group = row.initial_group;
    if (row.official_order != null && (song.official_order == null || Number(row.official_order) < song.official_order)) {
      song.official_order = Number(row.official_order);
    }
    song.levels[row.part] = row.level;
  }
  return [...byTitle.values()].sort((a, b) => {
    const rank = group => {
      const index = INITIAL_GROUPS.indexOf(group);
      return index < 0 ? 999 : index;
    };
    return rank(a.initial_group) - rank(b.initial_group)
      || (a.official_order ?? Infinity) - (b.official_order ?? Infinity)
      || a.title.localeCompare(b.title, 'ja');
  });
}

export function buildSongCatalogEntries(songs, mode, direction) {
  const titleCompare = (a, b) => a.title.localeCompare(b.title, 'ja', { numeric: true });
  const multiplier = direction === 'desc' ? -1 : 1;
  // RPCの返却順は頭文字・公式並び順・曲名の順で、管理画面の曲マスターと一致する。
  if (mode === 'title') return (direction === 'desc' ? [...songs].reverse() : songs)
    .map(song => ({ song, title: song.title, part: '', level: null }));

  const parts = mode === 'dm'
    ? MASTER_PARTS.filter(part => part.endsWith('-D'))
    : MASTER_PARTS.filter(part => !part.endsWith('-D'));
  return songs.flatMap((song, songOrder) => parts.flatMap(part => {
    const level = song.levels?.[part];
    return level == null || level === '' || !Number.isFinite(Number(level))
      ? [] : [{ song, title: song.title, part, level: Number(level), songOrder }];
  })).sort((a, b) => multiplier * (a.level - b.level) || a.songOrder - b.songOrder || titleCompare(a, b)
    || parts.indexOf(a.part) - parts.indexOf(b.part));
}

// 大文字小文字・全角半角・ひらがなカタカナの違いを無視して探す。
const searchKey = value => String(value ?? '').normalize('NFKC').toLowerCase()
  .replace(/\u301c/g, '~').replace(/\s+/g, '')
  .replace(/[\u30a1-\u30f6]/g, char => String.fromCharCode(char.charCodeAt(0) - 0x60));

export function searchSongCatalog(songs, keyword = '', initial = '') {
  const key = searchKey(keyword);
  return songs.filter(song => (!initial || song.initial_group === initial)
    && (!key || searchKey(song.title).includes(key)));
}

// 曲名順（パート指定なし）の行は、どれかの譜面が範囲内なら残す。
export function filterSongCatalogEntries(entries, minLevel = null, maxLevel = null) {
  const min = minLevel == null ? null : Math.round(minLevel * 100);
  const max = maxLevel == null ? null : Math.round(maxLevel * 100);
  const inRange = level => level != null && level !== ''
    && (min == null || Math.round(Number(level) * 100) >= min)
    && (max == null || Math.round(Number(level) * 100) <= max);
  return entries.filter(entry => entry.part
    ? inRange(entry.level) : Object.values(entry.song.levels || {}).some(inRange));
}

export function renderSongCatalogDetails(song) {
  const sections = [
    ['DM', MASTER_PARTS.slice(0, 4)],
    ['Guitar', MASTER_PARTS.slice(4, 8)],
    ['Bass', MASTER_PARTS.slice(8, 12)]
  ];
  return `<table class="song-catalog-detail-table" aria-label="${escapeHtml(song.title)}の難易度">
    <thead><tr><td></td>${['BSC', 'ADV', 'EXT', 'MAS'].map(part =>
      `<th scope="col"><span class="p-badge ${getPartColorClass(part)}">${part}</span></th>`).join('')}</tr></thead>
    <tbody>${sections.map(([name, parts]) => `
      <tr><th scope="row" class="${name === 'DM' ? 'song-catalog-dm' : 'song-catalog-gf'}">${name}</th>${parts.map(part => {
        const level = song.levels?.[part];
        return `<td>${level == null || level === '' || !Number.isFinite(Number(level))
          ? '－' : `<button type="button" class="song-catalog-level-button" data-catalog-part="${part}" aria-label="${name} ${part.slice(0, 3)} ${Number(level).toFixed(2)} を登録・編集">${Number(level).toFixed(2)}</button>`}</td>`;
      }).join('')}</tr>`).join('')}</tbody>
  </table>
  <p class="song-catalog-detail-note">数値を押すと、スコアを登録・編集できます。</p>
  <div class="song-catalog-favorite-buttons" role="group" aria-label="お気に入りリストに追加・削除"><span>お気に入りに追加</span>${[1, 2, 3].map(slot =>
    `<button type="button" data-favorite-slot="${slot}" aria-label="お気に入り${slot}に追加" title="お気に入り${slot}">${slot}</button>`).join('')}</div>`;
}
