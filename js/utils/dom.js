// 画面の要素を扱う共通の小さな関数。
export const $ = id => document.getElementById(id);
export const show = id => $(id).classList.remove('hidden');
export const hide = id => $(id).classList.add('hidden');

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// 文字列をHTMLへ埋め込む前に必ず通す。
export const escapeHtml = value =>
  String(value ?? '').replace(/[&<>"']/g, character => HTML_ESCAPES[character]);

// ログイン後の画面かどうか（ログイン画面・紹介画面ではfalse）。
export const isAppUi = () => document.body.classList.contains('admin-new-ui');

// サイドメニューを常に表示するPC幅かどうか。
export const isDesktopWidth = () => window.matchMedia('(min-width:1100px)').matches;
