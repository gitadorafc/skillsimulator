// 公式サイト側の画面と通信して行うスコア同期。
import { PARTS } from '../../utils/song-constants.js';
import { showSiteDialog } from '../../core/dialogs.js';
import { recordMyActivity } from '../../core/profile.js';
import { appState } from '../../core/state.js';
import { normalizeSkillSyncRecords } from '../../skill-sync-data.js';
import { normalizeSongTitle } from '../../song-title.js';
import { loadScores } from '../records/record-list.js';
import { openSyncComparison } from '../skill/skill-history.js';
import {
  importSkillSyncRecords, returnToSkillTop, saveSyncHistory, setSkillSyncStatus
} from './skill-sync.js';
import { EAMUSEMENT_ORIGIN, getEamusementSlug, pendingSyncNotice, saveSyncRows } from './sync-common.js';

let allScoreSyncPopup = null;
let allScoreSyncId = '';

let allScoreSyncTotals = { received: 0, saved: 0, requested: 0, pending: 0, skipped: 0 };
// 同一同期ID・送信番号は一度だけ保存し、再送には同じ結果を返す。
let allScoreChunkResults = new Map();
// 同期で受け取ったパート。履歴を自動保存する機種の判定に使う。
let allScoreSyncParts = new Set();

function beginAllScoreSync(syncId, source) {
  allScoreSyncId = syncId;
  allScoreSyncPopup = source;
  allScoreSyncParts = new Set();
  allScoreSyncTotals = { received: 0, saved: 0, requested: 0, pending: 0, skipped: 0 };
  allScoreChunkResults = new Map();
}

async function saveAllScoreSyncChunk(records) {
  const rows = normalizeSkillSyncRecords(records, PARTS, normalizeSongTitle);
  if (!rows.length) return { saved: 0, requested: 0, pending: 0, skipped: records.length || 0 };
  rows.forEach(row => allScoreSyncParts.add(row.part));
  return saveSyncRows(rows);
}

function normalizeOfficialSyncInstruments(value) {
  const source = Array.isArray(value) ? value : ['GF','DM'];
  return [...new Set(source.filter(item => item === 'GF' || item === 'DM'))];
}

function validateOfficialSyncRanges(payload, instruments) {
  if (payload?.mode !== 'range') return true;
  const validRange = (minValue, maxValue) => {
    const min = Number(minValue);
    const max = Number(maxValue);
    return Number.isFinite(min) && Number.isFinite(max) && min > 0 && max > 0 && min <= max;
  };
  if (instruments.includes('GF') && !validRange(payload.gfMinLevel, payload.gfMaxLevel)) return false;
  if (instruments.includes('DM') && !validRange(payload.dmMinLevel, payload.dmMaxLevel)) return false;
  return true;
}

async function handleOfficialSyncRequest(event) {
  if (event.origin !== EAMUSEMENT_ORIGIN) return;
  const data = event.data || {};
  if (data.type !== 'GITADORA_OFFICIAL_SYNC_REQUEST') return;

  const syncId = String(data.syncId || '');
  try {
    if (!/^[0-9a-f-]{36}$/i.test(syncId)) throw new Error('同期IDが不正です。');
    if (!['highest','all','range'].includes(data.mode)) throw new Error('同期モードが不正です。');
    if (String(data.slug || '') !== getEamusementSlug()) {
      throw new Error('選択中のGITADORAバージョンと公式サイトのバージョンが一致しません。');
    }
    const instruments = normalizeOfficialSyncInstruments(data.instruments);
    if (!instruments.length) throw new Error('GF / DM のどちらかを選択してください。');
    if (!validateOfficialSyncRanges(data, instruments)) throw new Error('難易度幅の指定が正しくありません。');

    beginAllScoreSync(syncId, event.source);
    setSkillSyncStatus('公式サイト側で全曲同期を開始しました。完了まで公式サイトの進捗画面を閉じないでください。', 'running');
    event.source?.postMessage({ type:'GITADORA_OFFICIAL_SYNC_READY', syncId }, EAMUSEMENT_ORIGIN);
  } catch (error) {
    event.source?.postMessage({
      type:'GITADORA_OFFICIAL_SYNC_READY',
      syncId,
      error:error?.message || String(error)
    }, EAMUSEMENT_ORIGIN);
  }
}

async function handleAllScoreSyncMessage(event) {
  if (event.origin !== EAMUSEMENT_ORIGIN) return;
  const data = event.data || {};
  if (!String(data.type || '').startsWith('GITADORA_ALL_SCORE_SYNC_')) return;
  if (!allScoreSyncId || data.syncId !== allScoreSyncId) return;
  if (allScoreSyncPopup && event.source !== allScoreSyncPopup) return;

  const payloadSlug = String(data.slug || '');
  if (payloadSlug && payloadSlug !== getEamusementSlug()) {
    event.source?.postMessage({ type:'GITADORA_ALL_SCORE_SYNC_ACK', syncId:allScoreSyncId, seq:data.seq, error:'選択中のGITADORAバージョンと公式サイトのバージョンが一致しません。' }, EAMUSEMENT_ORIGIN);
    return;
  }

  if (data.type === 'GITADORA_ALL_SCORE_SYNC_START') {
    appState.skillSyncInProgress = true;
    setSkillSyncStatus('公式サイトから全曲の達成率を取得しています…', 'running');
    return;
  }

  if (data.type === 'GITADORA_ALL_SCORE_SYNC_CHUNK') {
    const seq = data.seq;
    if (!Number.isSafeInteger(seq) || seq < 1) return;
    // postMessageによる再送は保存中にも到着する。Promiseを共有して二重保存を避ける。
    if (!allScoreChunkResults.has(seq)) {
      const records = Array.isArray(data.records) ? data.records : [];
      const task = (async () => {
        try {
          const result = await saveAllScoreSyncChunk(records);
          allScoreSyncTotals.received += records.length;
          allScoreSyncTotals.saved += result.saved;
          allScoreSyncTotals.requested += result.requested;
          allScoreSyncTotals.pending += result.pending;
          allScoreSyncTotals.skipped += result.skipped;
          setSkillSyncStatus(
            `登録中… 取得 ${allScoreSyncTotals.received}件 / 登録・更新 ${allScoreSyncTotals.saved}件` +
            (allScoreSyncTotals.requested ? ` / 登録依頼 ${allScoreSyncTotals.requested}件` : ''),
            'running'
          );
          return { error: null };
        } catch (error) {
          const message = error?.message || String(error);
          setSkillSyncStatus(`同期に失敗しました: ${message}`, 'error');
          appState.skillSyncInProgress = false;
          return { error: message };
        }
      })();
      allScoreChunkResults.set(seq, task);
    }
    const result = await allScoreChunkResults.get(seq);
    // 間に別の同期が始まっていた場合、古い同期へ応答しない。
    if (data.syncId !== allScoreSyncId) return;
    event.source?.postMessage({
      type:'GITADORA_ALL_SCORE_SYNC_ACK', syncId:allScoreSyncId, seq,
      ...(result.error ? { error:result.error } : {})
    }, EAMUSEMENT_ORIGIN);
    return;
  }

  // 公式サイト側で同期が止まった。それまでに届いた分は保存済みなので、画面に反映する。
  if (data.type === 'GITADORA_ALL_SCORE_SYNC_ABORT') {
    appState.skillSyncInProgress = false;
    allScoreSyncPopup = null;
    allScoreSyncId = '';
    setSkillSyncStatus(
      `同期に失敗しました: ${data.error || '不明なエラー'}` +
      (allScoreSyncTotals.saved ? `\n途中までの${allScoreSyncTotals.saved}件は登録しました。` : ''),
      'error'
    );
    await loadScores({ silent: true, fresh: true });
    return;
  }

  if (data.type === 'GITADORA_ALL_SCORE_SYNC_DONE') {
    let comparisons = [];
    try {
      const [scoresAreFresh] = await Promise.all([loadScores({ fresh: true }), recordMyActivity('SYNC')]);
      const summary = `同期完了：取得 ${allScoreSyncTotals.received}件 / 登録・更新 ${allScoreSyncTotals.saved}件` +
        (allScoreSyncTotals.requested ? ` / 登録依頼 ${allScoreSyncTotals.requested}件` : '') +
        (allScoreSyncTotals.skipped ? ` / スキップ ${allScoreSyncTotals.skipped}件` : '') +
        pendingSyncNotice(allScoreSyncTotals.pending);
      setSkillSyncStatus(summary, 'success');
      const history = await saveSyncHistory(allScoreSyncParts, scoresAreFresh);
      comparisons = history.comparisons;
      await showSiteDialog(summary + history.notice, '全曲同期完了');
    } finally {
      appState.skillSyncInProgress = false;
      allScoreSyncPopup = null;
    }
    if (comparisons.length) {
      returnToSkillTop();
      await openSyncComparison(comparisons);
    }
  }
}

export function captureOfficialSyncBridgeRequest() {
  if (!location.hash.startsWith('#official-sync-bridge=')) return;
  try {
    const raw = decodeURIComponent(location.hash.slice('#official-sync-bridge='.length));
    const payload = JSON.parse(raw);
    const instruments = normalizeOfficialSyncInstruments(payload?.instruments);
    if (/^gitadora_[a-z0-9_]+$/i.test(payload?.slug || '')
      && /^[0-9a-f-]{36}$/i.test(payload?.syncId || '')
      && ['highest','all','range'].includes(payload?.mode)
      && instruments.length
      && validateOfficialSyncRanges(payload, instruments)) {
      sessionStorage.setItem('gitadora_pending_official_sync_bridge', JSON.stringify({ ...payload, instruments }));
    }
  } catch (error) {
    console.error('official sync bridge parse failed:', error);
  } finally {
    history.replaceState(null, '', location.pathname + location.search);
  }
}

export async function processOfficialSyncBridgeRequest() {
  const raw = sessionStorage.getItem('gitadora_pending_official_sync_bridge');
  if (!raw) return;
  sessionStorage.removeItem('gitadora_pending_official_sync_bridge');
  let payload;
  try {
    payload = JSON.parse(raw);
    if (!window.opener) throw new Error('公式サイトとの接続が切れました。公式サイトから再実行してください。');
    if (String(payload.slug || '') !== getEamusementSlug()) {
      throw new Error('選択中のGITADORAバージョンと公式サイトのバージョンが一致しません。');
    }
    beginAllScoreSync(payload.syncId, window.opener);
    window.opener.postMessage({
      type:'GITADORA_OFFICIAL_SYNC_READY',
      syncId:payload.syncId
    }, EAMUSEMENT_ORIGIN);
  } catch (error) {
    window.opener?.postMessage({
      type:'GITADORA_OFFICIAL_SYNC_READY',
      syncId:payload?.syncId || '',
      error:error?.message || String(error)
    }, EAMUSEMENT_ORIGIN);
  }
}

export function bindOfficialSyncEvents() {
  window.addEventListener('message', handleOfficialSyncRequest);

  window.addEventListener('message', handleAllScoreSyncMessage);

  window.addEventListener('message', async event => {
    if (event.origin !== EAMUSEMENT_ORIGIN) return;
    if (event.data?.type !== 'GITADORA_SKILL_SYNC') return;
    await importSkillSyncRecords(event.data);
  });
}
