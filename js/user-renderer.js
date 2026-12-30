import { escapeHtml } from './utils/dom.js';

// 文字の☆は端末の書体で高さが変わるので、図形で描く。塗るかどうかは.favorite-toggle.activeで決まる。
const STAR_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.4l2.35 7.24h7.6l-6.15 4.47 2.35 7.24L12 16.87l-6.15 4.48 2.35-7.24L2.05 9.64h7.6z"/></svg>';

export function renderUserListRow({
  user,
  gfSkill,
  dmSkill,
  totalSkill,
  gfClass,
  dmClass,
  totalClass,
  rowRank,
  position,
  instrument,
  formatSkill
}) {
  // 未登録の0.00は数字に見せず「－」にする。
  const skillValue = (value, rankClass) => Number(value) > 0
    ? `<span class="user-list-skill-value ${rankClass}">${formatSkill(value)}</span>`
    : '<span class="user-list-skill-value is-empty">－</span>';
  const rivalLabel = `${instrument}ライバル`;

  return `
    <div class="user-list-row user-list-row-${rowRank}${user.is_self ? ' is-self' : ''}" data-user-open="${user.user_id}" data-user-name="${escapeHtml(user.username)}">
      <div class="user-list-position">${position ?? ''}</div>
      <div class="user-list-name">${escapeHtml(user.username)}${user.is_self ? '<span class="user-list-self">（自分）</span>' : ''}</div>
      <div class="user-list-skill user-list-gf" data-label="GF">${skillValue(gfSkill, gfClass)}</div>
      <div class="user-list-skill user-list-dm" data-label="DM">${skillValue(dmSkill, dmClass)}</div>
      <div class="user-list-skill user-list-total" data-label="合計">${skillValue(totalSkill, totalClass)}</div>
      ${user.is_self
        ? '<div></div>'
        : `<button class="favorite-toggle${user.is_favorite ? ' active' : ''}${user.favorite_pending ? ' pending' : ''}"
            data-favorite-user="${user.user_id}"
            data-favorite-instrument="${instrument}"
            ${user.favorite_pending ? 'disabled aria-busy="true"' : ''}
            aria-label="${escapeHtml(user.username)}を${user.is_favorite ? `${rivalLabel}から外す` : `${rivalLabel}に登録`}"
            title="${rivalLabel}">${STAR_ICON}</button>`}
    </div>`;
}

export function renderUserListHead({ key, dir }) {
  const columns = [['name', 'ユーザー名'], ['gf', 'GF'], ['dm', 'DM'], ['total', '合計']];
  return `<span></span>${columns.map(([column, label]) => {
    const active = column === key;
    return `<button type="button" data-user-sort="${column}" class="${active ? 'active' : ''}" aria-pressed="${active}">${label}${active ? `<span>${dir === 'asc' ? '▲' : '▼'}</span>` : ''}</button>`;
  }).join('')}<span></span>`;
}

// 一覧の上のHOT / OTHERなどのタブ。tabsは[値, 表示名, 曲数]の配列。
export function renderSongTabs(tabs, current) {
  return `<div class="song-tabs" data-current="${current}" role="group" aria-label="表示する曲">${tabs.map(([value, label, count]) =>
    `<button type="button" class="${value === current ? 'active' : ''}" aria-pressed="${value === current}" data-song-tab="${value}">${label} <small>${count}曲</small></button>`
  ).join('')}</div>`;
}

// currentTab: 1列表示のときに見せる枠（'HOT' / 'OTHER'）。横並び表示では両方見せる。
export function renderUserDetailSkillSections({ hotCards, otherCards, hotCount, otherCount, currentTab = 'HOT', emptyMessage = '記録がありません' }) {
  const section = (value, cards) => `
    <div class="sk-section skill-${value.toLowerCase()}-section${value === currentTab ? '' : ' song-tab-off'}" data-song-section="${value}"><h2>${value} Top25</h2><div class="list-container">
      ${cards || `<div class="empty-state">${emptyMessage}</div>`}
    </div></div>`;
  return renderSongTabs([['HOT', 'HOT', hotCount], ['OTHER', 'OTHER', otherCount]], currentTab)
    + section('HOT', hotCards) + section('OTHER', otherCards);
}

export function renderAccountSwitchRows(accounts, currentUserId) {
  if (!accounts.length) {
    return '<div class="account-switch-empty">保存済みのユーザーはありません。</div>';
  }

  return accounts.map(account => {
    const isCurrent = account.userId === currentUserId;
    return `
      <div class="account-switch-row${isCurrent ? ' current' : ''}">
        <div>
          <strong>${escapeHtml(account.username)}</strong>
          <small>${isCurrent ? '現在のアカウント' : '切り替え可能'}</small>
        </div>
        <div class="account-switch-actions">
          ${isCurrent ? '' : `<button type="button" class="btn-danger-wide account-switch-remove" data-remove-admin-account="${escapeHtml(account.userId)}">削除</button>`}
          <button type="button" class="app-primary-button" data-switch-admin-account="${escapeHtml(account.userId)}" ${isCurrent ? 'disabled' : ''}>
            ${isCurrent ? '使用中' : '切り替え'}
          </button>
        </div>
      </div>`;
  }).join('');
}

export function renderFeedbackHistoryRows(rows, formatDate) {
  return rows.map(item => {
    const categoryLabel = item.category === 'bug' ? '不具合' : '要望';
    const isDone = item.status === 'resolved';
    const reply = String(item.admin_reply || '').trim();

    return `
      <div class="feedback-history-card">
        <div class="feedback-history-top">
          <span class="feedback-category ${item.category === 'bug' ? 'bug' : 'request'}">${categoryLabel}</span>
          <span class="feedback-history-date">${formatDate(item.created_at)}</span>
        </div>
        <div class="feedback-history-message">${escapeHtml(item.message).replace(/\\n/g, '<br>')}</div>
        ${(item.device_name || item.browser_name) ? `
          <div class="feedback-history-env">
            <strong>ご利用環境</strong><br>
            機種名：${escapeHtml(item.device_name || '未入力')}<br>
            ブラウザ：${escapeHtml(item.browser_name || '未入力')}
          </div>
        ` : ''}
        ${reply ? `
          <div class="feedback-history-reply">
            <div class="feedback-history-reply-label">管理者からの返信</div>
            <div class="feedback-history-reply-message">${escapeHtml(reply).replace(/\\n/g, '<br>')}</div>
          </div>
        ` : ''}
        <div class="feedback-history-status">${reply ? '返信済み' : (isDone ? '対応済み' : '未対応')}</div>
      </div>`;
  }).join('') || '<div class="feedback-history-empty">送信履歴はありません</div>';
}

export function renderFavoriteRows({
  rows,
  instrument,
  getTotalSkillRank,
  formatSkill
}) {
  return rows.map(favorite => {
    const total = Number(favorite.total_skill);
    const hasSkill = Number.isFinite(total);
    const skillClass = hasSkill
      ? `score-rank-${getTotalSkillRank(total)}`
      : '';

    return `
      <div class="favorite-user-row" data-favorite-row="${favorite.favorite_user_id}">
        <button type="button"
          class="favorite-user-open"
          data-favorite-open="${favorite.favorite_user_id}"
          data-favorite-name="${escapeHtml(favorite.username)}"
          data-favorite-view-instrument="${instrument}">
          <span class="name">${escapeHtml(favorite.username)}</span>
          <span class="favorite-user-skill ${skillClass}">${hasSkill ? formatSkill(total) : '-'}</span>
        </button>
        <button type="button"
          class="remove"
          data-favorite-remove="${favorite.favorite_user_id}"
          data-favorite-instrument="${instrument}">削除</button>
      </div>`;
  }).join('') || `<div class="section-note">${instrument}ライバルはまだ登録されていません。</div>`;
}
