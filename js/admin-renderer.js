import { escapeHtml } from './utils/dom.js';
import { renderPagerControls } from './utils/pager.js';

export function renderAdminCsvVersionOptions(versions) {
  return [
    ...versions.map(version => `
      <option value="${version.id}">
        ${escapeHtml(version.name)}${version.is_current ? '（最新版）' : ''}
      </option>`),
    '<option value="__NEW__">＋ 新しいバージョンを追加</option>'
  ].join('');
}

export function renderAdminSongPickerOptions(rows) {
  return `
    <option value="">曲を選択（${rows.length}曲）</option>
    ${rows.map(row => `<option value="${escapeHtml(row.title)}">${escapeHtml(row.title)}</option>`).join('')}`;
}

const hasJacket = row => Boolean(row.jacket_image_url || row.jacket_storage_path);

const renderDragHandle = canDrag =>
  `<span class="admin-drag-handle ${canDrag ? '' : 'is-disabled'}" aria-hidden="true"></span>`;

const hasPosition = row => Boolean(row.initial_group) && row.official_order != null;

function renderMasterRowInputs(row, index, parts, formatLevel, canDrag) {
  const title = escapeHtml(row.title);
  return `
    <td class="master-title-cell">
      <div class="master-title-controls">
        ${renderDragHandle(canDrag && hasPosition(row))}
        <input type="text" data-master-title aria-label="曲名" value="${title}" placeholder="曲名">
        <button type="button" class="admin-btn ${hasJacket(row) ? '' : 'is-missing'}"
          data-admin-jacket-open="${index}" aria-label="${title}のジャケット画像を編集"
          >${hasJacket(row) ? '画像' : '画像なし'}</button>
      </div>
    </td>
    <td><input type="checkbox" data-master-hot aria-label="HOT" ${row.is_hot ? 'checked' : ''}></td>
    <td>
      <button type="button" class="admin-btn master-position-button ${hasPosition(row) ? '' : 'is-missing'}"
        data-admin-song-position="${index}" aria-label="${title}の並べる位置を変更"
        >${hasPosition(row) ? `${escapeHtml(row.initial_group)} ⇅` : '未設定'}</button>
    </td>
    ${parts.map((part, partIndex) => `
      <td class="${partIndex % 4 ? '' : 'master-part-start'}">
        <input type="text" inputmode="decimal" autocomplete="off" data-master-level="${part}" aria-label="${part}"
          value="${row.levels?.[part] != null ? formatLevel(row.levels[part]) : ''}" placeholder="-">
      </td>`).join('')}`;
}

export function renderAdminMasterTable({
  rows,
  totalCount,
  totalPages,
  currentPage,
  parts,
  canDrag,
  formatLevel
}) {
  return `
    <div class="admin-master-summary">
      <span>${totalCount.toLocaleString('ja-JP')}曲</span>
      <span>${currentPage + 1} / ${totalPages}ページ</span>
      <span class="admin-master-drag-note">${canDrag
        ? 'つまみをドラッグして、同じ頭文字の中で並び替え'
        : '検索や種別・画像の絞り込み中は、ドラッグで動かせません。'}</span>
    </div>
    <div class="admin-master-mobile-list">
      ${rows.map((row, index) => `
        <div class="admin-master-mobile-row" data-song-index="${index}">
        ${renderDragHandle(canDrag && hasPosition(row))}
        <button type="button" data-admin-master-mobile-open="${index}">
          <span class="admin-master-mobile-title">${escapeHtml(row.title)}</span>
          ${row.is_hot ? '<span class="admin-tag hot">HOT</span>' : ''}
          ${hasPosition(row) ? '' : '<span class="admin-master-missing">位置なし</span>'}
          ${hasJacket(row) ? '' : '<span class="admin-master-missing">画像なし</span>'}
          <span class="admin-chevron">›</span>
        </button>
        </div>`).join('')}
    </div>
    <table class="master-sheet" id="adminMasterTable">
      <colgroup>
        <col class="master-title-col"><col class="master-hot-col"><col class="master-position-col">
        ${parts.map(() => '<col class="master-level-col">').join('')}
        <col class="master-action-col">
      </colgroup>
      <thead>
        <tr>
          <th rowspan="2" class="master-title-cell">曲名・画像</th>
          <th rowspan="2">HOT</th>
          <th rowspan="2">位置</th>
          ${['DRUM', 'GUITAR', 'BASS'].map(label => `<th colspan="4" class="master-part-start">${label}</th>`).join('')}
          <th rowspan="2" class="master-action-cell">操作</th>
        </tr>
        <tr>
          ${parts.map((part, index) => `<th class="${index % 4 ? '' : 'master-part-start'}">${part.split('-')[0]}</th>`).join('')}
        </tr>
      </thead>
      <tbody>
        ${rows.map((row, index) => `
          <tr data-master-row="${index}" data-song-index="${index}" data-original-title="${escapeHtml(row.title)}">
            ${renderMasterRowInputs(row, index, parts, formatLevel, canDrag)}
            <td class="master-action-cell">
              <div class="master-row-actions">
                <button type="button" class="admin-btn primary" data-admin-save-master-row="${index}" disabled>保存</button>
                <button type="button" class="admin-btn admin-delete" data-admin-delete-master-row="${index}">削除</button>
              </div>
            </td>
          </tr>`).join('')}
      </tbody>
    </table>
    <div class="admin-master-pager">
      ${renderPagerControls({
        totalPages, currentPage, pageAttribute: 'data-admin-master-page',
        arrowClass: 'admin-master-arrow', jumpClass: 'admin-master-jump'
      })}
    </div>`;
}

export function renderAdminVersionList(versions) {
  return `
    <section class="admin-version-manager">
      <p class="admin-usage-note">▲▼で表示順を変えられます。使われていない過去のバージョンだけ削除できます。</p>
      <div class="admin-version-list">
        ${versions.map((version, index) => `
          <div class="admin-card admin-version-row" data-version-id="${escapeHtml(version.id)}">
            <div class="admin-version-info">
              <b>${escapeHtml(version.name)}</b>
              ${version.is_current ? '<span class="admin-tag">現在</span>' : ''}
              ${version.eamusement_slug ? `<small>${escapeHtml(version.eamusement_slug)}</small>` : ''}
            </div>
            <div class="admin-version-actions">
              <button type="button" class="admin-btn btn-version-up" aria-label="上へ" ${index === 0 ? 'disabled' : ''}>▲</button>
              <button type="button" class="admin-btn btn-version-down" aria-label="下へ" ${index === versions.length - 1 ? 'disabled' : ''}>▼</button>
              <button type="button" class="admin-btn btn-version-delete" ${version.is_current ? 'disabled title="現在のバージョンは削除できません"' : ''}>削除</button>
            </div>
          </div>`).join('')}
      </div>
    </section>`;
}

const renderList = (cards, emptyMessage, className = 'admin-list') => cards.length
  ? `<div class="${className}">${cards.join('')}</div>`
  : `<div class="empty-state">${emptyMessage}</div>`;

const hotLabel = isHot => isHot ? 'HOT' : 'OTHER';
const REPORTER_NAMES_SHOWN = 5;

function renderRequestReporters({ reporters, waiting_count: waiting }) {
  const names = reporters.slice(0, REPORTER_NAMES_SHOWN).map(escapeHtml).join('、');
  const more = reporters.length > REPORTER_NAMES_SHOWN ? ' ほか' : '';
  return `<span>${reporters.length}人から：${names}${more}</span>
    ${waiting ? `<span>保留中のスコア ${waiting}人</span>` : ''}`;
}

const renderRequestField = (id, label, name, control, className = '') => `
  <div class="${className}"><label for="request${name}_${id}">${label}</label>${control}</div>`;

const renderHotField = (id, selected) => renderRequestField(id, 'HOT / OTHER', 'Hot', `<select id="requestHot_${id}">
  ${[true, false].map(isHot => `<option value="${isHot}"${isHot === selected ? ' selected' : ''}>${hotLabel(isHot)}</option>`).join('')}
</select>`);

function renderRequestCard(request, { label, difference = '', chartText = '', fields, actions }) {
  return `
    <article class="admin-card" data-admin-request="${request.id}">
      <div class="admin-card-top">
        <div class="admin-card-title">${escapeHtml(request.title)}</div>
        <span class="admin-tag">${label}</span>
      </div>
      ${difference}
      <div class="admin-card-meta">
        ${chartText ? `<span>${chartText}</span>` : ''}
        <span>${escapeHtml(request.version_name)}</span>
        <span>${new Date(request.created_at).toLocaleString('ja-JP')}</span>
        ${renderRequestReporters(request)}
      </div>
      <div class="request-edit-fields">${fields}</div>
      <div class="admin-card-actions">
        ${actions}
        <button type="button" class="admin-btn admin-delete" data-admin-reject-request="${request.id}">却下</button>
      </div>
    </article>`;
}

// 曲データにない曲・譜面の依頼。1曲を1件にし、チェックした譜面をまとめて承認・却下する。
function renderNewSongRequest(request, parts, formatLevel) {
  const { id, charts } = request;
  const similar = request.similar_titles ?? [];
  const approveButton = (label, isHot, primary) => `
    <button type="button" class="admin-btn${primary ? ' primary' : ''}" data-admin-approve-request="${id}" data-hot="${isHot}">${label}</button>`;
  const chartRows = charts.map(({ part, levels }) => `
    <div class="request-chart" data-request-chart="${part}">
      <input type="checkbox" data-chart-checked aria-label="${part}を選ぶ" checked>
      <select data-chart-part aria-label="${part}の登録先のパート">
        ${parts.map(value => `<option value="${value}"${value === part ? ' selected' : ''}>${value}</option>`).join('')}
      </select>
      <input type="text" inputmode="decimal" autocomplete="off" data-chart-level aria-label="${part}の難易度" value="${formatLevel(levels[0].level)}">
      ${levels.length > 1 ? `<small>届いた難易度：${levels.map(({ level, count }) => `${formatLevel(level)}（${count}人）`).join('、')}</small>` : ''}
    </div>`).join('');
  // HOT / OTHER は、曲データに同じ曲があればそれに合わせ、同期で分かっていればその値を初めから選ぶ。
  const hotKnown = request.proposed_is_hot != null;
  const actions = request.song_exists || hotKnown
    ? approveButton('承認', '', true)
    : approveButton('OTHERで承認', false, true) + approveButton('HOTで承認', true, false);
  return renderRequestCard(request, {
    label: request.song_exists ? '譜面の追加' : '新規曲',
    fields: `
      ${renderRequestField(id, '登録する曲名', 'Title', `<input id="requestTitle_${id}" type="text" autocomplete="off" maxlength="255" value="${escapeHtml(request.title)}">`, 'request-title-field')}
      ${similar.length ? `<div class="request-title-field request-similar">
        <span>よく似た曲名が曲マスターにあります。同じ曲なら押してください。</span>
        ${similar.map(title => `<button type="button" class="admin-text-button" data-admin-request-title="${escapeHtml(title)}">${escapeHtml(title)}</button>`).join('')}
      </div>` : ''}
      <div class="request-title-field request-charts"><label>譜面と難易度</label>${chartRows}</div>
      ${!request.song_exists && hotKnown ? renderHotField(id, request.proposed_is_hot) : ''}`,
    actions
  });
}

// 曲データと公式の値の違い。
function renderDifferenceRequest(request, formatLevel) {
  const { id, kind, levels } = request;
  const hotDiffers = request.proposed_is_hot != null;
  // 曲データの値 → 公式の値
  const compare = (label, current, official) => `
    <div class="request-difference"><small>${label}</small>
      <span>曲データ <b>${current}</b></span><span aria-hidden="true">→</span><span>公式 <b>${official}</b></span></div>`;
  return renderRequestCard(request, {
    label: kind === 'hot' ? 'HOT / OTHERの違い' : '難易度の違い',
    difference: (kind === 'level' ? compare('難易度', formatLevel(request.current_level), formatLevel(levels[0].level)) : '')
      + (hotDiffers ? compare('区分', hotLabel(request.current_is_hot), hotLabel(request.proposed_is_hot)) : ''),
    chartText: request.parts.map(escapeHtml).join('、')
      + (levels.length > 1 ? `　届いた難易度：${levels.map(({ level, count }) => `${formatLevel(level)}（${count}人）`).join('、')}` : ''),
    fields: (kind === 'level' ? renderRequestField(id, '難易度', 'Level', `<input id="requestLevel_${id}" type="text" inputmode="decimal" autocomplete="off" value="${formatLevel(levels[0].level)}">`) : '')
      + (hotDiffers ? renderHotField(id, request.proposed_is_hot) : ''),
    actions: `<button type="button" class="admin-btn primary" data-admin-approve-request="${id}">承認</button>`
  });
}

export function renderAdminRequestList({ requests, parts, formatLevel }) {
  return renderList(requests.map(request => request.kind === 'new'
    ? renderNewSongRequest(request, parts, formatLevel)
    : renderDifferenceRequest(request, formatLevel)
  ), '未処理の登録依頼はありません');
}

// gf_skill が null の間は合計を集計中。幅が変わらないよう、見えない数字で場所だけ取る。
export function renderAdminUserSkills(user) {
  const value = skill => user.gf_skill == null
    ? '<span class="is-waiting">0000.00</span>'
    : `<span>${Number(skill || 0).toFixed(2)}</span>`;
  return `<b>GF</b>${value(user.gf_skill)}<b>DM</b>${value(user.dm_skill)}`;
}

export function renderAdminUserCard(user, { formatDate, selectedUserIds, openUserIds }) {
  const id = escapeHtml(user.id);
  const name = escapeHtml(user.username);
  const level = escapeHtml(user.activity_level || 'E');
  const isOpen = openUserIds.has(user.id);
  const lastOpen = formatDate(user.last_open_at);
  return `
    <article class="admin-card admin-user ${isOpen ? 'is-open' : ''}">
      <div class="admin-user-head">
        <label class="admin-user-select" aria-label="${name}を選択">
          <input type="checkbox" data-admin-select-user="${id}" ${selectedUserIds.has(user.id) ? 'checked' : ''}>
        </label>
        <button type="button" class="admin-user-toggle" data-admin-toggle-user="${id}" aria-expanded="${isOpen}">
          <span class="admin-activity-badge level-${level.toLowerCase()}">${level}</span>
          <span class="admin-user-name">${name}${user.board_posting_blocked ? '<span class="admin-tag">投稿禁止</span>' : ''}
            <small>アクセス ${lastOpen}</small></span>
          <span class="admin-user-skills">${renderAdminUserSkills(user)}</span>
          <span class="admin-chevron">›</span>
        </button>
      </div>
      <div class="admin-user-detail">
        <dl class="admin-user-dates">
          <div><dt>最終アクセス</dt><dd>${lastOpen}</dd></div>
          <div><dt>最終更新</dt><dd>${formatDate(user.last_update_at)}</dd></div>
          <div><dt>最終ログイン</dt><dd>${formatDate(user.last_sign_in_at)}</dd></div>
          <div><dt>登録日時</dt><dd>${formatDate(user.created_at)}</dd></div>
          <div><dt>直近7日</dt><dd>アクセス${Number(user.open_days_7) || 0}日・更新${Number(user.update_days_7) || 0}日</dd></div>
        </dl>
        <div class="admin-card-actions">
          <button type="button" class="admin-btn" data-user-open="${id}" data-user-name="${name}">スキル</button>
          <button type="button" class="admin-btn" data-admin-reset-user="${id}">PW変更</button>
          <button type="button" class="admin-btn" data-admin-board-block-user="${id}">${user.board_posting_blocked ? '禁止を解除' : '投稿禁止'}</button>
          <button type="button" class="admin-btn admin-delete" data-admin-delete-user="${id}">削除</button>
        </div>
      </div>
    </article>`;
}

export function renderAdminUserList(cards) {
  return `
    <details class="admin-help">
      <summary>${cards.length.toLocaleString('ja-JP')}人　アクティブ度の見方</summary>
      <ul>
        <li>S：7日連続更新</li><li>A：7日連続アクセス</li><li>B：更新＋通常利用</li>
        <li>C：更新のみ</li><li>D：登録後に利用</li><li>E：登録のみ</li>
      </ul>
    </details>
    ${renderList(cards, '該当するユーザーがいません', 'admin-user-list')}`;
}

function renderAdminUsageRow({ label, row }) {
  const rate = Number(row?.usage_rate || 0);
  return `
    <div class="admin-usage-row">
      <span>${escapeHtml(label)}</span>
      <small>${Number(row?.enabled_count || 0).toLocaleString('ja-JP')}人</small>
      <strong>${rate.toFixed(1)}%</strong>
      <div class="admin-usage-bar"><i style="width:${Math.min(100, Math.max(0, rate))}%"></i></div>
    </div>`;
}

export function renderAdminSettingUsage({
  trackedCount,
  totalUsers,
  booleanRows,
  optionRows
}) {
  return `
    <p class="admin-usage-note">全${totalUsers.toLocaleString('ja-JP')}人のうち、更新版を開いて設定を集計できた${trackedCount.toLocaleString('ja-JP')}人の割合です。</p>
    <section class="admin-usage-section">
      <h2>表示設定</h2>
      ${booleanRows.map(row => renderAdminUsageRow({ label: row.setting_label, row })).join('')}
    </section>
    <section class="admin-usage-section">
      <h2>GFのデフォルトオプション</h2>
      ${optionRows.map(row => renderAdminUsageRow({
        label: row.option_value === 'NORMAL' ? '正規' : row.option_value, row
      })).join('')}
    </section>`;
}

export function renderAdminFeedbackList({ items, showResolved, getUsername, formatDate }) {
  return renderList(items.map(item => {
    const isDone = item.status === 'resolved';
    const isBug = item.category === 'bug';
    return `
      <article class="admin-card">
        <div class="admin-card-top">
          <span class="feedback-category ${isBug ? 'bug' : 'request'}">${isBug ? '不具合' : '要望'}</span>
          <div class="admin-card-title">${escapeHtml(getUsername(item.user_id) || 'ユーザー')}</div>
        </div>
        <div class="admin-card-meta"><span>${formatDate(item.created_at)}</span></div>
        <div class="admin-card-text">${escapeHtml(item.message)}</div>
        ${(item.device_name || item.browser_name) ? `
          <div class="feedback-admin-env">
            機種名：${escapeHtml(item.device_name || '未入力')}<br>
            ブラウザ：${escapeHtml(item.browser_name || '未入力')}
          </div>` : ''}
        ${item.admin_reply ? `
          <div class="feedback-admin-replied">
            <b>返信済み</b>${item.replied_at ? `　${formatDate(item.replied_at)}` : ''}
            <p>${escapeHtml(item.admin_reply)}</p>
          </div>` : `
          <details class="feedback-admin-reply">
            <summary>返信を書く（1回だけ送れます）</summary>
            <textarea maxlength="2000" data-admin-feedback-reply-input="${item.id}" aria-label="返信内容" placeholder="返信内容"></textarea>
            <button type="button" class="admin-btn primary admin-btn-wide" data-admin-feedback-reply="${item.id}">返信する</button>
          </details>`}
        <div class="admin-card-actions">
          <button type="button" class="admin-btn" data-admin-feedback-status="${item.id}"
            data-feedback-next-status="${isDone ? 'new' : 'resolved'}">${isDone ? '未対応に戻す' : '対応済みにする'}</button>
          <button type="button" class="admin-btn admin-delete" data-admin-feedback-delete="${item.id}">削除</button>
        </div>
      </article>`;
  }), showResolved ? '対応済みの要望・不具合はありません' : '未対応の要望・不具合はありません');
}
