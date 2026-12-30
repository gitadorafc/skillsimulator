// ログイン中ユーザーの公開設定・表示設定の読み込みと、利用記録。
import { currentUserId } from './session.js';
import { supabase } from '../supabase.js';

export async function recordMyActivity(eventType = 'OPEN') {
  try {
    // 認証直後はSIGNED_INイベントとセッションの保存が並行する場合がある。
    // 匿名キーでRPCを呼ばないよう、送信直前に認証セッションを確認する。
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    const session = data?.session;
    if (!session?.access_token || !session?.user?.id || session.user.id !== currentUserId) return;

    const { error } = await supabase.rpc('record_my_activity', {
      p_event: String(eventType || 'OPEN').toUpperCase()
    });
    if (error) throw error;
  } catch (e) {
    // 活動記録は補助処理。記録失敗で画面表示・同期・編集を止めない。
    console.warn('activity record failed:', e);
  }
}

export async function getMyFeatureSettings() {
  const { data, error } = await supabase.rpc('get_my_feature_settings');
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return row || {
    registration_public: false,
    x_public: false,
    x_id: null
  };
}

export async function getUserPublicProfile(userId) {
  const { data, error } = await supabase.rpc('get_public_user_profile', {
    p_user_id: userId
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return row || {
    registration_public: false,
    x_public: false,
    x_id: null
  };
}
