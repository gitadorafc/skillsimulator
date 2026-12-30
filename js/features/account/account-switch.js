// アカウント切り替え画面。
import { $ } from '../../utils/dom.js';
import { showSiteConfirm } from '../../core/dialogs.js';
import { currentUserId } from '../../core/session.js';
import { loginForAccountSwitch } from '../../auth.js';
import { getAuthCaptchaToken, prepareAuthCaptcha, resetAuthCaptcha } from '../../captcha.js';
import { supabase } from '../../supabase.js';
import { renderAccountSwitchRows } from '../../user-renderer.js';

const ADMIN_ACCOUNT_SWITCH_STORAGE_KEY = 'gitadora_admin_account_sessions_v1';

function readStoredAdminAccounts() {
  try {
    const parsed = JSON.parse(localStorage.getItem(ADMIN_ACCOUNT_SWITCH_STORAGE_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(account =>
      account &&
      account.userId &&
      account.username &&
      account.accessToken &&
      account.refreshToken
    );
  } catch (_) {
    return [];
  }
}

function writeStoredAdminAccounts(accounts) {
  const unique = new Map();
  for (const account of accounts ?? []) {
    if (!account?.userId) continue;
    unique.set(account.userId, account);
  }
  localStorage.setItem(
    ADMIN_ACCOUNT_SWITCH_STORAGE_KEY,
    JSON.stringify([...unique.values()].slice(-8))
  );
}

export function rememberAdminAccountSession(session, username = '') {
  if (!session?.user?.id || !session?.access_token || !session?.refresh_token) return;
  const accounts = readStoredAdminAccounts().filter(
    account => account.userId !== session.user.id
  );
  accounts.push({
    userId: session.user.id,
    username: String(username || session.user.user_metadata?.username || '').trim() || 'ユーザー',
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    updatedAt: Date.now()
  });
  writeStoredAdminAccounts(accounts);
}

function moveAccountSwitchCaptcha(toModal) {
  const wrap = $('authCaptchaWrap');
  const destination = toModal ? $('accountSwitchCaptchaHost') : $('authCaptchaHome');
  if (wrap && destination && wrap.parentElement !== destination) {
    destination.appendChild(wrap);
  }
}

function renderAccountSwitchList() {
  const target = $('accountSwitchList');
  if (!target) return;
  const accounts = readStoredAdminAccounts();
  target.innerHTML = renderAccountSwitchRows(accounts, currentUserId);
}

async function openAccountSwitch() {
  $('mypageModal').style.display = 'none';
  const { data } = await supabase.auth.getSession();
  if (data?.session) {
    rememberAdminAccountSession(data.session, $('headerUsername')?.textContent || '');
  }
  renderAccountSwitchList();
  $('accountSwitchUsername').value = '';
  $('accountSwitchPassword').value = '';
  $('accountSwitchStatus').textContent = '';
  $('accountSwitchMask').style.display = 'flex';
  moveAccountSwitchCaptcha(true);
  try {
    await prepareAuthCaptcha();
  } catch (error) {
    $('accountSwitchStatus').textContent = error?.message || 'セキュリティ確認を準備できませんでした。';
  }
}

export function closeAccountSwitch(returnToMyPage = false) {
  $('accountSwitchMask').style.display = 'none';
  $('accountSwitchPassword').value = '';
  moveAccountSwitchCaptcha(false);
  if (returnToMyPage) $('mypageModal').style.display = 'flex';
}

async function activateStoredAdminAccount(userId) {
  const account = readStoredAdminAccounts().find(item => item.userId === userId);
  if (!account) throw new Error('保存済みのユーザー情報が見つかりません。');

  const { data, error } = await supabase.auth.setSession({
    access_token: account.accessToken,
    refresh_token: account.refreshToken
  });
  if (error || !data?.session) {
    writeStoredAdminAccounts(
      readStoredAdminAccounts().filter(item => item.userId !== userId)
    );
    throw error || new Error('セッションの有効期限が切れています。再度追加してください。');
  }

  rememberAdminAccountSession(data.session, account.username);
  location.reload();
}

async function addAdminSwitchAccount() {
  const username = $('accountSwitchUsername').value.trim();
  const password = $('accountSwitchPassword').value;
  const button = $('btnAddSwitchAccount');
  const original = button.textContent;

  try {
    if (!username || !password) throw new Error('ユーザー名とパスワードを入力してください。');
    button.disabled = true;
    button.textContent = '確認中...';
    $('accountSwitchStatus').textContent = '';

    const result = await loginForAccountSwitch(
      username,
      password,
      getAuthCaptchaToken,
      resetAuthCaptcha
    );

    const candidate = {
      user: result.user,
      access_token: result.access_token,
      refresh_token: result.refresh_token
    };
    rememberAdminAccountSession(candidate, result.username);

    const { data, error } = await supabase.auth.setSession({
      access_token: result.access_token,
      refresh_token: result.refresh_token
    });
    if (error || !data?.session) throw error || new Error('ユーザーを切り替えられませんでした。');

    rememberAdminAccountSession(data.session, result.username);
    location.reload();
  } catch (error) {
    $('accountSwitchStatus').textContent = error?.message || 'ユーザーを追加できませんでした。';
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

export function bindAccountSwitchEvents() {
  $('btnMypageUserSwitch')?.addEventListener('click', openAccountSwitch);
  $('btnCloseAccountSwitch')?.addEventListener('click', () => closeAccountSwitch(true));
  $('accountSwitchMask')?.addEventListener('click', event => {
    if (event.target === $('accountSwitchMask')) closeAccountSwitch(true);
  });
  $('btnAddSwitchAccount')?.addEventListener('click', addAdminSwitchAccount);
  $('accountSwitchList')?.addEventListener('click', async event => {
    const switchButton = event.target.closest('[data-switch-admin-account]');
    const removeButton = event.target.closest('[data-remove-admin-account]');

    if (switchButton && !switchButton.disabled) {
      try {
        switchButton.disabled = true;
        switchButton.textContent = '切り替え中...';
        await activateStoredAdminAccount(switchButton.dataset.switchAdminAccount);
      } catch (error) {
        $('accountSwitchStatus').textContent = error?.message || 'ユーザーを切り替えられませんでした。';
        renderAccountSwitchList();
      }
      return;
    }

    if (removeButton) {
      const account = readStoredAdminAccounts().find(
        item => item.userId === removeButton.dataset.removeAdminAccount
      );
      const confirmed = await showSiteConfirm(
        `保存済みのユーザー「${account?.username || ''}」を切り替え一覧から削除しますか？\nアカウント本体や登録データは削除されません。`,
        '保存済みユーザーの削除',
        '削除する'
      );
      if (!confirmed) return;
      writeStoredAdminAccounts(
        readStoredAdminAccounts().filter(
          account => account.userId !== removeButton.dataset.removeAdminAccount
        )
      );
      renderAccountSwitchList();
    }
  });
}
