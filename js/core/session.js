// 起動時の処理と、ログイン後のメイン画面の表示。
import { $, hide, show } from '../utils/dom.js';
import { finishAppLoading, setAppLoading } from './loading-screen.js';
import { recordMyActivity } from './profile.js';
import { applyAppScrollLayout } from './scroll.js';
import { appState } from './state.js';
import {
  activeVersionId, applyInstrumentUI, loadGameVersionOptions, updateDmBassMirrorFieldVisibility
} from './version-and-instrument.js';
import { isAdmin } from '../admin.js';
import { getSession } from '../auth.js';
import { supabase } from '../supabase.js';
import { closeAccountSwitch, rememberAdminAccountSession } from '../features/account/account-switch.js';
import { showRegistrationNoticeIfNeeded } from '../features/account/registration-notice.js';
import { checkAdminAccess, updateAdminUiVersion } from '../features/admin/admin-access.js';
import { closeAdmin } from '../features/admin/admin-screen.js';
import { clearAdminUserListCache } from '../features/admin/users.js';
import { tutorialController } from '../features/help/tutorial.js';
import {
  captureOfficialRankingTokenRequest, processOfficialRankingTokenRequest
} from '../features/ranking/official-ranking.js';
import { closeSkillTargetRanking } from '../features/ranking/skill-target-ranking.js';
import { closeSongPlayers } from '../features/users/song-players.js';
import { fetchMyScoreRows, loadScores } from '../features/records/record-list.js';
import { fetchTagData } from '../features/records/tags.js';
import {
  applyDisplayCustomization, applyLightMode, syncMyDisplaySettings
} from '../features/settings/display-settings.js';
import { closeSkillHistory } from '../features/skill/skill-history.js';
import { getAdminSongCatalogCached } from '../features/songs/song-catalog.js';
import { captureOfficialSyncBridgeRequest, processOfficialSyncBridgeRequest } from '../features/sync/official-sync.js';
import { captureSkillSyncHash, processPendingSkillSync } from '../features/sync/skill-sync.js';

export let currentUserId = null;

// 先に始めた通信が、使われる前に失敗しても未処理エラーにしない。失敗は使う側で受け取る。
function startEarly(promise) {
  promise.catch(() => {});
  return promise;
}

async function fetchCurrentUsername(session) {
  // ユーザー名変更後も常にprofiles側の最新値を表示
  try {
    const { data: profile } = await supabase
      .from('profiles')
      .select('username')
      .eq('id', session.user.id)
      .maybeSingle();
    if (profile?.username) return profile.username;
  } catch (e) {
    console.warn('プロフィール取得失敗:', e);
  }
  return session?.user?.user_metadata?.username || session?.user?.email?.split('@')[0] || '';
}

export async function showApp(session) {
  setAppLoading('データを読み込み中...');
  hide('introScreen');
  hide('authScreen');
  show('appScreen');
  applyAppScrollLayout(true);
  clearAdminUserListCache();
  currentUserId = session?.user?.id || null;

  // 互いに結果を待つ必要のない通信は、ここでまとめて始める。
  // スコアは前回のバージョンで先に取り始め、バージョンが変わっていれば loadScores() が取り直す。
  const adminCheck = startEarly(isAdmin());
  const tagData = startEarly(fetchTagData());
  const prefetchedScores = activeVersionId
    ? { versionId: activeVersionId, rows: startEarly(fetchMyScoreRows(activeVersionId)) }
    : null;
  const usernameRequest = fetchCurrentUsername(session);

  document.body.classList.remove('admin-new-ui');
  updateAdminUiVersion();
  await Promise.all([
    usernameRequest.then(username => { $('headerUsername').textContent = username; }),
    syncMyDisplaySettings(),
    loadGameVersionOptions()
  ]);
  setAppLoading('スキルデータを準備中...');
  await Promise.all([loadScores({ prefetched: prefetchedScores }), checkAdminAccess({ adminCheck, tagData })]);
  setAppLoading('画面を準備中...');
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  finishAppLoading();
  // 初期画面の構築とセッション確立が終わってからOPENを記録する。
  void recordMyActivity('OPEN');
  const versionForWarmup = activeVersionId;
  const warmup = () => {
    if (currentUserId && activeVersionId === versionForWarmup)
      void getAdminSongCatalogCached(versionForWarmup).catch(error =>
        console.warn('[admin catalog] preload failed:', error));
  };
  if ('requestIdleCallback' in window) requestIdleCallback(warmup, { timeout: 4000 });
  else setTimeout(warmup, 1600);
  requestAnimationFrame(() => {
    void tutorialController?.start();
    // 新規登録ユーザーはDB上で対象外。チュートリアル中の重複表示も防止する。
    void showRegistrationNoticeIfNeeded(currentUserId);
  });
}

export async function init() {
  setAppLoading('ログイン情報を確認中...');
  captureOfficialRankingTokenRequest();
  captureOfficialSyncBridgeRequest();
  captureSkillSyncHash();
  applyInstrumentUI();
  // Turnstile is initialized on demand by showAuth/openAccountSwitch.
  const session = await getSession();
  if (session) {
    await showApp(session);
    await processOfficialRankingTokenRequest();
    await processOfficialSyncBridgeRequest();
    await processPendingSkillSync();
  } else {
    applyLightMode(false);
    hide('authScreen');
    hide('appScreen');
    show('introScreen');
    finishAppLoading();
  }

  supabase.auth.onAuthStateChange(async (event, session) => {
    // 初期表示は上の getSession() で処理済み。
    // TOKEN_REFRESHED / USER_UPDATED では画面全体を再読込しない。
    if (event === 'SIGNED_IN' && session) {
      // 同じユーザーの認証更新では表示中の画面を作り直さない。
      if (currentUserId === session.user.id && !$('appScreen').classList.contains('hidden')) return;
      await showApp(session);
      await processOfficialRankingTokenRequest();
      await processOfficialSyncBridgeRequest();
      await processPendingSkillSync();
      return;
    }

    if (event === 'TOKEN_REFRESHED' && session && appState.adminEnabled) {
      rememberAdminAccountSession(
        session,
        $('headerUsername')?.textContent || ''
      );
      return;
    }

    if (event === 'SIGNED_OUT' || !session) {
      currentUserId = null;
      $('registrationNoticeMask').style.display = 'none';
      appState.registrationNoticeDisplayedFor = null;
      finishAppLoading();
      appState.adminEnabled = false;
          document.body.classList.remove('admin-new-ui');
      updateAdminUiVersion();
      applyAppScrollLayout(false);
      updateDmBassMirrorFieldVisibility();
      applyDisplayCustomization(false);
      applyLightMode(false);
      $('btnAdmin').classList.add('hidden');
      $('mypageUserSwitchBlock')?.classList.add('hidden');
      closeSkillTargetRanking();
      closeSongPlayers();
      closeSkillHistory();
      $('menuOfuseSupport')?.classList.add('hidden');
      closeAdmin();
      closeAccountSwitch();
      hide('authScreen');
      hide('appScreen');
      show('introScreen');
    }
  });
}

export function bindSessionEvents() {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && currentUserId) {
      void recordMyActivity('OPEN');
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !$('appScreen').classList.contains('hidden')) {
      loadScores({ silent: true }).catch(console.error);
    }
  });

  window.addEventListener('focus', () => {
    if (!$('appScreen').classList.contains('hidden')) {
      loadScores({ silent: true }).catch(console.error);
    }
  });
}
