import { INITIAL_GROUPS } from './utils/song-constants.js';

// 頭文字グループ名を、曲選択の絞り込み欄の値へ変換する（例：「あ行」→「あ」）。
const INITIAL_FILTER_VALUES = new Map(INITIAL_GROUPS.map(group => [
  group, group === '記号・数字' ? 'symbol' : group.slice(0, 1)
]));

export function adminSongCategory(row) {
  const initialGroup = String(
    row?.initialGroup ?? row?.initial_group ?? ''
  ).trim();
  return INITIAL_FILTER_VALUES.get(initialGroup) || '';
}
