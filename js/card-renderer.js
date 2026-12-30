import { getSkillColorRowByTotalValue } from './skill-colors.js?v=4_14_33';
import { escapeHtml } from './utils/dom.js';

export function getSongSkillRank(skillValue) {
  // 曲別Skillは×50した値をTOTALスキル帯へ変換し、同じカラーテーブルを使う。
  return getSkillColorRowByTotalValue((Number(skillValue) || 0) * 50).rank;
}

export function getPartColorClass(part) {
  const value = String(part || '');
  if (value.startsWith('MAS')) return 'p-mas';
  if (value.startsWith('EXT')) return 'p-ext';
  if (value.startsWith('ADV')) return 'p-adv';
  if (value.startsWith('BSC')) return 'p-bsc';
  return '';
}

export function getFcBadgeMarkup(fc, achievementRate = null) {
  const rate = Number(achievementRate);
  const value = Number.isFinite(rate) && rate === 100
    ? 'EXC'
    : String(fc || '').toUpperCase();

  if (value !== 'FC' && value !== 'EXC') return '';
  const cls = value === 'EXC' ? 'exc' : 'fc';
  return `<span class="fc-unified-badge ${cls}">${value}</span>`;
}

export function getOptionBadgeMarkup(option) {
  const value = String(option || 'NORMAL').toUpperCase();
  if (value === 'NORMAL') return '';
  const cls =
    value === 'RAN' ? 'opt-ran' :
    value === 'SRA' ? 'opt-sra' :
    value === 'RAN+' ? 'opt-ran-plus' :
    value === 'SRA+' ? 'opt-sra-plus' :
    value === 'BASS_MIRROR' ? 'opt-bass-mirror' : '';
  if (!cls) return '';
  const label = value === 'BASS_MIRROR' ? 'B-MIR' : value;
  return `<span class="opt-badge ${cls}">${escapeHtml(label)}</span>`;
}

