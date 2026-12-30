// 公式スキルランキング画面。
import { $ } from '../../utils/dom.js';
import { renderPagerControls } from '../../utils/pager.js';
import { showSiteDialog } from '../../core/dialogs.js';
import { closeMenu, openMenu } from '../../core/menu.js';
import { appState } from '../../core/state.js';
import { activeInstrument, activeVersion, activeVersionId } from '../../core/version-and-instrument.js';
import {
  buildOfficialRankingBookmarklet, createOfficialRankingImportToken, getOfficialSkillRanking,
  getOfficialSkillRankingRevision
} from '../../official-skill-ranking.js';
import { getTotalSkillRank } from '../skill/skill-view.js';
import { EAMUSEMENT_ORIGIN, getEamusementSlug } from '../sync/sync-common.js';

const OFFICIAL_RANKING_PAGE_SIZE = 100;
const OFFICIAL_RANKING_CHECK_INTERVAL_MS = 45000;
const officialRankingState = {
  instrument: 'GF',
  versionId: null,
  page: 0,
  rows: [],
  rowsByInstrument: { GF: null, DM: null },
  loadingByInstrument: { GF: false, DM: false },
  silentByInstrument: { GF: false, DM: false },
  checkingByInstrument: { GF: false, DM: false },
  checkedAtByInstrument: { GF: 0, DM: 0 },
  timer: null
};

export function captureOfficialRankingTokenRequest() {
  if (!location.hash.startsWith('#official-ranking-token=')) return;
  try {
    const payload = JSON.parse(decodeURIComponent(location.hash.slice('#official-ranking-token='.length)));
    if (/^gitadora_[a-z0-9_]+$/.test(payload.slug || '')
      && /^[0-9a-f-]{36}$/i.test(payload.nonce || '')) {
      sessionStorage.setItem('gitadora_pending_ranking_token', JSON.stringify(payload));
    }
  } catch (error) {
    console.error('ranking token request parse failed:', error);
  } finally {
    history.replaceState(null, '', location.pathname + location.search);
  }
}

export async function processOfficialRankingTokenRequest() {
  const raw = sessionStorage.getItem('gitadora_pending_ranking_token');
  if (!raw) return;
  sessionStorage.removeItem('gitadora_pending_ranking_token');
  const { slug, nonce } = JSON.parse(raw);
  let errorMessage = '';
  let token = '';
  // 権限と対象バージョンのみ確認する。本人のスキルは公式ページから取得する。
  try {
    if (!window.opener) throw new Error('公式ページとの接続が切れました。公式ページから再実行してください。');
    if (!appState.adminEnabled) throw new Error('ランキング更新は管理者アカウントから実行してください。');
    const version = appState.gameVersions.find(item => item.eamusement_slug === slug);
    if (!version) throw new Error('このバージョンはSkill Simulatorに登録されていません。');
    token = await createOfficialRankingImportToken(version.id);
  } catch (error) {
    errorMessage = error?.message || '取り込み権限を確認できませんでした。';
  }
  if (window.opener) {
    window.opener.postMessage({ type: 'GITADORA_RANKING_TOKEN', nonce, token, error: errorMessage }, EAMUSEMENT_ORIGIN);
    if (!errorMessage) {
      setTimeout(() => window.close(), 800);
      return;
    }
  }
  await showSiteDialog(errorMessage || '公式ページへの接続を確認できませんでした。', 'ランキング更新');
}

function isOfficialRankingVisible() {
  return $('officialSkillRankingMask').style.display === 'flex' && !document.hidden;
}

function renderOfficialSkillRanking() {
  const list = $('officialSkillRankingList');
  const pager = $('officialSkillRankingPager');
  document.querySelectorAll('[data-official-ranking-instrument]').forEach(button => {
    button.classList.toggle('active', button.dataset.officialRankingInstrument === officialRankingState.instrument);
  });
  const loading = officialRankingState.loadingByInstrument[officialRankingState.instrument];
  if (loading && !officialRankingState.rows.length) {
    list.innerHTML = '<div class="official-ranking-empty">読み込み中...</div>';
    pager.replaceChildren();
    return;
  }
  if (!officialRankingState.rows.length) {
    list.innerHTML = '<div class="official-ranking-empty">まだランキングが登録されていません。</div>';
    pager.replaceChildren();
    return;
  }
  const total = officialRankingState.rows.length;
  const totalPages = Math.ceil(total / OFFICIAL_RANKING_PAGE_SIZE);
  officialRankingState.page = Math.min(officialRankingState.page, totalPages - 1);
  const offset = officialRankingState.page * OFFICIAL_RANKING_PAGE_SIZE;
  list.replaceChildren(...officialRankingState.rows.slice(offset, offset + OFFICIAL_RANKING_PAGE_SIZE).map(row => {
    const item = document.createElement('div');
    item.className = 'official-ranking-row';
    const rank = document.createElement('span');
    rank.className = 'official-ranking-rank';
    rank.textContent = String(row.rank);
    const name = document.createElement('strong');
    name.className = 'official-ranking-name';
    name.textContent = row.player_name;
    const skill = document.createElement('span');
    skill.className = `official-ranking-skill score-rank-${getTotalSkillRank(row.skill)}`;
    skill.textContent = Number(row.skill).toFixed(2);
    item.append(rank, name, skill);
    return item;
  }));
  if (loading && !officialRankingState.silentByInstrument[officialRankingState.instrument]) {
    const loading = document.createElement('div');
    loading.className = 'official-ranking-refreshing';
    loading.textContent = '更新中...';
    list.prepend(loading);
  }
  pager.innerHTML = totalPages > 1
    ? `<div class="user-pager-main">${renderPagerControls({ totalPages, currentPage: officialRankingState.page })}</div><div class="user-list-page-summary">${offset + 1}～${Math.min(offset + OFFICIAL_RANKING_PAGE_SIZE, total)}位 / ${total}件</div>`
    : `<div class="user-list-page-summary">${total}件</div>`;
}

function showOfficialRankingUpdated(rows) {
  const capturedAt = rows?.[0]?.captured_at;
  $('officialSkillRankingUpdated').textContent = capturedAt
    ? `最終更新：${new Date(capturedAt).toLocaleString('ja-JP', { dateStyle: 'medium', timeStyle: 'short' })}`
    : '最終更新：未登録';
}

async function loadOfficialSkillRanking({ force = false, silent = false } = {}) {
  const requestedInstrument = officialRankingState.instrument;
  const requestedVersionId = activeVersionId;
  // 取得済み（0件の結果も含む）は再利用し、戻る操作やGF/DM切替で再通信しない。
  if (officialRankingState.loadingByInstrument[requestedInstrument]
      || (!force && officialRankingState.rowsByInstrument[requestedInstrument] !== null)) return;
  officialRankingState.loadingByInstrument[requestedInstrument] = true;
  officialRankingState.silentByInstrument[requestedInstrument] = silent;
  officialRankingState.rows = officialRankingState.rowsByInstrument[requestedInstrument] || [];
  if (!officialRankingState.rows.length) $('officialSkillRankingUpdated').textContent = '';
  renderOfficialSkillRanking();
  try {
    const rows = await getOfficialSkillRanking(requestedVersionId, requestedInstrument);
    if (activeVersionId !== requestedVersionId || officialRankingState.versionId !== requestedVersionId) return;
    officialRankingState.rowsByInstrument[requestedInstrument] = rows;
    officialRankingState.checkedAtByInstrument[requestedInstrument] = Date.now();
    if (officialRankingState.instrument !== requestedInstrument) return;
    officialRankingState.rows = rows;
    showOfficialRankingUpdated(rows);
  } catch (error) {
    console.error('official skill ranking load failed:', error);
    if (officialRankingState.instrument === requestedInstrument && activeVersionId === requestedVersionId) {
      $('officialSkillRankingUpdated').textContent = `取得エラー：${error?.message || '不明なエラー'}`;
    }
  } finally {
    if (officialRankingState.versionId === requestedVersionId) {
      officialRankingState.loadingByInstrument[requestedInstrument] = false;
      officialRankingState.silentByInstrument[requestedInstrument] = false;
      if (officialRankingState.instrument === requestedInstrument) renderOfficialSkillRanking();
    }
  }
}

// ランキング表示中だけ更新日時を確認し、差分がある場合に限って一覧を取り直す。
async function checkOfficialSkillRankingUpdate({ force = false } = {}) {
  if (!isOfficialRankingVisible()) return;
  const instrument = officialRankingState.instrument;
  const versionId = officialRankingState.versionId;
  if (!versionId || officialRankingState.rowsByInstrument[instrument] === null
      || officialRankingState.loadingByInstrument[instrument]
      || officialRankingState.checkingByInstrument[instrument]
      || (!force && Date.now() - officialRankingState.checkedAtByInstrument[instrument] < OFFICIAL_RANKING_CHECK_INTERVAL_MS)) return;
  officialRankingState.checkingByInstrument[instrument] = true;
  officialRankingState.checkedAtByInstrument[instrument] = Date.now();
  try {
    const revision = await getOfficialSkillRankingRevision(versionId, instrument);
    if (!isOfficialRankingVisible() || officialRankingState.versionId !== versionId
        || officialRankingState.instrument !== instrument) return;
    const currentRevision = officialRankingState.rowsByInstrument[instrument]?.[0]?.captured_at || null;
    if (revision !== currentRevision) {
      await loadOfficialSkillRanking({ force: true, silent: true });
    }
  } catch (error) {
    // 一時的にオフラインでも、表示済みランキングを消さず次回の確認を待つ。
    console.warn('official skill ranking revision check failed:', error);
  } finally {
    officialRankingState.checkingByInstrument[instrument] = false;
  }
}

function stopOfficialRankingWatch() {
  if (officialRankingState.timer !== null) clearInterval(officialRankingState.timer);
  officialRankingState.timer = null;
}

async function openOfficialSkillRanking() {
  closeMenu();
  if (officialRankingState.versionId !== activeVersionId) {
    officialRankingState.versionId = activeVersionId;
    officialRankingState.rowsByInstrument = { GF: null, DM: null };
    officialRankingState.loadingByInstrument = { GF: false, DM: false };
    officialRankingState.checkingByInstrument = { GF: false, DM: false };
    officialRankingState.checkedAtByInstrument = { GF: 0, DM: 0 };
  }
  officialRankingState.instrument = activeInstrument === 'DM' ? 'DM' : 'GF';
  officialRankingState.page = 0;
  officialRankingState.rows = officialRankingState.rowsByInstrument[officialRankingState.instrument] || [];
  showOfficialRankingUpdated(officialRankingState.rows);
  $('officialSkillRankingContext').textContent = activeVersion?.name || '現在のVERSION';
  $('officialRankingSourceLink').href = `https://p.eagate.573.jp/game/gfdm/${getEamusementSlug()}/p/setting/rival_search.html?gtype=gf&anum=1`;
  $('officialSkillRankingMask').style.display = 'flex';
  document.querySelector('.official-ranking-body')?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  stopOfficialRankingWatch();
  officialRankingState.timer = setInterval(() => {
    void checkOfficialSkillRankingUpdate();
  }, OFFICIAL_RANKING_CHECK_INTERVAL_MS);
  await loadOfficialSkillRanking();
  void checkOfficialSkillRankingUpdate();
}

function closeOfficialSkillRanking(returnToMenu = false) {
  stopOfficialRankingWatch();
  $('officialSkillRankingMask').style.display = 'none';
  if (returnToMenu) openMenu();
}

async function copyOfficialRankingScript() {
  if (!appState.adminEnabled) return;
  const button = $('btnCopyOfficialRankingScript');
  const status = $('officialRankingImportStatus');
  try {
    button.disabled = true;
    button.textContent = 'コピー中...';
    status.textContent = '';
    await navigator.clipboard.writeText(buildOfficialRankingBookmarklet());
    status.textContent = '固定ブックマークレットをコピーしました。公式ページで実行すると管理者確認用の画面が開きます。次回も同じブックマークを使えます。';
  } catch (error) {
    console.error('official ranking script issue failed:', error);
    status.textContent = `コピーに失敗しました：${error?.message || '不明なエラー'}`;
  } finally {
    button.disabled = false;
    button.textContent = '固定ブックマークレットをコピー';
  }
}

export function bindOfficialRankingEvents() {
  $('btnMenuOfficialSkillRanking').addEventListener('click', openOfficialSkillRanking);

  $('btnCloseOfficialSkillRanking').addEventListener('click', () => closeOfficialSkillRanking(true));

  $('officialSkillRankingMask').addEventListener('click', event => {
    if (event.target === $('officialSkillRankingMask')) closeOfficialSkillRanking();
  });
  document.querySelectorAll('[data-official-ranking-instrument]').forEach(button => {
    button.addEventListener('click', async () => {
      officialRankingState.instrument = button.dataset.officialRankingInstrument;
      officialRankingState.page = 0;
      officialRankingState.rows = officialRankingState.rowsByInstrument[officialRankingState.instrument] || [];
      showOfficialRankingUpdated(officialRankingState.rows);
      renderOfficialSkillRanking();
      document.querySelector('.official-ranking-body')?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      await loadOfficialSkillRanking();
      void checkOfficialSkillRankingUpdate({ force: true });
    });
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void checkOfficialSkillRankingUpdate({ force: true });
  });
  window.addEventListener('focus', () => {
    void checkOfficialSkillRankingUpdate();
  });
  $('officialSkillRankingPager').addEventListener('click', event => {
    const button = event.target.closest('[data-user-page]');
    if (!button || button.disabled) return;
    const lastPage = Math.ceil(officialRankingState.rows.length / OFFICIAL_RANKING_PAGE_SIZE) - 1;
    const nextPage = officialRankingState.page + (button.dataset.userPage === 'next' ? 1 : -1);
    if (nextPage < 0 || nextPage > lastPage) return;
    officialRankingState.page = nextPage;
    renderOfficialSkillRanking();
    document.querySelector('.official-ranking-body')?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  });
  $('officialSkillRankingPager').addEventListener('change', event => {
    const select = event.target.closest('[data-user-page-select]');
    if (!select) return;
    const nextPage = Number(select.value);
    const totalPages = Math.ceil(officialRankingState.rows.length / OFFICIAL_RANKING_PAGE_SIZE);
    if (!Number.isInteger(nextPage) || nextPage < 0 || nextPage >= totalPages) return;
    officialRankingState.page = nextPage;
    renderOfficialSkillRanking();
    document.querySelector('.official-ranking-body')?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  });
  $('btnCopyOfficialRankingScript').addEventListener('click', () => copyOfficialRankingScript().catch(async error => {
    await showSiteDialog(`コピーに失敗しました：${error?.message || '不明なエラー'}`, 'エラー');
  }));
}
