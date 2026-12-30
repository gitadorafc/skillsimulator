import { formatLevel, formatRate, formatSkill } from './scores.js';
import { getClearLineMarkup, getOptionBadgeMarkup, getSongSkillRank } from './card-renderer.js';
import { withClearRank } from './clear-rank.js';
import { escapeHtml } from './utils/dom.js';
import { fetchJacketManifest, normalizeJacketTitle } from './utils/jacket-manifest.js';
const jacketByTitle = new Map();
let bundledUrls = new Map();

let jacketsLoaded = false;
let jacketsPending = null;
const missingJacketTitles = new Set();

// 管理画面から登録した画像。1応答の上限(1,000件)ごとに分けて取得する。
async function fetchUploadedJacketRows(supabase) {
  const pageSize = 1000;
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase.from('song_jackets')
      .select('title,storage_path,updated_at').not('storage_path', 'is', null)
      .order('title', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < pageSize) return rows;
  }
}

// 管理画面から登録した画像を優先し、読めないときのために同梱画像を2番目に残す。
// storagePath が null なら同梱画像だけに戻す。
function setUploadedJacket(supabase, title, storagePath) {
  const key = normalizeJacketTitle(title);
  if (!key) return;
  const uploaded = storagePath && supabase.storage.from('song-jackets').getPublicUrl(storagePath).data.publicUrl;
  jacketByTitle.set(key, [uploaded, bundledUrls.get(key)].filter(Boolean));
}

// 管理画面で画像を変えた直後に、開いている画面の画像も差し替える。
export function replaceUploadedJacket(supabase, title, storagePath) {
  const [previousUrl] = getAdminJacketUrls(title);
  setUploadedJacket(supabase, title, storagePath);
  const [url] = getAdminJacketUrls(title);
  if (!previousUrl || !url) return;
  for (const img of document.images) {
    if (img.src === previousUrl && !img.closest('#adminJacketMask')) img.src = url;
  }
}

export async function loadAdminRegisteredJackets(supabase, { onManifestReady } = {}) {
  if (jacketsLoaded) return;
  if (jacketsPending) return jacketsPending;
  jacketsPending = (async () => {
    try {
      const uploadedRows = fetchUploadedJacketRows(supabase);
      uploadedRows.catch(() => {});
      let bundledAt = 0;
      try {
        ({ urls: bundledUrls, bundledAt } = await fetchJacketManifest());
        for (const [key, url] of bundledUrls) jacketByTitle.set(key, [url]);
      } catch (error) { console.warn('[admin jackets] Pages manifest unavailable:', error); }
      if (bundledUrls.size) onManifestReady?.();
      // 同梱する前に登録した画像は、同梱画像の元になったものなので使わない。
      for (const row of await uploadedRows) {
        const isReplaced = !bundledUrls.has(normalizeJacketTitle(row.title)) || Date.parse(row.updated_at) > bundledAt;
        if (isReplaced) setUploadedJacket(supabase, row.title, row.storage_path);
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
  if (!(img instanceof HTMLImageElement) || !img.closest('.ar-art')) return;
  const [first, bundled] = getAdminJacketUrls(img.dataset.jacketTitle);
  if (bundled && img.src === first) {
    img.src = bundled;
    return;
  }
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
    ? `<img loading="lazy" alt="" src="${escapeHtml(urls[0])}" data-jacket-title="${title}">`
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
    <div class="ar-rate">${withClearRank(`<span class="ar-rate-value"><strong>${formatRate(record.achievement_rate)}</strong><small>%</small></span>`, record.achievement_rate)}</div>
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
