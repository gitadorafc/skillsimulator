// スキル対象曲の同期と、同期方法の案内画面。
import { $ } from '../../utils/dom.js';
import { PARTS, partsForInstrument } from '../../utils/song-constants.js';
import { showSiteDialog } from '../../core/dialogs.js';
import { closeMenu, openMenu } from '../../core/menu.js';
import { recordMyActivity } from '../../core/profile.js';
import { scrollMainPageTo } from '../../core/scroll.js';
import { appState } from '../../core/state.js';
import { switchTab } from '../../core/tabs.js';
import { activeVersionId, switchGameVersion } from '../../core/version-and-instrument.js';
import {
  buildSkillSyncBookmarklet, formatSkillSyncCountText, normalizeSkillSyncRecords
} from '../../skill-sync-data.js';
import { detectSkillSyncGuideBrowser, getSkillSyncVisualGuideMarkup } from '../../skill-sync-guide.js';
import { normalizeSongTitle } from '../../song-title.js';
import { loadScores } from '../records/record-list.js';
import { openSyncComparison, saveSkillHistoryAfterSync } from '../skill/skill-history.js';
import { closeModal } from '../records/score-form.js';
import { getEamusementSyncEntry, pendingSyncNotice, saveSyncRows } from './sync-common.js';
import { closeRateComparison } from '../users/rate-comparison.js';
import { closeUserDetail } from '../users/user-detail.js';

export function setSkillSyncStatus(message, state = '') {
  const el = $('skillSyncStatus');
  if (!el) return;
  el.textContent = String(message || '');
  el.className = `skill-sync-status ${state}`.trim();
}

export function captureSkillSyncHash() {
  if (!location.hash.startsWith('#skill-sync=')) return;
  try {
    const raw = decodeURIComponent(location.hash.slice('#skill-sync='.length));
    const payload = JSON.parse(raw);
    sessionStorage.setItem('gitadora_pending_skill_sync', JSON.stringify(payload));
  } catch (e) {
    console.error('skill sync hash parse error', e);
  } finally {
    history.replaceState(null, '', location.pathname + location.search);
  }
}

// 同期した機種のスキル履歴を自動保存する。noticeは完了のお知らせに足す文。
export async function saveSyncHistory(parts, scoresAreFresh) {
  const instruments = ['GF', 'DM'].filter(instrument =>
    partsForInstrument(instrument).some(part => parts.has(part)));
  // 最新のスコアを読み込めなかったときは、古い内容を保存しない。
  if (!scoresAreFresh) return { comparisons: [], notice: '\n\nスキル履歴は自動保存できませんでした。' };
  const { saved, failed, comparisons } = await saveSkillHistoryAfterSync(instruments);
  const lines = [];
  if (saved.length) lines.push(`${saved.join('・')}のスキル対象を履歴に保存しました。`);
  if (failed.length) lines.push(`${failed.join('・')}のスキル履歴は自動保存できませんでした。`);
  if (comparisons.length) lines.push('OKを押すと、前回の保存との比較を表示します。');
  return { comparisons, notice: lines.length ? `\n\n${lines.join('\n')}` : '' };
}

// 同期のあと、開いている画面を閉じてメインのスキル対象TOPへ戻す。
export function returnToSkillTop() {
  $('skillSyncMask').style.display = 'none';
  $('menuMask').style.display = 'none';
  closeModal();
  closeRateComparison();
  closeUserDetail();
  switchTab('SKILL');
  scrollMainPageTo(0);
}

export async function importSkillSyncRecords(payload) {
  if (appState.skillSyncInProgress) return;
  renderSkillSyncBrowserGuide();
  $('skillSyncMask').style.display = 'flex';

  const payloadSlug = String(payload?.eamusement_slug || '').trim();
  if (payloadSlug) {
    const payloadVersion = appState.gameVersions.find(version => version.eamusement_slug === payloadSlug);
    if (!payloadVersion) {
      setSkillSyncStatus('取得したGITADORAバージョンは、このアプリにまだ登録されていません。', 'error');
      return;
    }

    // 公式サイト側で取得したVERSIONを正とし、保存先の取り違えを防ぐ。
    if (payloadVersion.id !== activeVersionId) {
      await switchGameVersion(payloadVersion.id);
      $('versionSelect').value = payloadVersion.id;
    }
  }

  const records = Array.isArray(payload?.records) ? payload.records : [];
  if (!records.length) {
    setSkillSyncStatus('同期データを取得できませんでした。e-amusementへのログイン状態を確認してください。', 'error');
    return;
  }

  const rows = normalizeSkillSyncRecords(
    records,
    PARTS,
    normalizeSongTitle,
    { hotKnown: true }
  );
  if (!rows.length) {
    setSkillSyncStatus('有効な同期データがありませんでした。', 'error');
    return;
  }

  appState.skillSyncInProgress = true;
  $('skillSyncMask').style.display = 'flex';
  let completionMessage = '';
  let history = null;

  try {
    const { saved, requested, pending, skipped } = await saveSyncRows(rows, {
      onProgress: (start, end) =>
        setSkillSyncStatus(`同期中… ${start}〜${end} / ${rows.length}件`, 'running'),
      describeError: (error, start, end) => new Error(
        `${start}〜${end}件目の保存に失敗しました：${error.message || error}`, { cause: error }
      )
    });

    const [scoresAreFresh] = await Promise.all([loadScores({ fresh: true }), recordMyActivity('SYNC')]);
    history = await saveSyncHistory(new Set(rows.map(row => row.part)), scoresAreFresh);

    const countText = formatSkillSyncCountText(payload?.counts, rows.length);

    completionMessage =
      `取得: ${countText}\n` +
      `登録・更新: ${saved}件　登録依頼: ${requested}件${skipped ? `　スキップ: ${skipped}件` : ''}` +
      pendingSyncNotice(pending);
    setSkillSyncStatus(`同期完了\n${completionMessage}`, 'success');
  } catch (e) {
    console.error(e);
    setSkillSyncStatus(`同期に失敗しました: ${e?.message || e}`, 'error');
  } finally {
    appState.skillSyncInProgress = false;
  }

  if (completionMessage) {
    returnToSkillTop();
    await showSiteDialog(completionMessage + history.notice, '同期完了');
    if (history.comparisons.length) await openSyncComparison(history.comparisons);
  }
}

export async function processPendingSkillSync() {
  const raw = sessionStorage.getItem('gitadora_pending_skill_sync');
  if (!raw) return;
  sessionStorage.removeItem('gitadora_pending_skill_sync');
  try {
    await importSkillSyncRecords(JSON.parse(raw));
  } catch (e) {
    console.error(e);
    setSkillSyncStatus(`同期に失敗しました: ${e?.message || e}`, 'error');
  }
}

function renderSkillSyncBrowserGuide() {
  const guide = $('skillSyncBrowserGuide');
  const legacyGuide = $('skillSyncLegacyGuide');
  const visualGuide = $('skillSyncVisualGuide');
  if (!guide || !legacyGuide || !visualGuide) return;

  // ブラウザ別の図解を全ユーザーへ表示する。PC版Chromeは従来表示を使用。
  const browser = detectSkillSyncGuideBrowser();
  const useVisualGuide = browser === 'safari' || browser === 'chrome';
  legacyGuide.classList.toggle('hidden', useVisualGuide);
  visualGuide.classList.toggle('hidden', !useVisualGuide);
  $('skillSyncLegacyChromeNote')?.classList.toggle(
    'hidden',
    browser === 'other'
  );

  if (useVisualGuide) {
    visualGuide.innerHTML = getSkillSyncVisualGuideMarkup(browser);
    return;
  }

  guide.innerHTML =
    '1. 何でもいいので適当にブックマークを作ります。<br>' +
    '2. 「コードをコピー」を押し、1で作成したブックマークのURLの欄に貼り付けます。ブックマークの名前は分かりやすいように好きな文字でOKです👌';
}

function openSkillSyncDialog() {
  closeMenu();
  renderSkillSyncBrowserGuide();
  setSkillSyncStatus('');
  const title = $('skillSyncDialogTitle');
  const note = $('skillSyncDialogNote');
  if (title) title.textContent = '公式サイト同期';
  if (note) {
    note.innerHTML = '<strong>先にe-amusementへログインしてください。</strong><br>ブックマークを作るのは最初の1回だけです。2回目からは、公式サイトを開いてブックマークを押すだけです。';
  }
  const step3Note = $('skillSyncStep3Note');
  if (step3Note) {
    step3Note.textContent = '公式サイト上でGF / DMの対象を選び、「スキル対象のみ / 全曲（最高難易度のみ） / 全曲（全パート） / 全曲（難易度幅指定）」から同期内容を選択します。難易度幅はGF / DM別に指定できます。';
  }
  $('skillSyncMask').style.display = 'flex';
  const dialog = document.querySelector('#skillSyncMask .skill-sync-dialog');
  if (dialog) dialog.querySelector('.menu-screen-scroll').scrollTop = 0;
}

export function closeSkillSyncDialog(returnToMenu = false) {
  if (appState.skillSyncInProgress) return;
  $('skillSyncVisualGuide').querySelector('video')?.pause();
  $('skillSyncMask').style.display = 'none';
  if (returnToMenu) openMenu();
}

async function copySkillSyncCode() {
  try {
    // Android Chromeでは <a>.href を通すと、コード中の ' が %27 に変換される場合がある。
    // ブックマークレットはURL正規化せず、生のJavaScript文字列をそのままコピーする。
    const bookmarklet = buildSkillSyncBookmarklet();

    await navigator.clipboard.writeText(bookmarklet);
    setSkillSyncStatus('同期用コードをコピーしました。ブックマークのURL欄へ貼り付けてください。', 'success');
  } catch (e) {
    setSkillSyncStatus('コードのコピーに失敗しました。ブラウザのクリップボード権限を確認してください。', 'error');
  }
}

function openEamusementForSkillSync() {
  const entry = getEamusementSyncEntry();
  // 全ユーザーで名前付きタブを使う。公式サイト内を移動しても opener / window.name が維持され、
  // TOP・曲別成績・スキル対象ページのどこからでも同じ同期選択画面を利用できる。
  const popup = window.open(entry, 'gitadora-official-sync');
  if (!popup) {
    setSkillSyncStatus('ポップアップがブロックされました。ブラウザのポップアップ許可を確認してください。', 'error');
    return;
  }
  setSkillSyncStatus(
    'e-amusementを開きました。同期用ブックマークを実行すると、同期するデータを選択できます。',
    'running'
  );
}

export function bindSkillSyncEvents() {
  $('btnCloseSkillSync').addEventListener('click', () => {
    closeSkillSyncDialog(true);
  });

  $('skillSyncMask').addEventListener('click', e => {
    if (e.target === $('skillSyncMask') && !appState.skillSyncInProgress) {
      closeSkillSyncDialog();
    }
  });

  $('btnCopySkillSync').addEventListener('click', copySkillSyncCode);
  $('btnOpenEamusement').addEventListener('click', openEamusementForSkillSync);

  $('skillSyncVisualGuide').addEventListener('click', event => {
    const button = event.target.closest('[data-sync-guide-action]');
    if (!button) return;

    const action = button.dataset.syncGuideAction;
    if (action === 'copy') {
      copySkillSyncCode();
      return;
    }
    if (action === 'open') {
      openEamusementForSkillSync();
    }
  });

  $('btnMenuSkillSync').addEventListener('click', openSkillSyncDialog);
}
