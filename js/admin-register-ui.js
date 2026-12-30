import { formatLevel, formatRate, formatSkill } from './scores.js';
import { getClearLineMarkup, getOptionBadgeMarkup, getSongSkillRank } from './card-renderer.js';
import { escapeHtml } from './utils/dom.js';
import { fetchJacketManifest, normalizeJacketTitle } from './utils/jacket-manifest.js';
const jacketByTitle = new Map();
const staticJacketTitles = new Set();

let jacketsLoaded = false;
let jacketsPending = null;
const missingJacketTitles = new Set();

// 管理画面から登録した画像。1応答の上限(1,000件)ごとに分けて取得する。
async function fetchUploadedJacketRows(supabase) {
  const pageSize = 1000;
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase.from('song_jackets')
      .select('title,storage_path').not('storage_path', 'is', null)
      .order('title', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < pageSize) return rows;
  }
}

export async function loadAdminRegisteredJackets(supabase, { onManifestReady } = {}) {
  if (jacketsLoaded) return;
  if (jacketsPending) return jacketsPending;
  jacketsPending = (async () => {
    try {
      const uploadedRows = fetchUploadedJacketRows(supabase);
      uploadedRows.catch(() => {});
      // サイトに同梱した画像を先に使い、無い曲だけ管理画面から登録した画像を使う。
      try {
        for (const [key, url] of await fetchJacketManifest()) {
          jacketByTitle.set(key, [url]);
          staticJacketTitles.add(key);
        }
      } catch (error) { console.warn('[admin jackets] Pages manifest unavailable:', error); }
      if (staticJacketTitles.size) onManifestReady?.();
      for (const row of await uploadedRows) {
        const key = normalizeJacketTitle(row.title);
        if (!key || staticJacketTitles.has(key)) continue;
        jacketByTitle.set(key, [supabase.storage.from('song-jackets').getPublicUrl(row.storage_path).data.publicUrl]);
      }
      jacketsLoaded = true;
    } catch (error) {
      console.warn('[admin jackets] reading song_jackets failed', error);
      // Do not mark as loaded: retry after a transient network failure.
    } finally {
      jacketsPending = null;
    }
  })();
  return jacketsPending;
}

// 画像を読めなかったときは、画像なしの印に置き換える。
if (typeof document !== 'undefined') document.addEventListener('error', event => {
  const img = event.target;
  if (!(img instanceof HTMLImageElement) || !img.closest('#viewAllManage .ar-art')) return;
  if (!img.dataset.jacketErrorLogged) {
    console.warn('[admin jackets] image request failed:', img.currentSrc || img.src);
    img.dataset.jacketErrorLogged = '1';
  }
  img.replaceWith(Object.assign(document.createElement('span'), {
    className:'ar-jacket-missing', textContent:'♫'
  }));
}, true);

function recordCard(record, readOnly = false) {
  const title = escapeHtml(record.title);
  const compareAttributes = record.song_id
    ? ` data-compare-song="${escapeHtml(record.song_id)}" data-compare-title="${title}" data-compare-part="${escapeHtml(record.part)}"`
    : '';
  const pendingBadge = record.pending_master ? '<span class="ar-pending">保留中</span>' : '';
  const normalized = normalizeJacketTitle(record.title);
  const urls = jacketByTitle.get(normalized) || [];
  // Useful diagnostics without exposing private score data or credentials.
  if (!urls.length && jacketsLoaded && !missingJacketTitles.has(normalized)) {
    missingJacketTitles.add(normalized);
    if (missingJacketTitles.size <= 8) console.warn('[admin jackets] no matching jacket title:', normalized);
  }
  const artwork = urls.length
    ? `<img loading="lazy" alt="" src="${escapeHtml(urls[0])}">`
    : '<span class="ar-jacket-missing" aria-hidden="true">♫</span>';
  const skillRank = getSongSkillRank(Number(record.skill));
  const originalOption = getOptionBadgeMarkup(record.play_option);
  // Short label for DM bass mirror in the compact admin card; keep stored value unchanged.
  const option = record.play_option === 'BASS_MIRROR'
    ? originalOption.replace(/>[^<>]*</, '>B-MIR<')
    : originalOption;
  // カードを押すと曲の詳細が開き、そこから編集へ進む。保留中は詳細がないため、編集を直接開く。
  const editAttribute = !readOnly && !record.song_id ? ` data-edit="${escapeHtml(record.score_id)}"` : '';
  const part = escapeHtml(record.part);
  return `<article class="ar-record" data-score-id="${escapeHtml(record.score_id)}"${compareAttributes}${editAttribute}>
    ${getClearLineMarkup(record.fc)}
    <div class="ar-art">${artwork}</div>
    <div class="ar-chart" data-part="${part}"><span>${part}</span><strong>${formatLevel(record.level)}</strong></div>
    <div class="ar-title">${record.is_hot ? '<span class="ar-hot">HOT</span>' : ''}<span class="ar-song-name" title="${title}">${title}</span>${pendingBadge}</div>
    <div class="ar-rate"><strong>${formatRate(record.achievement_rate)}</strong><small>%</small></div>
    <div class="ar-option">${option}</div>
    <div class="ar-skill"><span class="dc-skill-value score-rank-${skillRank}">${formatSkill(record.skill)}</span></div>
  </article>`;
}

// Reuse the identical title normalization, manifest and storage image URLs in
// the admin catalog. No duplicate API requests or separately managed image map.
export function getAdminJacketUrls(title) {
  return jacketByTitle.get(normalizeJacketTitle(title)) || [];
}

export function renderAdminRegisteredRecords(rows, readOnly = false) {
  if (!rows.length) return '';
  return `<div class="ar-register-view${readOnly ? ' ar-readonly' : ''}"><div class="ar-record-grid">${rows.map(row => recordCard(row,readOnly)).join('')}</div></div>`;
}
