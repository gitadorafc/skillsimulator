// 管理画面の要望・不具合一覧。
import { $, escapeHtml } from '../../utils/dom.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { renderAdminFeedbackList } from '../../admin-renderer.js';
import { supabase } from '../../supabase.js';

let adminFeedback = [];

export async function loadAdminFeedback() {
  $('adminBody').classList.remove('admin-body-table');
  $('adminBody').innerHTML = '<div class="empty-state">読み込み中...</div>';

  try {
    const { data, error } = await supabase
      .from('user_feedback')
      .select('id,user_id,category,message,status,created_at,resolved_at,admin_reply,replied_at,device_name,browser_name')
      .order('created_at', { ascending: false })
      .limit(500);

    if (error) throw error;

    // 表示順:
    // 1. 未対応 最新 → 古い
    // 2. 対応済み 最新 → 古い
    adminFeedback = [...(data ?? [])].sort((a, b) => {
      const aDone = a.status === 'resolved' ? 1 : 0;
      const bDone = b.status === 'resolved' ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;

      const aTime = new Date(a.created_at || 0).getTime();
      const bTime = new Date(b.created_at || 0).getTime();
      return bTime - aTime;
    });

    const userIds = [...new Set(adminFeedback.map(row => row.user_id).filter(Boolean))];
    const usernameMap = new Map();

    if (userIds.length) {
      const { data: profiles, error: profileError } = await supabase
        .from('profiles')
        .select('id,username')
        .in('id', userIds);

      if (profileError) throw profileError;
      (profiles ?? []).forEach(profile => usernameMap.set(profile.id, profile.username));
    }

    $('adminBody').innerHTML = renderAdminFeedbackList({
      items: adminFeedback,
      getUsername: userId => usernameMap.get(userId),
      formatDate: value => new Date(value).toLocaleString('ja-JP')
    });
  } catch (e) {
    $('adminBody').innerHTML = `<div class="empty-state">取得失敗: ${escapeHtml(e.message)}</div>`;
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

  await loadAdminFeedback();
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
  await loadAdminFeedback();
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
  await loadAdminFeedback();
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
  document.addEventListener('click', handleAdminFeedbackClick);
}
