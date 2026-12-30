import { escapeHtml } from './utils/dom.js';

export function formatSkillHistoryDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function serializeSkillHistoryRow(row) {
  return {
    title: String(row?.title || ''),
    part: String(row?.part || ''),
    level: Number(row?.level) || 0,
    achievement_rate: Number(row?.achievement_rate) || 0,
    skill: Number(row?.skill) || 0,
    fc: row?.fc ? String(row.fc) : null,
    play_option: String(row?.play_option || 'NORMAL'),
    is_hot: Boolean(row?.is_hot)
  };
}

// 合計スキル値と、対象曲（曲名・パート・スキル値）がすべて同じか。並び順の違いは無視する。
export function isSameSkillTarget(a, b) {
  const signature = target => JSON.stringify([
    Number(target.total).toFixed(2),
    ...[...target.hotRows, ...target.otherRows]
      .map(row => `${row.title}\u0000${row.part}\u0000${Number(row.skill).toFixed(2)}`)
      .sort()
  ]);
  return signature(a) === signature(b);
}

export const CURRENT_HISTORY_ID = 'current';

const skillValue = (total, getTotalSkillRank) =>
  `<strong class="skill-history-value score-rank-${getTotalSkillRank(total)}">${Number(total).toFixed(2)}</strong>`;

// 行の左側。全体が、比較するものを選ぶボタンになる。
const selectButton = (id, content) => `
      <button type="button" class="skill-history-select" role="checkbox" aria-checked="false" data-select-skill-history="${escapeHtml(id)}">
        <span class="skill-history-check" aria-hidden="true"></span>
        <span class="skill-history-summary">${content}</span>
      </button>`;

// 「現在」の行。entriesが2件（GFとDM）のときは、比較の選択はできない。
export function renderCurrentSkillRow(entries, getTotalSkillRank) {
  const summary = entries.length === 1
    ? selectButton(CURRENT_HISTORY_ID, `
          <span class="skill-history-date">現在</span>
          ${skillValue(entries[0].total, getTotalSkillRank)}`)
    : `
      <div class="skill-history-both">${entries.map(({ instrument, total }) => `
        <span class="skill-history-date">${instrument} 現在</span>${skillValue(total, getTotalSkillRank)}`).join('')}
      </div>`;
  return `
    <div class="skill-history-row skill-history-current">${summary}
      <button type="button" data-current-skill-action="save">保存</button>
      <button type="button" class="skill-history-share" data-current-skill-action="share">共有</button>
    </div>`;
}

// 参照中のバージョンと違う履歴にだけ、バージョン名を添える。
export function renderSkillHistoryRows(rows, getTotalSkillRank, activeVersionName) {
  if (!rows.length) {
    return '<div class="skill-history-empty">保存した履歴はありません。</div>';
  }

  return rows.map(row => `
    <div class="skill-history-row">${selectButton(row.snapshot_id, `
          <span class="skill-history-date">${escapeHtml(formatSkillHistoryDate(row.saved_at))}</span>
          ${skillValue(row.total_skill, getTotalSkillRank)}
          ${row.version_name === activeVersionName ? '' : `<span class="skill-history-version">${escapeHtml(row.version_name)}</span>`}`)}
      <button type="button" data-open-skill-history="${escapeHtml(row.snapshot_id)}">表示</button>
      <button type="button" class="skill-history-delete" data-delete-skill-history="${escapeHtml(row.snapshot_id)}">削除</button>
    </div>
  `).join('');
}
