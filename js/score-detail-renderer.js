import {
  getOptionBadgeMarkup,
  getClearLineMarkup,
  getSongSkillRank
} from './card-renderer.js';
import { formatRate, formatSkill } from './scores.js';
import { escapeHtml } from './utils/dom.js';

function getOptionDisplayName(option, part = '') {
  switch (option) {
    case 'NORMAL': return String(part).endsWith('-D') ? 'なし' : '正規';
    case 'RAN': return 'RAN';
    case 'SRA': return 'SRA';
    case 'RAN+': return 'RAN+';
    case 'SRA+': return 'SRA+';
    case 'BASS_MIRROR': return 'B-MIR';
    default: return String(option || '');
  }
}

function getHistoricalOptionMarkup(option, part) {
  if (!option || option === 'NORMAL') return '';
  return getOptionBadgeMarkup(option) ||
    `<span class="history-option-badge">${escapeHtml(getOptionDisplayName(option, part))}</span>`;
}

function formatOptionPercentage(value) {
  const number = Number(value) || 0;
  return Number.isInteger(number) ? String(number) : number.toFixed(1);
}

// 読み込み中や記録なしのときも、同じ高さで項目を置く。
export const renderPersonalBestNote = text => `
    <div class="rate-personal-best-label">歴代自己ベスト</div>
    <div class="rate-personal-best-detail">
      <strong class="rate-personal-best-value">${escapeHtml(text)}</strong>
    </div>`;

export const renderOptionSummaryNote = text => `
    <div class="option-share-title">全ユーザーのオプション利用割合</div>
    <div class="option-share-item"><strong>${escapeHtml(text)}</strong></div>`;

export const renderRateComparisonLoading = count => `
    <div class="rate-row rate-rival-grid rate-row-loading" aria-hidden="true"><span></span><span></span><span></span><span></span></div>`.repeat(count);

export function renderPersonalBest(personalBest, part) {
  if (!personalBest) return renderPersonalBestNote('記録なし');

  // The historical personal best shows the achievement and play option only;
  // FC/EXC is shown on each rival comparison row, not in this summary.
  const badges = getHistoricalOptionMarkup(personalBest.play_option, part);
  const badgesMarkup = badges
    ? `<span class="rate-personal-best-badges">${badges}</span>`
    : '';

  return `
    <div class="rate-personal-best-label">歴代自己ベスト</div>
    <div class="rate-personal-best-detail">
      <strong class="rate-personal-best-value">${formatRate(personalBest.achievement_rate)}%</strong>
      ${badgesMarkup}
      <span class="rate-personal-best-version">(${escapeHtml(personalBest.version_name)})</span>
    </div>`;
}

export function renderOptionSummary(optionRows, part) {
  const rows = Array.isArray(optionRows) ? optionRows : [];
  const isDm = String(part).endsWith('-D');
  const visibleOptions = rows.filter(row => {
    if (Number(row.percentage) <= 0) return false;
    if (isDm) return ['NORMAL', 'BASS_MIRROR'].includes(row.play_option);
    return ['NORMAL', 'RAN', 'SRA', 'RAN+', 'SRA+'].includes(row.play_option);
  });
  if (!visibleOptions.length) return renderOptionSummaryNote('記録なし');

  return `
    <div class="option-share-title">全ユーザーのオプション利用割合</div>
    ${visibleOptions.map(row => `
      <div class="option-share-item">
        <span>${escapeHtml(getOptionDisplayName(row.play_option, part))}</span>
        <strong>${formatOptionPercentage(row.percentage)}%</strong>
      </div>`).join('')}`;
}

export function renderRateComparisonRows(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return '<div class="empty-state">比較できる記録がありません</div>';
  }

  return rows.map(row => {
    const skillClass = `score-rank-${getSongSkillRank(Number(row.skill) || 0)}`;
    return `
      <div class="rate-row rate-rival-grid ${row.is_self ? 'self' : ''}">
        ${getClearLineMarkup(row.fc, row.achievement_rate)}
        <div class="rate-user-name" title="${escapeHtml(row.username)}">${escapeHtml(row.username)}${row.is_self ? '（自分）' : ''}</div>
        <div class="rate-rival-option">${getOptionBadgeMarkup(row.play_option)}</div>
        <div class="rate-value">${formatRate(row.achievement_rate)}%</div>
        <div class="rate-skill"><span class="dc-skill-value ${skillClass}">${formatSkill(row.skill)}</span></div>
      </div>`;
  }).join('');
}
