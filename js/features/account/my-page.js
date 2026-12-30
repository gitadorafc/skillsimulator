// マイページ（ユーザー名・パスワード・Xアカウント・退会）。
import { $ } from '../../utils/dom.js';
import { showSiteConfirm, showSiteDialog, showSitePrompt } from '../../core/dialogs.js';
import { closeMenu, openMenu, showMenuSaveStatus } from '../../core/menu.js';
import { getMyFeatureSettings } from '../../core/profile.js';
import { appState } from '../../core/state.js';
import { accountAdmin } from '../../admin.js';
import { changePassword, logout, readUsernameError, usernameFailureNotice, usernameInputError } from '../../auth.js';
import { supabase } from '../../supabase.js';
import { showAuth } from './auth-screen.js';

let adminMyPageRequest = 0;

function normalizeXIdInput(value) {
  let text = String(value || '').trim();
  if (!text) return '';

  text = text.replace(/^https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\//i, '');
  text = text.split(/[/?#]/)[0];
  text = text.replace(/^@+/, '').trim();

  if (!/^[A-Za-z0-9_]{1,15}$/.test(text)) {
    throw new Error('X IDは英数字と「_」のみ、15文字以内で入力してください。');
  }
  return text;
}

async function saveMyXId() {
  const button = $('btnSaveXId');
  const original = button.textContent;

  try {
    const xId = normalizeXIdInput($('mypageXIdInput').value);
    button.disabled = true;
    button.textContent = '保存中';

    const { error } = await supabase.rpc('set_my_x_id', {
      p_x_id: xId || null
    });
    if (error) throw error;

    $('mypageXIdInput').value = xId;
    showMenuSaveStatus('mypageSaveStatus', xId ? 'X IDを保存しました。' : 'X IDを削除しました。');
  } catch (e) {
    await showSiteDialog(e?.message || 'X IDの保存に失敗しました。', 'エラー');
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

async function openMyPage(fromMenu = false) {
  const request = ++adminMyPageRequest;
  appState.myPageOpenedFromMenu = Boolean(fromMenu);
  $('mypageModal').style.display = 'flex';
  const { data } = await supabase.auth.getUser();
  if (request !== adminMyPageRequest) return;
  $('mypageUsernameInput').value = data.user?.user_metadata?.username || $('headerUsername').textContent || '';
  $('newPassword').value = '';
  $('mypageXIdInput').value = '';
  if ($('mypageSaveStatus')) {
    $('mypageSaveStatus').textContent = '';
    delete $('mypageSaveStatus').dataset.state;
  }

  try {
    const settings = await getMyFeatureSettings();
    if (request !== adminMyPageRequest) return;
    $('mypageXIdInput').value = settings.x_id || '';
  } catch (e) {
    console.error('X ID取得失敗:', e);
  }
}

async function changeOwnUsername() {
  const username = $('mypageUsernameInput').value.trim();
  const inputError = usernameInputError(username);
  if (inputError) throw new Error(inputError);

  const data = await accountAdmin('rename_self', { username });
  $('mypageUsernameInput').value = data.username;
  $('headerUsername').textContent = data.username;
  $('authUsername').value = data.username;
  showMenuSaveStatus('mypageSaveStatus', 'ユーザー名を変更しました。次回から新しいユーザー名でログインしてください。');
}

export function closeMyPage(returnToPrevious = false) {
  adminMyPageRequest++;
  $('mypageModal').style.display = 'none';
  if (returnToPrevious && appState.myPageOpenedFromMenu) openMenu();
  appState.myPageOpenedFromMenu = false;
}

async function deleteOwnAccount() {
  const ok1 = await showSiteConfirm(
    'ユーザーを削除します。登録したスコアもすべて削除されます。よろしいですか？',
    'ユーザー削除',
    '次へ'
  );
  if (!ok1) return;

  const typed = await showSitePrompt(
    '確認のため「削除」と入力してください。',
    '最終確認',
    '削除する',
    '削除'
  );
  if (typed !== '削除') {
    if (typed !== null) await showSiteDialog('「削除」と入力してください。', '入力確認');
    return;
  }

  try {
    $('btnDeleteAccount').disabled = true;
    await accountAdmin('delete_self');
    try { await logout(); } catch (_) {}
    closeMyPage();
    appState.scores = [];
    showAuth('login');
    await showSiteDialog('ユーザーを削除しました。', '削除完了');
  } catch (e) {
    await showSiteDialog('ユーザー削除に失敗しました: ' + e.message, 'エラー');
  } finally {
    $('btnDeleteAccount').disabled = false;
  }
}

export function bindMyPageEvents() {
  $('btnCloseMypage').addEventListener('click', () => closeMyPage(true));

  $('btnDeleteAccount').addEventListener('click', deleteOwnAccount);
  $('btnChangeUsername').addEventListener('click', async () => {
    const button = $('btnChangeUsername');
    const originalText = button.textContent;

    try {
      button.disabled = true;
      button.textContent = '変更中';

      await changeOwnUsername();
    } catch (e) {
      // 入力エラーとEdge Function内の重複・認証・通信エラーを区別して案内する。
      const detail = await readUsernameError(e);
      await showSiteDialog(
        usernameFailureNotice(detail, 'rename') || 'ユーザー名を変更できませんでした。入力内容を確認し、再度お試しください。',
        'ユーザー名を変更できません'
      );
      console.warn('ユーザー名変更エラー:', { status: detail.status, error: e });
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  });

  $('btnLogout').addEventListener('click', async () => {
    try {
      closeMyPage();
      appState.scores = [];
      appState.editingScoreId = null;
      appState.selectedSong = null;
      await logout();
    } catch (e) {
      await showSiteDialog(e?.message || 'ログアウトに失敗しました。', 'エラー');
    }
  });

  $('btnChangePassword').addEventListener('click', async () => {
    const button = $('btnChangePassword');
    const originalText = button.textContent;

    try {
      const password = $('newPassword').value;

      if (password.length < 8) {
        throw new Error('パスワードは8文字以上で入力してください。');
      }

      button.disabled = true;
      button.textContent = '変更中';

      await changePassword(password);
      $('newPassword').value = '';

      showMenuSaveStatus('mypageSaveStatus', 'パスワードを変更しました。');
    } catch (e) {
      await showSiteDialog(e.message || 'パスワード変更に失敗しました。', 'エラー');
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  });

  $('btnMenuMypage').addEventListener('click', async () => { closeMenu(); await openMyPage(true); });

  $('btnSaveXId').addEventListener('click', saveMyXId);
}
