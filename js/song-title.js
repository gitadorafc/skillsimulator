// 保存・照合共通。空白と波ダッシュ2種だけを統一し、大文字小文字・記号・全角英数字は変更しない。
// バージョン間の別名の紐付けはDBのcommon_song_idで処理する。
export function normalizeSongTitle(value) {
  return String(value ?? '')
    .replace(/[ \t\r\n\f\v\u00A0\u3000]+/g, ' ')
    .replace(/^ +| +$/g, '')
    .replace(/\u301C/g, '\uFF5E');
}
