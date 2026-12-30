// 曲マスターの並び順。番号は画面に出さず、「どの曲の次に置くか」から計算する。
import { INITIAL_GROUPS } from '../../utils/song-constants.js';
import { supabase } from '../../supabase.js';

const PAGE_SIZE = 1000;
const UNIT = 10000; // 並び順は小数4桁まで。整数にして計算する。
const collator = new Intl.Collator('ja', { numeric: true, sensitivity: 'base', ignorePunctuation: true });

export const startsWithKanji = title => /^[\p{Script=Han}々〆〇]/u.test(String(title || '').trim());

// 頭文字が同じ曲を、公開画面と同じ順で返す。
export async function fetchSongGroup(versionId, initialGroup) {
  const songs = new Map();
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('songs')
      .select('id,title,reading,official_order')
      .eq('version_id', versionId)
      .eq('initial_group', initialGroup)
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    for (const row of data ?? []) {
      const song = songs.get(row.title) ?? { title: row.title, reading: '', order: null };
      if (row.reading) song.reading = row.reading;
      if (row.official_order != null) {
        song.order = Math.min(song.order ?? Infinity, Number(row.official_order));
      }
      songs.set(row.title, song);
    }
    if (!data || data.length < PAGE_SIZE) break;
  }
  return [...songs.values()].sort((a, b) =>
    (a.order ?? Infinity) - (b.order ?? Infinity) || a.title.localeCompare(b.title, 'ja'));
}

// 曲名（漢字で始まる曲はよみがな）の1文字目から頭文字を決める。決められないときは空。
export function guessInitialGroup(title, reading = '') {
  const source = (startsWithKanji(title) ? reading : title) || '';
  const first = source.trim().normalize('NFKC').normalize('NFD').charAt(0).toUpperCase();
  if (!first || startsWithKanji(first)) return '';
  if (/[A-Z]/.test(first)) return first;
  const kana = first.replace(/[ァ-ヶ]/, char => String.fromCharCode(char.charCodeAt(0) - 0x60));
  const rows = ['ぁあぃいぅうぇえぉおゔ', 'かきくけこゕゖ', 'さしすせそ', 'たちっつてと', 'なにぬねの',
    'はひふへほ', 'まみむめも', 'ゃやゅゆょよ', 'らりるれろ', 'ゎわゐゑをん'];
  const index = rows.findIndex(row => row.includes(kana));
  return index < 0 ? '記号・数字' : INITIAL_GROUPS[27 + index];
}

// 曲名順に入れるとしたら何番目かを推定する。前後の並びと食い違いが最も少ない位置を選ぶ。
export function guessSongIndex(songs, title, reading = '') {
  const key = song => song.reading || song.title;
  const target = reading || title;
  const isBefore = song => collator.compare(key(song), target) < 0;
  let mismatches = songs.filter(isBefore).length;
  let best = 0;
  let fewest = mismatches;
  songs.forEach((song, index) => {
    mismatches += isBefore(song) ? -1 : 1;
    if (mismatches < fewest) {
      fewest = mismatches;
      best = index + 1;
    }
  });
  return best;
}

// songs（動かす曲を除いた並び）の index 番目に title を入れるときの、変更が必要な番号だけを返す。
// 前後に空きがあれば1曲だけ、空きがなければ隣の曲も最小限だけずらす。
export function planSongOrders(songs, index, title, initialGroup) {
  const sequence = [...songs];
  sequence.splice(index, 0, { title, order: null });
  const orders = sequence.map(song => song.order == null ? null : Math.round(song.order * UNIT));
  const last = sequence.length - 1;

  for (let size = 1; size <= sequence.length; size += 1) {
    for (let start = Math.max(0, index - size + 1); start <= index && start + size - 1 <= last; start += 1) {
      const end = start + size - 1;
      if ((start > 0 && orders[start - 1] == null) || (end < last && orders[end + 1] == null)) continue;
      const before = start > 0 ? orders[start - 1] : null;
      const after = end < last ? orders[end + 1] : null;
      let valueAt;
      if (after == null) {
        const base = before == null
          ? INITIAL_GROUPS.indexOf(initialGroup) * 2001 * UNIT
          : (Math.floor(before / UNIT) + 1) * UNIT;
        valueAt = offset => base + offset * UNIT;
      } else {
        const low = before ?? Math.max(-1, after - (size + 1) * UNIT);
        if (after - low - 1 < size) continue;
        valueAt = offset => low + Math.floor((after - low) * (offset + 1) / (size + 1));
      }
      return new Map(sequence.slice(start, end + 1)
        .map((song, offset) => [song.title, valueAt(offset) / UNIT]));
    }
  }
  throw new Error('並び順を決められませんでした。');
}

async function updateSong(versionId, title, values) {
  const { data, error } = await supabase
    .from('songs')
    .update(values)
    .eq('version_id', versionId)
    .eq('title', title)
    .select('id');
  if (error) throw error;
  if (!data?.length) throw new Error(`「${title}」が見つかりません。再読み込みしてください。`);
}

// 置き場所は { initialGroup, afterTitle } か { initialGroup, beforeTitle }。afterTitle が null なら先頭。
// 隣の曲をずらす必要があるときは先にずらす。その曲の番号と、ずらした曲の元の番号を返す。
async function makeRoom(versionId, title, { initialGroup, afterTitle, beforeTitle }) {
  const songs = (await fetchSongGroup(versionId, initialGroup)).filter(song => song.title !== title);
  const neighbor = beforeTitle ?? afterTitle;
  const neighborIndex = songs.findIndex(song => song.title === neighbor);
  if (neighbor != null && neighborIndex < 0) {
    throw new Error(`「${neighbor}」が見つかりません。位置を選び直してください。`);
  }
  const index = neighbor == null ? 0 : neighborIndex + (beforeTitle == null ? 1 : 0);
  const orders = planSongOrders(songs, index, title, initialGroup);
  const shifted = songs.filter(song => orders.has(song.title));
  for (const song of shifted) await updateSong(versionId, song.title, { official_order: orders.get(song.title) });
  return { order: orders.get(title), shifted };
}

export async function reserveSongOrder(versionId, title, placement) {
  return (await makeRoom(versionId, title, placement)).order;
}

// 曲を動かして保存し、元の番号へ戻す処理を返す。
export async function moveSong(versionId, title, placement) {
  const { data, error } = await supabase
    .from('songs')
    .select('initial_group,official_order')
    .eq('version_id', versionId)
    .eq('title', title)
    .limit(1);
  if (error) throw error;
  const [original] = data ?? [];
  if (!original) throw new Error(`「${title}」が見つかりません。再読み込みしてください。`);

  const { order, shifted } = await makeRoom(versionId, title, placement);
  await updateSong(versionId, title, { initial_group: placement.initialGroup, official_order: order });
  return {
    title,
    async run() {
      await updateSong(versionId, title, original);
      for (const song of shifted) await updateSong(versionId, song.title, { official_order: song.order });
    }
  };
}
