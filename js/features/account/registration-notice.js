// 登録曲の公開設定を確認するお知らせ。
import { $ } from '../../utils/dom.js';
import { currentUserId } from '../../core/session.js';
import { appState } from '../../core/state.js';
import { supabase } from '../../supabase.js';

// 公開確認は移行時点で対象になった既存ユーザーにだけ表示する。
let registrationNoticeChecking = false;

export async function showRegistrationNoticeIfNeeded(userId) {
  if (!userId || registrationNoticeChecking || appState.registrationNoticeDisplayedFor === userId) return;
  registrationNoticeChecking = true;
  try {
    const { data, error } = await supabase.rpc('get_my_registration_notice_status');
    if (error) throw error;
    if (currentUserId !== userId || data !== true) return;
    appState.registrationNoticeDisplayedFor = userId;
    $('registrationNoticeStatus').textContent = '';
    $('registrationNoticeMask').style.display = 'flex';
  } catch (error) {
    console.warn('登録曲公開確認の取得に失敗しました:', error);
  } finally {
    registrationNoticeChecking = false;
  }
}

async function completeRegistrationNotice(makePublic) {
  const yes = $('btnRegistrationNoticePublic');
  const no = $('btnRegistrationNoticePrivate');
  yes.disabled = no.disabled = true;
  $('registrationNoticeStatus').textContent = '保存中...';
  try {
    const { data, error } = await supabase.rpc('complete_my_registration_notice', { p_make_public: makePublic });
    if (error) throw error;
    if (data !== true) throw new Error('保存できませんでした。');
    $('registrationNoticeMask').style.display = 'none';
    $('registrationNoticeStatus').textContent = '';
  } catch (error) {
    $('registrationNoticeStatus').textContent = '保存に失敗しました。通信状態を確認して再度お試しください。';
    console.warn('登録曲公開確認の保存に失敗しました:', error);
  } finally {
    yes.disabled = no.disabled = false;
  }
}

export function bindRegistrationNoticeEvents() {
  $('btnRegistrationNoticePublic').addEventListener('click', () => void completeRegistrationNotice(true));
  $('btnRegistrationNoticePrivate').addEventListener('click', () => void completeRegistrationNotice(false));
}
