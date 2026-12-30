// ログイン・新規登録画面。
import { $, hide, show } from '../../utils/dom.js';
import { showSiteDialog } from '../../core/dialogs.js';
import { finishAppLoading } from '../../core/loading-screen.js';
import { showApp } from '../../core/session.js';
import { login, readUsernameError, register, usernameFailureNotice, usernameInputError } from '../../auth.js';
import { getAuthCaptchaToken, prepareAuthCaptcha, resetAuthCaptcha } from '../../captcha.js';

let currentAuthMode = 'login';

export async function showAuth(mode = 'login') {
  finishAppLoading();
  hide('introScreen');
  currentAuthMode = mode;
  hide('appScreen');
  show('authScreen');
  // 最初の画面の下のほうから開いても、入力欄の先頭が見えるようにする。
  window.scrollTo(0, 0);

  const isLogin = mode === 'login';
  $('authTitle').textContent = isLogin ? 'ログイン' : '新規登録';
  $('authSubmit').textContent = isLogin ? 'ログイン' : '登録する';
  $('authSwitch').textContent = isLogin ? '新規登録はこちら' : 'ログインはこちら';
  $('authSwitch').dataset.mode = isLogin ? 'register' : 'login';

  $('authPassword').required = true;
  $('authPassword').disabled = false;
  $('authPassword').value = '';
  $('authPassword').placeholder = isLogin ? 'パスワードを入力' : '8文字以上で設定';
  $('authPassword').autocomplete = isLogin ? 'current-password' : 'new-password';

  $('authPasswordConfirmGroup').classList.toggle('hidden', isLogin);
  $('authPasswordConfirm').required = !isLogin;
  $('authPasswordConfirm').value = '';
  $('authUsernamePrivacyNotice').classList.toggle('hidden', isLogin);
  $('authRegisterNotice').classList.toggle('hidden', isLogin);
  $('authPolicyNotice').classList.toggle('hidden', isLogin);

  // 認証画面を開くたびにTurnstileを1回だけ準備する。
  // prepareAuthCaptcha() 側が、既に描画済みなら reset を1回だけ実行する。
  // reset→prepare の二重resetはトークン競合の原因になるため行わない。
  try {
    await prepareAuthCaptcha();
  } catch (error) {
    console.error('Turnstile初期化エラー:', error);
  }
}

export function bindAuthScreenEvents() {
  $('authForm').addEventListener('submit', async e => {
    e.preventDefault();

    const mode = currentAuthMode;
    const username = $('authUsername').value.trim();
    const password = $('authPassword').value;
    const button = $('authSubmit');
    const defaultText = mode === 'register' ? '登録する' : 'ログイン';

    try {
      button.disabled = true;
      button.textContent = '確認中...';

      if (mode === 'register') {
        const inputError = usernameInputError(username);
        if (inputError) throw new Error(inputError);
        if (password.length < 8) throw new Error('パスワードは8文字以上で設定してください。');
        if (password !== $('authPasswordConfirm').value) {
          throw new Error('確認用パスワードが一致していません。');
        }

        // RLSにより未ログイン時のprofiles直接検索には依存しない。
        // 重複はSupabase Auth側の結果でも判定する。
        const captchaToken = await getAuthCaptchaToken();
        button.textContent = '登録中...';
        const result = await register(username, password, captchaToken);

        if (result.user && !result.session) {
          throw new Error('Supabase側でメール確認が有効です。Confirm email をOFFにしてください。');
        }
        if (result.session) await showApp(result.session);
      } else {
        button.textContent = 'ログイン中...';
        await login(username, password, getAuthCaptchaToken, resetAuthCaptcha);
      }
    } catch (e) {
      const message = e?.message || String(e);
      const lower = message.toLowerCase();
      const detail = await readUsernameError(e);
      const isCaptchaFailure = lower.includes('captcha') || message.includes('セキュリティ確認');
      const usernameNotice = mode === 'register' && !isCaptchaFailure
        ? usernameFailureNotice(detail, 'register') : null;

      if (usernameNotice) {
        await showSiteDialog(usernameNotice, '新規登録できません');
      } else if (mode === 'register' && message === 'パスワードは8文字以上で設定してください。') {
        await showSiteDialog(message, '新規登録できません');
      } else if (mode === 'register' && message === '確認用パスワードが一致していません。') {
        await showSiteDialog(message, '新規登録できません');
      } else if (mode === 'register' && message.includes('Confirm email')) {
        await showSiteDialog('現在、新規登録を完了できません。管理者へお問い合わせください。', '新規登録できません');
      } else if (lower.includes('captcha') || message.includes('セキュリティ確認')) {
        const authCode = e?.code ? `\nエラーコード: ${e.code}` : '';
        console.error('CAPTCHA認証エラー詳細:', {
          code: e?.code,
          message: e?.message,
          status: e?.status
        });
        await showSiteDialog(
          `セキュリティ確認に失敗しました。${authCode}\nCloudflareで成功表示でもこのエラーが続く場合は、Supabase側のCAPTCHA Secret Key設定を確認してください。`,
          'セキュリティ確認エラー'
        );
      } else {
        await showSiteDialog(
          mode === 'register'
            ? '新規登録に失敗しました。入力内容を確認して再度お試しください。'
            : 'ログインに失敗しました。ユーザー名またはパスワードを確認してください。',
          'エラー'
        );
        console.error(
          mode === 'register' ? '新規登録エラー:' : 'ログインエラー:',
          e
        );
      }

      // 失敗後は使い回さず、新しいTurnstileトークンを取得する。
      try { await resetAuthCaptcha(); } catch (captchaResetError) { console.error(captchaResetError); }
    } finally {
      button.disabled = false;
      if (!$('authScreen').classList.contains('hidden')) {
        button.textContent = defaultText;
      }
    }
  });

  $('authSwitch').addEventListener('click', () => { showAuth($('authSwitch').dataset.mode).catch(console.error); });

  document.querySelectorAll('[data-intro-auth]').forEach(button => {
    button.addEventListener('click', () => { showAuth(button.dataset.introAuth).catch(console.error); });
  });
}
