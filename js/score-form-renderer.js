import { escapeHtml } from './utils/dom.js';

export function renderSongSuggestions(rows, title, isKnownSong) {
    // 完全一致する曲名は候補の先頭へ。
    const sortedRows = [...(rows ?? [])].sort((a, b) => {
      const aExact = String(a.title || '') === title ? 1 : 0;
      const bExact = String(b.title || '') === title ? 1 : 0;
      return bExact - aExact;
    });

    const suggestionHtml = sortedRows.map(r => `
      <button class="suggestion"
        data-title="${escapeHtml(r.title)}"
        data-is-hot="${r.is_hot ? '1':'0'}">
        <span>${r.is_hot ? '[HOT] ' : ''}${escapeHtml(r.title)}</span>
      </button>`).join('');

    // 曲データにある曲には、登録依頼を表示しない。
    const requestHtml = isKnownSong ? '' : `
      <button class="suggestion request-suggestion"
        data-request-title="${escapeHtml(title)}">
        <span>＋「${escapeHtml(title)}」を曲マスターへ登録依頼</span>
      </button>`;

    return suggestionHtml + requestHtml;
}

