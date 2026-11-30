import { supabase } from './supabase.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js?v=17_0';

const USERNAME_DOMAIN = 'users.gd-pocket-board.local';


async function authRequest(path, body) {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error(
      payload?.msg ||
      payload?.message ||
      payload?.error_description ||
      payload?.error ||
      `Authentication failed (${response.status})`
    );
    error.code = payload?.code || payload?.error_code || '';
    error.status = response.status;
    throw error;
  }

  return payload;
}

function captchaSecurity(captchaToken) {
  const token = String(captchaToken || '').trim();
  if (!token) {
    const error = new Error('セキュリティ確認トークンを取得できませんでした。');
    error.code = 'captcha_token_missing';
    throw error;
  }
  return { captcha_token: token };
}

async function persistAuthSession(payload) {
  const accessToken = payload?.access_token;
  const refreshToken = payload?.refresh_token;
  if (accessToken && refreshToken) {
    const { data, error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken
    });
    if (error) throw error;
    return data;
  }
  return {
    user: payload?.user || null,
    session: null
  };
}

export function normalizeUsername(username) {
  return String(username ?? '').trim();
}

// 新規登録・ユーザー名変更に共通のユーザー名ポリシー。
// ログイン時は従来のvalidateUsernameを使用し、既存アカウントの互換性を維持する。
export function isEmailLikeUsername(username) {
  const normalized = normalizeUsername(username).normalize('NFKC').replace(/。/g, '.');
  return /^[^\s@]+@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(normalized);
}

export function validateUsername(username) {
  const clean = normalizeUsername(username);
  const length = Array.from(clean).length;
  if (length < 1 || length > 32) return false;
  if (/[\u0000-\u001F\u007F]/.test(clean)) return false;
  return true;
}

export function usernameInputError(username) {
  const clean = normalizeUsername(username);
  if (Array.from(clean).length < 1 || Array.from(clean).length > 32) {
    return 'ユーザー名は1〜32文字で入力してください。';
  }
  if (!validateUsername(clean)) {
    return 'ユーザー名に使用できない文字が含まれています。入力内容を確認してください。';
  }
  if (isEmailLikeUsername(clean)) {
    return 'ユーザー名にメールアドレス形式は使用できません。別のユーザー名を入力してください。';
  }
  return null;
}

// Supabase Edge FunctionのHTTPエラーはmessageだけでは詳細が分からないため
// レスポンス本文も取り出す。登録時のAuth APIエラーにも共用する。
export async function readUsernameError(error) {
  const fragments = [String(error?.message || ''), String(error?.code || '')];
  const status = Number(error?.context?.status || error?.status || 0);
  const context = error?.context;
  if (context && typeof context.clone === 'function' && typeof context.text === 'function') {
    try {
      const responseText = await context.clone().text();
      if (responseText) {
        let payload;
        try { payload = JSON.parse(responseText); } catch (_) { payload = responseText; }
        const collect = (value, depth = 0) => {
          if (depth > 3 || value == null) return;
          if (typeof value === 'string' || typeof value === 'number') fragments.push(String(value));
          else if (Array.isArray(value)) value.slice(0, 8).forEach(item => collect(item, depth + 1));
          else if (typeof value === 'object') {
            for (const key of ['error', 'message', 'details', 'hint', 'code', 'error_code', 'reason']) {
              if (Object.prototype.hasOwnProperty.call(value, key)) collect(value[key], depth + 1);
            }
          }
        };
        collect(payload);
      }
    } catch (_) { /* 本文取得失敗時はエラー本体だけで判定する */ }
  }
  return { message: fragments.join(' | '), status };
}

// 既知のユーザー名・認証・通信エラーのみを分類する。
// 未知のエラーはnullを返し、呼び出し元が処理に応じた案内を表示する。
export function usernameFailureNotice(detail, mode = 'rename') {
  const message = String(detail?.message || '');
  const lower = message.toLowerCase();
  const status = detail?.status;
  if (message.includes('メールアドレス形式') || lower.includes('email-like username') || lower.includes('email format')) {
    return 'ユーザー名にメールアドレス形式は使用できません。別のユーザー名を入力してください。';
  }
  if (/23505|unique_violation|duplicate key|duplicate|already (?:exists|registered|taken|in use)|username_taken|username_exists|name already|user already|\bconflict\b/.test(lower) ||
      /既に登録|すでに登録|既に使用|すでに使用|使用中|重複|同じユーザー名が存在/.test(message) || status === 409) {
    return 'そのユーザー名はすでに使用されています。別のユーザー名を入力してください。';
  }
  if (/1[〜～~\-]32|username.{0,24}(?:too long|too short|invalid.*length)|(?:too long|too short|invalid.*length).{0,24}username/.test(lower) || /ユーザー名.{0,20}(?:文字数|32文字|1文字以上)/.test(message)) {
    return 'ユーザー名は1〜32文字で入力してください。';
  }
  if (/control character|invalid_username|invalid username|invalid.*username.*format|invalid.*character/.test(lower) || /制御文字|使用できない文字|無効な文字|不正な文字/.test(message)) {
    return 'ユーザー名に使用できない文字が含まれています。入力内容を確認してください。';
  }
  if (status === 401 || /unauthorized|jwt expired|invalid jwt|session expired|not authenticated/.test(lower)) {
    return mode === 'register'
      ? '認証処理に失敗しました。画面を再読み込みしてからお試しください。'
      : 'ログインの有効期限が切れている可能性があります。再ログインしてから変更してください。';
  }
  if (status === 403 || /forbidden|permission denied|not allowed|not authorized/.test(lower)) {
    return mode === 'register'
      ? '新規登録が許可されていません。管理者へお問い合わせください。'
      : 'このアカウントではユーザー名を変更できません。管理者へお問い合わせください。';
  }
  if (status === 429 || /rate limit|too many requests/.test(lower)) {
    return '操作が集中しています。少し時間をおいてからお試しください。';
  }
  if (status >= 500 || /failed to fetch|networkerror|network request failed|fetch failed/.test(lower)) {
    return '通信またはサーバーで問題が発生しました。時間をおいて再度お試しください。';
  }
  return null;
}

function legacyUsernameToEmail(username) {
  const clean = normalizeUsername(username).toLowerCase();
  return `${clean}@${USERNAME_DOMAIN}`;
}

async function hashedUsernameToEmail(username) {
  const clean = normalizeUsername(username);
  const bytes = new TextEncoder().encode(clean);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
  return `u_${hex}@${USERNAME_DOMAIN}`;
}

export async function register(username, password, captchaToken) {
  const clean = normalizeUsername(username);
  const inputError = usernameInputError(clean);
  if (inputError) throw new Error(inputError);

  const email = await hashedUsernameToEmail(clean);
  const payload = await authRequest('signup', {
    email,
    password,
    data: { username: clean },
    gotrue_meta_security: captchaSecurity(captchaToken)
  });

  return await persistAuthSession(payload);
}

export async function login(username, password, getCaptchaToken, resetCaptcha) {
  const clean = normalizeUsername(username);
  if (!validateUsername(clean)) {
    throw new Error('アカウント名を入力してください。');
  }

  const isCaptchaError = error => {
    const text = `${error?.message || ''} ${error?.code || ''}`.toLowerCase();
    return text.includes('captcha');
  };

  const signIn = async email => {
    const captchaToken = await getCaptchaToken();

    try {
      const payload = await authRequest('token?grant_type=password', {
        email,
        password,
        gotrue_meta_security: captchaSecurity(captchaToken)
      });
      const data = await persistAuthSession(payload);
      return { data, error: null };
    } catch (error) {
      if (resetCaptcha) await resetCaptcha();
      return { data: null, error };
    }
  };

  // v15.3以降: 大文字小文字を区別したアカウント
  const hashedEmail = await hashedUsernameToEmail(clean);
  let result = await signIn(hashedEmail);
  if (!result.error) return result.data;
  if (isCaptchaError(result.error)) throw result.error;

  const firstError = result.error;

  // v13〜v15.2で作成した「大文字小文字を区別しないhash」アカウントとの互換性
  const oldCaseInsensitive = normalizeUsername(clean).toLowerCase();
  const bytes = new TextEncoder().encode(oldCaseInsensitive);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
  const oldHashedEmail = `u_${hex}@${USERNAME_DOMAIN}`;

  if (oldHashedEmail !== hashedEmail) {
    result = await signIn(oldHashedEmail);
    if (!result.error) return result.data;
    if (isCaptchaError(result.error)) throw result.error;
  }

  // v9以前に作った半角英数字ユーザーとの互換性
  if (/^[A-Za-z0-9_]{3,32}$/.test(clean)) {
    const legacyEmail = legacyUsernameToEmail(clean);
    result = await signIn(legacyEmail);
    if (!result.error) return result.data;
    if (isCaptchaError(result.error)) throw result.error;
  }

  throw firstError;
}

// アカウント切り替え用。現在のSupabaseセッションは変更せずに認証し、
// 切り替えに使用するセッション情報だけを返す。
// パスワードは保存しない。
export async function loginForAccountSwitch(username, password, getCaptchaToken, resetCaptcha) {
  const clean = normalizeUsername(username);
  if (!validateUsername(clean)) {
    throw new Error('アカウント名を入力してください。');
  }

  const isCaptchaError = error => {
    const text = `${error?.message || ''} ${error?.code || ''}`.toLowerCase();
    return text.includes('captcha');
  };

  const signIn = async email => {
    const captchaToken = await getCaptchaToken();
    try {
      const payload = await authRequest('token?grant_type=password', {
        email,
        password,
        gotrue_meta_security: captchaSecurity(captchaToken)
      });
      return { payload, error: null };
    } catch (error) {
      if (resetCaptcha) await resetCaptcha();
      return { payload: null, error };
    }
  };

  const hashedEmail = await hashedUsernameToEmail(clean);
  let result = await signIn(hashedEmail);
  if (result.error && isCaptchaError(result.error)) throw result.error;
  const firstError = result.error;

  if (result.error) {
    const oldCaseInsensitive = normalizeUsername(clean).toLowerCase();
    const bytes = new TextEncoder().encode(oldCaseInsensitive);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const hex = Array.from(new Uint8Array(digest))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
    const oldHashedEmail = `u_${hex}@${USERNAME_DOMAIN}`;

    if (oldHashedEmail !== hashedEmail) {
      result = await signIn(oldHashedEmail);
      if (result.error && isCaptchaError(result.error)) throw result.error;
    }
  }

  if (result.error && /^[A-Za-z0-9_]{3,32}$/.test(clean)) {
    result = await signIn(legacyUsernameToEmail(clean));
    if (result.error && isCaptchaError(result.error)) throw result.error;
  }

  if (result.error || !result.payload?.access_token || !result.payload?.refresh_token) {
    throw firstError || result.error || new Error('ログインに失敗しました。');
  }

  return {
    username: clean,
    access_token: result.payload.access_token,
    refresh_token: result.payload.refresh_token,
    user: result.payload.user || null
  };
}

export async function logout() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function changePassword(password) {
  const { data, error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
  return data;
}

export async function getSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}
