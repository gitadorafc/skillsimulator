// 管理画面の要望・不具合一覧。
import { $ } from '../../utils/dom.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { renderAdminFeedbackList } from '../../admin-renderer.js';
import { supabase } from '../../supabase.js';
import { loadAdminBody, setAdminTabCount } from './admin-body.js';

export async function loadAdminFeedback({ quiet = false } = {}) {
  const filter = $('adminFeedbackFilter');
  filter.value ||= 'open';
  const showResolved = filter.value === 'resolved';
  const drafts = quiet ? collectReplyDrafts() : [];
  const shown = await loadAdminBody(async () => {
    const { data, error } = await supabase
      .from('user_feedback')
      .select('id,user_id,category,message,status,created_at,resolved_at,admin_reply,replied_at,device_name,browser_name')
      .order('created_at', { ascending: false })
      .limit(500);

    if (error) throw error;

    const all = data ?? [];
    setAdminTabCount('feedback', all.filter(row => row.status !== 'resolved').length);
    const items = all.filter(row => (row.status === 'resolved') === showResolved);

    const userIds = [...new Set(items.map(row => row.user_id).filter(Boolean))];
    const usernameMap = new Map();

    if (userIds.length) {
      const { data: profiles, error: profileError } = await supabase
        .from('profiles')
        .select('id,username')
        .in('id', userIds);

      if (profileError) throw profileError;
      (profiles ?? []).forEach(profile => usernameMap.set(profile.id, profile.username));
    }

    return renderAdminFeedbackList({
      items,
      showResolved,
      getUsername: userId => usernameMap.get(userId),
      formatDate: value => new Date(value).toLocaleString('ja-JP')
    });
  }, { quiet });
  if (shown) restoreReplyDrafts(drafts);
}

// 1件を処理して一覧を描き直しても、ほかの書きかけの返信は残す。
function collectReplyDrafts() {
  return [...document.querySelectorAll('[data-admin-feedback-reply-input]')]
    .filter(input => input.value.trim())
    .map(input => [input.dataset.adminFeedbackReplyInput, input.value]);
}

function restoreReplyDrafts(drafts) {
  for (const [id, value] of drafts) {
    const input = document.querySelector(`[data-admin-feedback-reply-input="${id}"]`);
    if (!input) continue;
    input.value = value;
    input.closest('details').open = true;
  }
}

async function replyAdminFeedbackOnce(id, reply) {
  const cleanReply = String(reply || '').trim();
  if (!cleanReply) throw new Error('返信内容を入力してください。');
  if (cleanReply.length > 2000) throw new Error('返信内容は2000文字以内にしてください。');

  const { data, error } = await supabase
    .from('user_feedback')
    .update({
      admin_reply: cleanReply,
      replied_at: new Date().toISOString()
    })
    .eq('id', id)
    .is('admin_reply', null)
    .select('id');

  if (error) throw error;
  if (!data?.length) {
    throw new Error('この報告には既に返信済みです。追加返信はできません。');
  }

  await loadAdminFeedback({ quiet: true });
}

async function updateAdminFeedbackStatus(id, status) {
  const payload = {
    status,
    resolved_at: status === 'resolved' ? new Date().toISOString() : null
  };

  const { error } = await supabase
    .from('user_feedback')
    .update(payload)
    .eq('id', id);

  if (error) throw error;
  await loadAdminFeedback({ quiet: true });
}

async function deleteAdminFeedback(id) {
  const ok = await showSiteConfirm(
    'この要望・不具合報告を削除しますか？\n削除したデータは元に戻せません。',
    '削除確認'
  );
  if (!ok) return;

  const { error } = await supabase
    .from('user_feedback')
    .delete()
    .eq('id', id);

  if (error) throw error;
  await loadAdminFeedback({ quiet: true });
}

// 要望・不具合一覧の「返信」「削除」「対応状況」ボタン。
async function handleAdminFeedbackClick(e) {
  const adminFeedbackReply = e.target.closest('[data-admin-feedback-reply]');
  const adminFeedbackDelete = e.target.closest('[data-admin-feedback-delete]');
  const adminFeedbackStatus = e.target.closest('[data-admin-feedback-status]');

  if (adminFeedbackReply) {
    const id = adminFeedbackReply.dataset.adminFeedbackReply;
    const input = document.querySelector(`[data-admin-feedback-reply-input="${id}"]`);
    const reply = input?.value || '';

    try {
      if (!reply.trim()) {
        await showSiteDialog('返信内容を入力してください。', '入力エラー');
        return;
      }

      const ok = await showSiteConfirm(
        'この内容で返信しますか？\n返信は1回のみで、送信後の変更・追加返信はできません。',
        '返信確認',
        '返信する'
      );
      if (!ok) return;

      adminFeedbackReply.disabled = true;
      await replyAdminFeedbackOnce(id, reply);
      await showSiteDialog('返信しました。', '返信完了');
    } catch (error) {
      await showSiteDialog(error?.message || '返信に失敗しました。', 'エラー');
      if (adminFeedbackReply.isConnected) adminFeedbackReply.disabled = false;
    }
    return;
  }

  if (adminFeedbackDelete) {
    try {
      adminFeedbackDelete.disabled = true;
      await deleteAdminFeedback(adminFeedbackDelete.dataset.adminFeedbackDelete);
    } catch (error) {
      await showSiteDialog(error?.message || '削除に失敗しました。', 'エラー');
    } finally {
      // キャンセル時は一覧を再描画しないため、押したボタンが残る。
      // その場合も必ず再度押せる状態へ戻す。
      if (adminFeedbackDelete.isConnected) {
        adminFeedbackDelete.disabled = false;
      }
    }
    return;
  }

  if (adminFeedbackStatus) {
    try {
      adminFeedbackStatus.disabled = true;
      await updateAdminFeedbackStatus(
        adminFeedbackStatus.dataset.adminFeedbackStatus,
        adminFeedbackStatus.dataset.feedbackNextStatus
      );
    } catch (error) {
      await showSiteDialog(error?.message || '更新に失敗しました。', 'エラー');
      adminFeedbackStatus.disabled = false;
    }
  }
}

export function bindAdminFeedbackEvents() {
  $('adminFeedbackFilter').addEventListener('change', () => loadAdminFeedback());
  document.addEventListener('click', handleAdminFeedbackClick);
}
