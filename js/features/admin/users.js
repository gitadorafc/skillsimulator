// 管理画面のユーザー一覧・削除・パスワード変更。
import { $, escapeHtml } from '../../utils/dom.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { currentUserId } from '../../core/session.js';
import { activeVersionId } from '../../core/version-and-instrument.js';
import { renderAdminUserList } from '../../admin-renderer.js';
import { accountAdmin, getAdminUsers } from '../../admin.js';
import { listUserSummaries } from '../../users.js';

export let adminUsers = [];
let adminSelectedUserIds = new Set();
let adminUserSort = { key: 'created_at', dir: 'desc' };
let adminPasswordUserId = null;

// 管理者用新UIに限定した短時間キャッシュ。旧UIの取得動作は変更しない。
const ADMIN_USER_LIST_CACHE_MS = 45 * 1000;
const ADMIN_USER_LIST_CACHE_LIMIT = 8;
const adminUserListCache = new Map();
const adminUserListPending = new Map();
let adminUserListCacheGeneration = 0;
let adminUserSearchTimer = null;

// Admin UI only: user-list sorting uses the same icon popover pattern as registered songs.
const adminUserFilterSlot = $('userListHeaderSlot');
const adminUserFilterButton = $('btnAdminUserFilters');

export function clearAdminUserListCache() {
  adminUserListCache.clear();
  adminUserListPending.clear();
  // 実行中の通信は中断せず、完了後に古い内容を保存しないよう世代を更新する。
  adminUserListCacheGeneration++;
}

export async function fetchAdminUserListCached(keyword, instrument, versionId, forceRefresh = false) {
  const key = JSON.stringify([currentUserId, keyword.trim(), instrument, versionId]);
  const now = Date.now();
  if (!forceRefresh) {
    const saved = adminUserListCache.get(key);
    if (saved && now - saved.storedAt < ADMIN_USER_LIST_CACHE_MS) return saved.rows;
    const pending = adminUserListPending.get(key);
    if (pending) return pending;
  }

  const generation = adminUserListCacheGeneration;
  const request = listUserSummaries(keyword, instrument, versionId).then(rows => {
    if (generation === adminUserListCacheGeneration) {
      // 同一条件のリクエストが新しく開始されていた場合は古い結果を保存しない。
      if (adminUserListPending.get(key) === request) {
        adminUserListCache.delete(key);
        adminUserListCache.set(key, { rows, storedAt: Date.now() });
        while (adminUserListCache.size > ADMIN_USER_LIST_CACHE_LIMIT) {
          adminUserListCache.delete(adminUserListCache.keys().next().value);
        }
      }
    }
    return rows;
  }).finally(() => {
    if (adminUserListPending.get(key) === request) adminUserListPending.delete(key);
  });
  adminUserListPending.set(key, request);
  return request;
}

function updateAdminUserSelectionUi() {
  const count = adminSelectedUserIds.size;
  const countEl = $('adminSelectedUserCount');
  if (countEl) countEl.textContent = String(count);
  const deleteButton = $('btnAdminDeleteSelectedUsers');
  if (deleteButton) deleteButton.disabled = count === 0;

}

export async function loadAdminUsers({ preserveScroll = false, showLoading = true } = {}) {
  $('adminBody').classList.remove('admin-body-table');
  const previousScrollTop = preserveScroll ? $('adminBody').scrollTop : 0;
  if (showLoading) $('adminBody').innerHTML = '<div class="empty-state">読み込み中...</div>';
  try {
    adminUsers = await getAdminUsers($('adminUserSearch').value, activeVersionId);
    const validIds = new Set(adminUsers.map(user => user.id));
    adminSelectedUserIds = new Set([...adminSelectedUserIds].filter(id => validIds.has(id)));
    const allowedKeys = new Set([
      'username', 'activity_level', 'last_open_at', 'last_update_at',
      'last_sign_in_at', 'created_at'
    ]);
    const key = allowedKeys.has(adminUserSort.key)
      ? adminUserSort.key
      : 'created_at';
    const direction = adminUserSort.dir === 'asc' ? 1 : -1;
    const activityScore = { E:1, D:2, C:3, B:4, A:5, S:6 };
    const sortedUsers = [...adminUsers].sort((a, b) => {
      if (key === 'username') {
        return String(a.username || '').localeCompare(
          String(b.username || ''), 'ja'
        ) * direction;
      }
      if (key === 'activity_level') {
        const difference = (activityScore[a.activity_level] || 0)
          - (activityScore[b.activity_level] || 0);
        if (difference) return difference * direction;
        return String(a.username || '').localeCompare(String(b.username || ''), 'ja');
      }
      const aTime = a[key] ? new Date(a[key]).getTime() : null;
      const bTime = b[key] ? new Date(b[key]).getTime() : null;
      if (aTime == null && bTime != null) return 1;
      if (aTime != null && bTime == null) return -1;
      if (aTime !== bTime) return ((aTime || 0) - (bTime || 0)) * direction;
      return String(a.username || '').localeCompare(String(b.username || ''), 'ja');
    });
    const formatAdminDate = value => value
      ? new Date(value).toLocaleString('ja-JP')
      : '記録なし';

    $('adminBody').innerHTML = renderAdminUserList({
      users: sortedUsers,
      formatDate: formatAdminDate,
      selectedUserIds: adminSelectedUserIds
    });
    updateAdminUserSelectionUi();
    if (preserveScroll) requestAnimationFrame(() => {
      $('adminBody').scrollTop = Math.min(previousScrollTop, Math.max(0, $('adminBody').scrollHeight - $('adminBody').clientHeight));
    });
  } catch (e) {
    $('adminBody').innerHTML = `<div class="empty-state">取得失敗: ${escapeHtml(e.message)}</div>`;
  }
}

function openAdminPassword(userId) {
  const user = adminUsers.find(u => u.id === userId);
  if (!user) return;
  adminPasswordUserId = userId;
  $('adminPasswordUsername').textContent = user.username;
  $('adminPasswordValue').value = '';
  $('adminPasswordMask').style.display = 'flex';
}

function closeAdminPassword() {
  $('adminPasswordMask').style.display = 'none';
  adminPasswordUserId = null;
}

async function submitAdminPassword() {
  const password = $('adminPasswordValue').value;
  if (password.length < 8) throw new Error('パスワードは8文字以上にしてください。');
  await accountAdmin('set_password', { target_user_id: adminPasswordUserId, password });
  closeAdminPassword();
  await showSiteDialog('パスワードを変更しました。', '変更完了');
}

export function setAdminUserFilterOpen(open) {
  if (!adminUserFilterSlot || !adminUserFilterButton) return;
  adminUserFilterSlot.classList.toggle('admin-user-filters-expanded', open);
  adminUserFilterButton.setAttribute('aria-expanded', String(open));
  adminUserFilterButton.setAttribute('aria-label', open ? 'フィルタを閉じる' : 'フィルタを開く');
}

// ユーザー管理の「削除」「PW変更」。
async function handleAdminUserClick(e) {
  const adminDeleteUser = e.target.closest('[data-admin-delete-user]');
  const adminResetUser = e.target.closest('[data-admin-reset-user]');

  if (adminDeleteUser) {
    const user = adminUsers.find(u => u.id === adminDeleteUser.dataset.adminDeleteUser);
    if (!user) return;
    if (!await showSiteConfirm(
      `ユーザー「${user.username}」を削除しますか？\n登録スコアも削除され、元に戻せません。`,
      'ユーザー削除',
      '削除する'
    )) return;
    try {
      const scrollTop = $('adminBody').scrollTop;
      await accountAdmin('delete_user', { target_user_id: user.id });
      adminSelectedUserIds.delete(user.id);
      $('adminBody').scrollTop = scrollTop;
      await loadAdminUsers({ preserveScroll: true, showLoading: false });
    } catch (e) {
      await showSiteDialog('ユーザー削除に失敗しました: ' + e.message, 'エラー');
    }
  }

  if (adminResetUser) {
    openAdminPassword(adminResetUser.dataset.adminResetUser);
  }
}

export function bindAdminUsersEvents() {
  $('adminUserSearch').addEventListener('input', () => {
    clearTimeout(adminUserSearchTimer);
    adminUserSearchTimer = setTimeout(loadAdminUsers,250);
  });
  $('adminUserSortKey')?.addEventListener('change', event => {
    const allowedKeys = new Set([
      'username', 'activity_level', 'last_open_at', 'last_update_at',
      'last_sign_in_at', 'created_at'
    ]);
    adminUserSort.key = allowedKeys.has(event.target.value)
      ? event.target.value
      : 'created_at';
    loadAdminUsers();
  });
  $('adminUserSortDir')?.addEventListener('change', event => {
    adminUserSort.dir = event.target.value === 'asc' ? 'asc' : 'desc';
    loadAdminUsers();
  });

  $('btnAdminDeleteSelectedUsers')?.addEventListener('click', async () => {
    const ids = [...adminSelectedUserIds];
    if (!ids.length) return;
    const targets = adminUsers.filter(user => adminSelectedUserIds.has(user.id));
    const names = targets.slice(0, 5).map(user => user.username).join('、');
    const suffix = targets.length > 5 ? ` ほか${targets.length - 5}人` : '';
    if (!await showSiteConfirm(
      `${targets.length}人のユーザーを削除します。\n${names}${suffix}\n登録スコアも削除され、元に戻せません。`,
      'ユーザー一括削除',
      '削除する'
    )) return;

    const button = $('btnAdminDeleteSelectedUsers');
    const originalText = button?.innerHTML || '';
    const scrollTop = $('adminBody').scrollTop;
    if (button) { button.disabled = true; button.textContent = '削除中...'; }
    try {
      for (const userId of ids) {
        await accountAdmin('delete_user', { target_user_id: userId });
        adminSelectedUserIds.delete(userId);
      }
      $('adminBody').scrollTop = scrollTop;
      await loadAdminUsers({ preserveScroll: true, showLoading: false });
    } catch (error) {
      await loadAdminUsers({ preserveScroll: true, showLoading: false });
      await showSiteDialog('ユーザー一括削除に失敗しました: ' + (error?.message || error), 'エラー');
    } finally {
      if (button) button.innerHTML = originalText;
      updateAdminUserSelectionUi();
    }
  });

  $('adminBody').addEventListener('change', event => {
    const checkbox = event.target.closest('[data-admin-select-user]');
    if (!checkbox) return;
    const userId = checkbox.dataset.adminSelectUser;
    if (checkbox.checked) adminSelectedUserIds.add(userId);
    else adminSelectedUserIds.delete(userId);
    updateAdminUserSelectionUi();
  });

  $('btnAdminPasswordCancel').addEventListener('click', closeAdminPassword);
  $('btnAdminPasswordSave').addEventListener('click', async () => {
    try {
      $('btnAdminPasswordSave').disabled = true;
      await submitAdminPassword();
    } catch (e) {
      await showSiteDialog('変更に失敗しました: ' + e.message, 'エラー');
    } finally {
      $('btnAdminPasswordSave').disabled = false;
    }
  });

  adminUserFilterButton?.addEventListener('click', event => {
    event.stopPropagation();
    setAdminUserFilterOpen(!adminUserFilterSlot.classList.contains('admin-user-filters-expanded'));
  });
  document.addEventListener('pointerdown', event => {
    if (adminUserFilterSlot?.classList.contains('admin-user-filters-expanded') && !adminUserFilterSlot.contains(event.target)) {
      setAdminUserFilterOpen(false);
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && adminUserFilterSlot?.classList.contains('admin-user-filters-expanded')) {
      setAdminUserFilterOpen(false);
      adminUserFilterButton?.focus();
    }
  });

  document.addEventListener('click', handleAdminUserClick);
}
