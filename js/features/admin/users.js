// 管理画面のユーザー一覧・削除・パスワード変更。
import { $ } from '../../utils/dom.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { currentUserId } from '../../core/session.js';
import { activeInstrument, activeVersionId } from '../../core/version-and-instrument.js';
import { renderAdminUserCard, renderAdminUserList, renderAdminUserSkills } from '../../admin-renderer.js';
import { ADMIN_ACCOUNT_LIMIT, accountAdmin, listAdminAccounts, mergeAdminUsers } from '../../admin.js';
import { listBoardUserStates } from '../../admin-board.js';
import { listUserSummaries } from '../../users.js';
import { loadAdminBody } from './admin-body.js';

export let adminUsers = [];
let adminSelectedUserIds = new Set();
const adminOpenUserIds = new Set();
let adminUserSort = { key: 'created_at', dir: 'desc' };
let adminPasswordUserId = null;

// 管理者用新UIに限定した短時間キャッシュ。旧UIの取得動作は変更しない。
const ADMIN_USER_LIST_CACHE_MS = 45 * 1000;
const ADMIN_USER_LIST_CACHE_LIMIT = 8;
const adminUserListCache = new Map();
const adminUserListPending = new Map();
let adminUserListCacheGeneration = 0;
let adminUserSearchTimer = null;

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
  $('btnAdminDeleteSelectedUsers')?.classList.toggle('hidden', count === 0);
}

const ACTIVITY_SCORE = { E: 1, D: 2, C: 3, B: 4, A: 5, S: 6 };
// toLocaleString は呼ぶたびに書式を作り直して遅いので、1つを使い回す。
const adminDateFormat = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'short', timeStyle: 'short' });
const formatAdminDate = value => value ? adminDateFormat.format(new Date(value)) : '記録なし';
const compareNames = new Intl.Collator('ja').compare;

// 取得済みの全ユーザー。検索と並べ替えは通信せず、ここから作り直す。
let loadedUsers = null; // { owner, versionId, users }
let accountLimitReached = false; // 1回で全員を取得できない人数になったら、検索はDBに任せる。
let isAdminUserViewCurrent = () => false;
let drawnCards = []; // 画面にあるカード。[{ id, frame, skills }]

function sortAdminUsers(users) {
  const { key } = adminUserSort;
  const direction = adminUserSort.dir === 'asc' ? 1 : -1;
  const valueOf = {
    username: () => null,
    activity_level: user => ACTIVITY_SCORE[user.activity_level] || 0
  }[key] || (user => user[key] ? new Date(user[key]).getTime() : null);
  return users
    .map(user => ({ user, name: String(user.username || ''), value: valueOf(user) }))
    .sort((a, b) => {
      if (key === 'username') return compareNames(a.name, b.name) * direction;
      if (a.value == null && b.value != null) return 1;
      if (a.value != null && b.value == null) return -1;
      if (a.value !== b.value) return (a.value - b.value) * direction;
      return compareNames(a.name, b.name);
    })
    .map(entry => entry.user);
}

function drawAdminUsers() {
  const keyword = $('adminUserSearch').value.trim().toLowerCase();
  adminUsers = loadedUsers.users.filter(user => String(user.username || '').toLowerCase().includes(keyword));
  const validIds = new Set(adminUsers.map(user => user.id));
  adminSelectedUserIds = new Set([...adminSelectedUserIds].filter(id => validIds.has(id)));

  const options = { formatDate: formatAdminDate, selectedUserIds: adminSelectedUserIds, openUserIds: adminOpenUserIds };
  const waitingSkills = renderAdminUserSkills({ gf_skill: null });
  const cards = sortAdminUsers(adminUsers).map(user => {
    const skills = renderAdminUserSkills(user);
    const frame = renderAdminUserCard({ ...user, gf_skill: null }, options);
    return { id: user.id, skills, frame, html: () => frame.replace(waitingSkills, skills) };
  });

  const body = $('adminBody');
  const list = body.querySelector('.admin-user-list');
  const sameOrder = list && cards.length === drawnCards.length
    && cards.every((card, index) => card.id === drawnCards[index].id);
  if (sameOrder) {
    // 並びが同じなら変わった所だけ直し、スクロール位置と押しかけのボタンを保つ。
    [...list.children].forEach((element, index) => {
      const card = cards[index];
      const drawn = drawnCards[index];
      if (card.frame !== drawn.frame) element.outerHTML = card.html();
      else if (card.skills !== drawn.skills) element.querySelector('.admin-user-skills').innerHTML = card.skills;
    });
  } else {
    body.innerHTML = renderAdminUserList(cards.map(card => card.html()));
  }
  drawnCards = cards;
  updateAdminUserSelectionUi();
}

// 検索・並べ替え。取得済みの一覧があれば通信しない。
function refilterAdminUsers() {
  if (loadedUsers && !accountLimitReached) {
    if (!isAdminUserViewCurrent()) return;
    $('adminBody').scrollTop = 0;
    drawAdminUsers();
  } else {
    loadAdminUsers();
  }
}

// 前回の一覧があれば先に見せてから取り直す。refresh は「再読み込み」用で、スキルも必ず取り直す。
export async function loadAdminUsers({ quiet = false, refresh = false } = {}) {
  const versionId = activeVersionId;
  const owner = currentUserId;
  if (loadedUsers?.owner !== owner || loadedUsers.versionId !== versionId) loadedUsers = null;

  const loaded = await loadAdminBody(async isCurrent => {
    isAdminUserViewCurrent = isCurrent;
    if (loadedUsers && !quiet && !refresh && !accountLimitReached) drawAdminUsers();

    const show = (accounts, summaries, boardStates) => {
      const users = mergeAdminUsers(accounts, summaries ?? [], boardStates);
      if (!summaries) {
        const previous = new Map((loadedUsers?.users ?? []).map(user => [user.id, user]));
        users.forEach(user => {
          user.gf_skill = previous.get(user.id)?.gf_skill ?? null;
          user.dm_skill = previous.get(user.id)?.dm_skill ?? null;
        });
      }
      loadedUsers = { owner, versionId, users };
      drawAdminUsers();
    };

    const keyword = accountLimitReached ? $('adminUserSearch').value : '';
    let summaries = null;
    const summariesRequest = fetchAdminUserListCached(keyword, activeInstrument, versionId, refresh)
      .then(rows => { summaries = rows; });
    summariesRequest.catch(() => {}); // 失敗は下の await で扱う。
    const [accounts, boardStates] = await Promise.all([listAdminAccounts(keyword), listBoardUserStates()]);
    if (!isCurrent()) return;
    if (!accountLimitReached && accounts.length >= ADMIN_ACCOUNT_LIMIT) {
      accountLimitReached = true;
      if ($('adminUserSearch').value.trim()) return loadAdminUsers({ quiet, refresh });
    }

    // スキルの集計だけ時間がかかるので、届いていなければ先に一覧を出す。
    if (!summaries) {
      show(accounts, null, boardStates);
      await summariesRequest;
      if (!isCurrent()) return;
    }
    show(accounts, summaries, boardStates);
  }, { quiet });
  if (!loaded && isAdminUserViewCurrent()) loadedUsers = null; // 失敗後の検索では取得し直す。
  updateAdminUserSelectionUi();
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

// ユーザー管理の行の開閉と「削除」「PW変更」。
async function handleAdminUserClick(e) {
  const toggle = e.target.closest('[data-admin-toggle-user]');
  if (toggle) {
    const id = toggle.dataset.adminToggleUser;
    const isOpen = toggle.closest('.admin-user').classList.toggle('is-open');
    toggle.setAttribute('aria-expanded', String(isOpen));
    if (isOpen) adminOpenUserIds.add(id);
    else adminOpenUserIds.delete(id);
    return;
  }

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
      await accountAdmin('delete_user', { target_user_id: user.id });
      adminSelectedUserIds.delete(user.id);
      await loadAdminUsers({ quiet: true });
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
    adminUserSearchTimer = setTimeout(refilterAdminUsers, 100);
  });
  $('adminUserSortKey')?.addEventListener('change', event => {
    const allowedKeys = new Set([
      'username', 'activity_level', 'last_open_at', 'last_update_at',
      'last_sign_in_at', 'created_at'
    ]);
    adminUserSort.key = allowedKeys.has(event.target.value)
      ? event.target.value
      : 'created_at';
    refilterAdminUsers();
  });
  $('adminUserSortDir')?.addEventListener('change', event => {
    adminUserSort.dir = event.target.value === 'asc' ? 'asc' : 'desc';
    refilterAdminUsers();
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
    if (button) { button.disabled = true; button.textContent = '削除中...'; }
    try {
      for (const userId of ids) {
        await accountAdmin('delete_user', { target_user_id: userId });
        adminSelectedUserIds.delete(userId);
      }
      await loadAdminUsers({ quiet: true });
    } catch (error) {
      await loadAdminUsers({ quiet: true });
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

  document.addEventListener('click', handleAdminUserClick);
}
