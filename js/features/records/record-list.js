// 登録曲の読み込みと、登録曲タブの一覧・絞り込み。
import { matchesSearch } from '../../utils/search-key.js';
import { resetSelects, syncSegments } from '../../utils/filter-ui.js';
import { $ } from '../../utils/dom.js';
import { showSiteDialog } from '../../core/dialogs.js';
import { appState } from '../../core/state.js';
import { render } from '../../core/tabs.js';
import { activeInstrument, activeVersionId, isCurrentInstrumentPart } from '../../core/version-and-instrument.js';
import { renderAdminRegisteredRecords } from '../../admin-register-ui.js';
import { getClearRank } from '../../clear-rank.js';
import { getMyPrivateScoreComments } from '../../score-comments.js';
import { getMyScores } from '../../scores.js';
import { compareSkillRows } from '../../skill-targets.js';
import { renderSongTabs } from '../../user-renderer.js';
import { supabase } from '../../supabase.js';
import { openScoreModal } from './score-form.js';
import { scoreTagMap } from './tags.js';
import { syncAdminTwoColumnViewport } from '../skill/skill-view.js';
import { openRateComparison } from '../users/rate-comparison.js';
import { renderViewedUserRegisteredScores } from '../users/user-detail.js';

const REGISTERED_RECORD_BATCH_SIZE = 50;
const REGISTERED_RECORD_COLUMN_BATCH_SIZE = 25;

let scoreLoadInFlight = null;
let scoreLoadRequestSeq = 0;

// 登録曲タブの絞り込み欄の開閉。
const adminFilterButton = $('btnAdminRecordFilters');
const adminFilterArea = $('searchArea');
const setAdminFilterOpen = (open) => {
  if (!adminFilterArea || !adminFilterButton) return;
  if (open) syncSegments($('recordFilterRow'));
  adminFilterArea.classList.toggle('admin-filters-expanded', open);
  adminFilterButton.setAttribute('aria-expanded', String(open));
  adminFilterButton.setAttribute('aria-label', open ? 'フィルタを閉じる' : 'フィルタを開く');
};

export async function getPublicUserRegisteredScores(userId, instrument = activeInstrument, versionId = activeVersionId) {
  const pageSize = 1000;
  const rows = [];
  let from = 0;

  // PostgRESTの1応答上限を超える公開登録曲も、範囲指定で全件取得する。
  while (true) {
    const { data, error } = await supabase
      .rpc('get_public_user_registered_scores', {
        p_user_id: userId,
        p_instrument: instrument,
        p_version_id: versionId
      })
      .range(from, from + pageSize - 1);

    if (error) throw error;

    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) break;
    from += pageSize;
  }

  return rows;
}

// 自分のスコアと、曲ごとのコメントを同時に取得してまとめる。
export async function fetchMyScoreRows(versionId) {
  const [loadedScores, commentMap] = await Promise.all([getMyScores(versionId), getMyPrivateScoreComments()]);
  return loadedScores.map(row => ({
    ...row,
    private_comment: commentMap.get(row.score_id) || ''
  }));
}

// prefetched: 起動時に先に取り始めたスコア。バージョンが一致するときだけ使う。
// freshは、保存の直後など、すでに始まっている通信の結果では古いときに使う。最新を表示できたらtrueを返す。
export async function loadScores({ silent = false, prefetched = null, fresh = false } = {}) {
  const versionId = activeVersionId;
  const loadKey = String(versionId || '');

  // focusとvisibilitychangeが同時に発火しても同じ通信を重ねない。
  if (!fresh && scoreLoadInFlight?.key === loadKey) return scoreLoadInFlight.promise;

  const requestSeq = ++scoreLoadRequestSeq;
  const task = (async () => {
    try {
      const rows = await (prefetched?.versionId === versionId ? prefetched.rows : fetchMyScoreRows(versionId));

      // バージョン切替前の遅い応答で現在画面を上書きしない。
      if (requestSeq !== scoreLoadRequestSeq || versionId !== activeVersionId) return false;
      appState.scores = rows;
      render();
      return true;
    } catch (e) {
      console.error(e);
      if (!silent && requestSeq === scoreLoadRequestSeq) {
        await showSiteDialog('データ取得に失敗しました: ' + e.message, 'データ取得エラー');
      }
      return false;
    }
  })();

  scoreLoadInFlight = { key: loadKey, promise: task };
  try {
    return await task;
  } finally {
    if (scoreLoadInFlight?.promise === task) scoreLoadInFlight = null;
  }
}

// 登録曲のALL / HOT / OTHERタブで絞り込む。横並び表示では両方の列を出すので絞り込まない。
export function filterBySongTab(rows, tab) {
  if (tab === 'ALL' || document.body.classList.contains('skill-target-columns')) return rows;
  return rows.filter(row => Boolean(row.is_hot) === (tab === 'HOT'));
}

export function getVisibleRegisteredRows(data, batch) {
  if (!document.body.classList.contains('skill-target-columns')) {
    return data.slice(0, batch * REGISTERED_RECORD_BATCH_SIZE);
  }

  const visiblePerType = batch * REGISTERED_RECORD_COLUMN_BATCH_SIZE;
  const hotRows = data
    .filter(record => Boolean(record.is_hot))
    .slice(0, visiblePerType);
  const otherRows = data
    .filter(record => !record.is_hot)
    .slice(0, visiblePerType);

  return [...hotRows, ...otherRows]
    .sort(compareSkillRows);
}

// Shared registered-song shell for own and viewed-user pages.  Only the
// read-only flag, paging state and click target depend on the viewer.
function renderRegisteredSongCards(rows, readOnly = false) {
  const recordMarkup = subset => renderAdminRegisteredRecords(subset, readOnly);
  if (!document.body.classList.contains('skill-target-columns')) {
    return recordMarkup(rows);
  }
  return `<div class="admin-records-two-column">`
    + `<section class="admin-records-pane hot"><h2>HOT</h2>${recordMarkup(rows.filter(row => Boolean(row.is_hot))) || '<div class="empty-state">登録曲なし</div>'}</section>`
    + `<section class="admin-records-pane other"><h2>OTHER</h2>${recordMarkup(rows.filter(row => !row.is_hot)) || '<div class="empty-state">登録曲なし</div>'}</section>`
    + `</div>`;
}

// allRows: タブで絞り込む前の曲。タブに出す曲数に使う。
export function renderRegisteredSongList(visibleRows, totalCount, allRows, readOnly = false) {
  const hotCount = allRows.filter(row => row.is_hot).length;
  const tabs = renderSongTabs(
    [['ALL', 'ALL', allRows.length], ['HOT', 'HOT', hotCount], ['OTHER', 'OTHER', allRows.length - hotCount]],
    readOnly ? appState.viewedUserRegisteredTab : appState.ownRegisteredTab
  );
  const cards = renderRegisteredSongCards(visibleRows, readOnly);
  const emptyText = readOnly ? '登録曲がありません' : '条件に一致する登録データがありません';
  const moreButton = readOnly ? 'data-user-detail-records-more' : 'data-own-records-more';
  const moreClass = readOnly ? '' : ' own-registered-records-more';
  return tabs + (cards || `<div class="empty-state">${emptyText}</div>`)
    + (visibleRows.length < totalCount ? `
      <div class="user-detail-records-more${moreClass}">
        <span>${visibleRows.length} / ${totalCount}件表示</span>
        <button type="button" ${moreButton}>もっと見る</button>
      </div>` : '');
}

// Keep the two paging states independent, but use one implementation for
// the registered-song 'more' action on both own and viewed-user pages.
export function showMoreRegisteredSongs(readOnly) {
  if (readOnly) {
    appState.viewedUserRegisteredBatch += 1;
    renderViewedUserRegisteredScores();
  } else {
    appState.ownRegisteredBatch += 1;
    renderManage();
  }
}

function handleRegisteredTab(event) {
  const button = event.target.closest('[data-song-tab]');
  const view = button?.closest('#viewAllManage, #userDetailRecords');
  if (!view) return;
  if (view.id === 'userDetailRecords') {
    appState.viewedUserRegisteredTab = button.dataset.songTab;
    appState.viewedUserRegisteredBatch = 1;
    renderViewedUserRegisteredScores();
  } else {
    appState.ownRegisteredTab = button.dataset.songTab;
    renderManage();
  }
  view.closest('.ui-scroll-body').scrollTop = 0;
}

export function renderManage() {
  const keyword = $('domSearch').value.trim();
  const clearRankFilter = $('recordClearRankFilter')?.value || '';
  const fcFilter = $('recordFcFilter')?.value || '';
  const tagFilter = $('recordTagFilter')?.value || '';
  const columnMode = document.body.classList.contains('skill-target-columns') ? 'COLUMNS' : 'LIST';
  const viewKey = [activeInstrument, columnMode, keyword, appState.ownRegisteredTab, clearRankFilter, fcFilter, tagFilter].join('\u0000');
  if (viewKey !== appState.ownRegisteredViewKey) {
    appState.ownRegisteredViewKey = viewKey;
    appState.ownRegisteredBatch = 1;
  }

  const allRows = appState.scores
    .filter(r => isCurrentInstrumentPart(r.part))
    .filter(r => matchesSearch(r.title, keyword))
    .filter(r => {
      const fc = String(r.fc || '').toUpperCase();

      // EXCは達成率100%が前提のため、クリアランクより優先する。
      if (fcFilter === 'EXC') return fc === 'EXC';

      const matchesClearRank = !clearRankFilter || getClearRank(r.achievement_rate) === clearRankFilter;
      const matchesFc =
        fcFilter === 'FC'
          ? fc === 'FC'
          : fcFilter === 'NONE'
            ? fc !== 'FC' && fc !== 'EXC'
            : true;

      return matchesClearRank && matchesFc;
    })
    .filter(r => !tagFilter || scoreTagMap.get(r.score_id)?.has(tagFilter))
    .sort(compareSkillRows);
  const data = filterBySongTab(allRows, appState.ownRegisteredTab);

  const visibleRows = getVisibleRegisteredRows(data, appState.ownRegisteredBatch);

  $('viewAllManage').innerHTML = renderRegisteredSongList(visibleRows, data.length, allRows);

  requestAnimationFrame(() => {
    syncAdminTwoColumnViewport();
  });
}

// 登録曲カード。曲の詳細を開く。保留中のカード（data-edit）は編集を直接開く。
async function handleRecordClick(e) {
  const compareCard = e.target.closest('[data-compare-song]');
  const edit = e.target.closest('[data-edit]');

  if (compareCard && !edit) {
    await openRateComparison(
      compareCard.dataset.compareSong,
      compareCard.dataset.compareTitle,
      compareCard.dataset.comparePart,
      compareCard.dataset.compareEditScore || null
    );
    return;
  }

  if (edit) {
    const score = appState.scores.find(s => s.score_id === edit.dataset.edit);
    if (score) openScoreModal(score);
  }
}

export function bindRecordListEvents() {
  $('domSearch').addEventListener('input', renderManage);
  $('recordClearRankFilter').addEventListener('change', renderManage);
  $('recordFcFilter').addEventListener('change', renderManage);
  $('recordTagFilter').addEventListener('change', renderManage);
  $('btnResetRecordFilters').addEventListener('click', () => {
    resetSelects($('recordFilterRow').querySelectorAll('select'));
    syncSegments($('recordFilterRow'));
  });

  $('viewAllManage').addEventListener('click', e => {
    const button = e.target.closest('[data-own-records-more]');
    if (!button) return;

    showMoreRegisteredSongs(false);
  });

  document.addEventListener('click', handleRecordClick);
  document.addEventListener('click', handleRegisteredTab);

  adminFilterButton?.addEventListener('click', (event) => {
    event.stopPropagation();
    setAdminFilterOpen(!adminFilterArea.classList.contains('admin-filters-expanded'));
  });
  document.addEventListener('pointerdown', (event) => {
    if (adminFilterArea?.classList.contains('admin-filters-expanded') && !adminFilterArea.contains(event.target)) {
      setAdminFilterOpen(false);
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && adminFilterArea?.classList.contains('admin-filters-expanded')) {
      setAdminFilterOpen(false);
      adminFilterButton?.focus();
    }
  });
}
