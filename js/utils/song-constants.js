// 譜面パートと頭文字グループの定義。ここだけを変更すれば全画面へ反映される。

// 登録画面で選びやすい順。
const GF_PARTS = ['MAS-G', 'EXT-G', 'ADV-G', 'BSC-G', 'MAS-B', 'EXT-B', 'ADV-B', 'BSC-B'];
const DM_PARTS = ['MAS-D', 'EXT-D', 'ADV-D', 'BSC-D'];
export const PARTS = [...GF_PARTS, ...DM_PARTS];
export const partsForInstrument = instrument => instrument === 'DM' ? DM_PARTS : GF_PARTS;

// 曲マスター・曲データ一覧の列順。
export const MASTER_PARTS = [
  'BSC-D', 'ADV-D', 'EXT-D', 'MAS-D',
  'BSC-G', 'ADV-G', 'EXT-G', 'MAS-G',
  'BSC-B', 'ADV-B', 'EXT-B', 'MAS-B'
];

export const INITIAL_GROUPS = [
  '記号・数字', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  'あ行', 'か行', 'さ行', 'た行', 'な行', 'は行', 'ま行', 'や行', 'ら行', 'わ行'
];

// GFの演奏オプション。
export const GF_OPTIONS = ['NORMAL', 'RAN', 'SRA', 'RAN+', 'SRA+'];
