import { getSkillColorRowByTotalValue } from './skill-colors.js';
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

// フルコンボの印。FCは銀、EXCは金の線を両端に引く（css/common/controls.css）。
export function getClearLineMarkup(fc, achievementRate = null) {
  const type = Number(achievementRate) === 100 ? 'EXC' : String(fc || '').toUpperCase();
  if (type !== 'FC' && type !== 'EXC') return '';
  return `<span class="clear-line clear-line-${type.toLowerCase()}" role="img" aria-label="${type}"></span>`;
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

