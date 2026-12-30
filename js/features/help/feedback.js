// 要望・不具合の送信画面。
import { $ } from '../../utils/dom.js';
import '../../utils/choice-buttons.js';
import { showSiteDialog } from '../../core/dialogs.js';
import { closeMenu, openMenu } from '../../core/menu.js';
import { syncGlobalModalScrollLock } from '../../core/scroll.js';
import { supabase } from '../../supabase.js';
import { renderFeedbackHistoryRows } from '../../user-renderer.js';

async function loadMyFeedbackHistory() {
  const target = $('feedbackHistory');
  if (!target) return;

  target.innerHTML = '<div class="feedback-history-empty">読み込み中...</div>';

  try {
    const { data, error } = await supabase.rpc('get_my_feedback_history');
    if (error) throw error;

    const rows = data ?? [];
    target.innerHTML = renderFeedbackHistoryRows(
      rows,
      value => new Date(value).toLocaleString('ja-JP')
    );
  } catch (e) {
    console.error('要望・不具合履歴取得エラー:', e);
    target.innerHTML = '<div class="feedback-history-empty">送信履歴の取得に失敗しました</div>';
  }
}

function openFeedback() {
  closeMenu();
  $('feedbackCategory').value = 'request';
  $('feedbackDevice').value = '';
  $('feedbackBrowser').value = '';
  $('feedbackMessage').value = '';
  $('feedbackStatus').textContent = '';
  $('feedbackMask').style.display = 'flex';
  loadMyFeedbackHistory();
}

function closeFeedback(returnToMenu = false) {
  $('feedbackMask').style.display = 'none';
  if (returnToMenu) openMenu();
}

async function submitFeedback() {
  const category = $('feedbackCategory').value;
  const deviceName = $('feedbackDevice').value.trim();
  const browserName = $('feedbackBrowser').value.trim();
  const message = $('feedbackMessage').value.trim();
  if (!message) {
    await showSiteDialog('内容を入力してください。', '入力エラー');
    return;
  }
  if (message.length > 2000) {
    await showSiteDialog('内容は2000文字以内で入力してください。', '入力エラー');
    return;
  }

  const button = $('btnSubmitFeedback');
  const original = button.textContent;
  try {
    button.disabled = true;
    button.textContent = '送信中';
    $('feedbackStatus').textContent = '';

    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) throw new Error('ログイン情報を取得できません。');

    const { error } = await supabase
      .from('user_feedback')
      .insert({
        user_id: userData.user.id,
        category,
        message,
        device_name: deviceName || null,
        browser_name: browserName || null
      });

    if (error) throw error;

    $('feedbackDevice').value = '';
    $('feedbackBrowser').value = '';
    $('feedbackMessage').value = '';
    await loadMyFeedbackHistory();
    await showSiteDialog('送信しました。送信履歴に追加しました。', '送信完了');
  } catch (e) {
    console.error('要望・不具合報告送信エラー:', e);
    $('feedbackStatus').textContent = '送信に失敗しました。';
    await showSiteDialog(e?.message || '送信に失敗しました。', 'エラー');
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

export function bindFeedbackEvents() {
  $('btnMenuFeedback').addEventListener('click', openFeedback);
  $('menuOfuseSupport')?.addEventListener('click', () => {
    closeMenu();
    $('supportMask').style.display = 'flex';
    requestAnimationFrame(syncGlobalModalScrollLock);
  });
  $('btnCloseSupport')?.addEventListener('click', () => {
    $('supportMask').style.display = 'none';
    openMenu();
    requestAnimationFrame(syncGlobalModalScrollLock);
  });

  $('btnCloseFeedback').addEventListener('click', () => closeFeedback(true));
  $('feedbackMask').addEventListener('click', e => {
    if (e.target === $('feedbackMask')) closeFeedback();
  });
  $('btnSubmitFeedback').addEventListener('click', submitFeedback);
}
