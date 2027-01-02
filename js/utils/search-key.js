// 曲名検索の共通処理。全角・半角、大文字・小文字、ひらがな・カタカナ、空白、波ダッシュの違いを無視する。
export const searchKey = value => String(value ?? '').normalize('NFKC').toLowerCase()
  .replace(/\u301c/g, '~').replace(/\s+/g, '')
  .replace(/[\u30a1-\u30f6]/g, char => String.fromCharCode(char.charCodeAt(0) - 0x60));

export const matchesSearch = (title, keyword) => searchKey(title).includes(searchKey(keyword));

// 指定したパートの譜面がある曲を探し、一致位置が前の曲から並べる（完全一致は先頭）。
export function searchSongsByTitle(songs, keyword, parts) {
  const key = searchKey(keyword);
  if (!key) return [];
  return songs
    .filter(song => parts.some(part => song.levels[part] != null))
    .map(song => ({ song, title: searchKey(song.title) }))
    .filter(item => item.title.includes(key))
    .map(item => ({ song: item.song, position: item.title === key ? -1 : item.title.indexOf(key) }))
    .sort((a, b) => a.position - b.position)
    .map(item => item.song);
}
