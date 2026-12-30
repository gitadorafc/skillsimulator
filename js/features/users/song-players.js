// 曲を1つ選び、その曲がスキル対象に入っているプレイヤーを一覧にする画面。
import { $, escapeHtml } from '../../utils/dom.js';
import { closeMenu, openMenu } from '../../core/menu.js';
import {
  activeInstrument, activeVersion, activeVersionId, switchInstrument
} from '../../core/version-and-instrument.js';
import { getAdminJacketUrls } from '../../admin-register-ui.js';
import { getClearLineMarkup, getOptionBadgeMarkup, getPartColorClass } from '../../card-renderer.js';
import { formatSkill } from '../../scores.js';
import { getSkillTargetPlayers } from '../../users.js';
import { MASTER_PARTS, partsForInstrument } from '../../utils/song-constants.js';
import { loadSongPickerChoices, renderSongPickerOptions } from '../admin/song-picker.js';
import { getAdminSongCatalogCached } from '../songs/song-catalog.js';
import { openUserDetail } from './user-detail.js';

const SUGGESTION_LIMIT = 30;
const ROWS_PER_BATCH = 50;
const CLASSIC_TITLE = /\(CLASSIC\)\s*$/i;

const state = {
  instrument: 'GF',
  versionId: null,
  title: '',
  isHot: false,
  choices: [],
  parts: [],
  rows: [],
  part: '',
  sort: 'skill',
  batch: 1,
  requestId: 0,
  scrollTop: 0
};

// 全角・半角、大文字・小文字、空白の違いを無視して曲名を探す。
const searchKey = value => String(value || '').normalize('NFKC').toLowerCase()
  .replace(/[\u301c\uff5e]/g, '~').replace(/\s+/g, '');

function setStatus(message, isError = false) {
  const status = $('songPlayersStatus');
  status.textContent = message;
  status.classList.toggle('error', isError);
}

function renderInstrumentTabs() {
  document.querySelectorAll('[data-song-players-instrument]').forEach(button => {
    const selected = button.dataset.songPlayersInstrument === state.instrument;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
}

function clearResult() {
  ++state.requestId;
  state.title = '';
  state.rows = [];
  $('songPlayersResult').innerHTML = '';
}

function showPicker(visible) {
  $('songPlayersPicker').classList.toggle('hidden', !visible);
}

function renderPicker() {
  renderSongPickerOptions($('songPlayersInitial'), $('songPlayersCandidate'), state.choices);
}

// 曲名が未入力の間だけ、頭文字の一覧を表示する。
async function preparePicker() {
  const { instrument, versionId } = state;
  state.choices = [];
  showPicker(true);
  const rows = await loadSongPickerChoices($('songPlayersCandidate'), versionId, instrument);
  if (!rows || instrument !== state.instrument || versionId !== state.versionId) return;
  state.choices = rows.filter(row => !CLASSIC_TITLE.test(row.title));
  renderPicker();
}

async function renderSuggestions() {
  const requestId = state.requestId;
  const { instrument, versionId } = state;
  const input = $('songPlayersSearch').value;
  const key = searchKey(input);
  const list = $('songPlayersSuggestions');
  if (!key) {
    list.innerHTML = '';
    setStatus('曲名を入力するか、頭文字から選んでください。');
    void preparePicker();
    return;
  }
  showPicker(false);
  try {
    const songs = await getAdminSongCatalogCached(versionId);
    // 待っている間に入力や条件が変わったら、古い候補は表示しない。
    if (requestId !== state.requestId || input !== $('songPlayersSearch').value) return;
    const parts = partsForInstrument(instrument);
    const hasChart = song => parts.some(part => song.levels[part] != null);
    const matches = songs
      .filter(song => searchKey(song.title).includes(key) && hasChart(song))
      .map(song => ({ song, position: searchKey(song.title) === key ? -1 : searchKey(song.title).indexOf(key) }))
      .sort((a, b) => a.position - b.position)
      .map(item => item.song);
    const selectable = matches.filter(song => !CLASSIC_TITLE.test(song.title));
    list.innerHTML = selectable.slice(0, SUGGESTION_LIMIT).map(song => `
      <button type="button" data-song-players-title="${escapeHtml(song.title)}" data-hot="${song.is_hot ? '1' : ''}">
        ${song.is_hot ? '<em>HOT</em>' : ''}<span>${escapeHtml(song.title)}</span>
      </button>`).join('');
    if (selectable.length > SUGGESTION_LIMIT) {
      setStatus(`${selectable.length}曲見つかりました。曲名を続けて入力すると絞り込めます。`);
    } else if (selectable.length) {
      setStatus('');
    } else {
      setStatus(matches.length ? 'CLASSIC譜面はスキル対象になりません。' : '該当する曲がありません。');
    }
  } catch (error) {
    if (requestId !== state.requestId) return;
    console.error('song players suggestion failed:', error);
    setStatus(`曲データを取得できませんでした：${error?.message || '不明なエラー'}`, true);
  }
}

// 同じ値のときは、もう一方のスキル値が高い順、それも同じなら名前順。
function getVisibleRows() {
  const rows = state.part ? state.rows.filter(row => row.part === state.part) : [...state.rows];
  const key = state.sort === 'total' ? 'total_skill' : 'skill';
  const other = key === 'skill' ? 'total_skill' : 'skill';
  return rows.sort((a, b) => Number(b[key]) - Number(a[key])
    || Number(b[other]) - Number(a[other])
    || a.username.localeCompare(b.username, 'ja'));
}

function renderPlayerRow(row, index) {
  return `
    <button type="button" class="song-players-row${row.is_self ? ' self' : ''}"
      data-song-players-user="${escapeHtml(row.user_id)}" data-user-name="${escapeHtml(row.username)}">
      ${getClearLineMarkup(row.fc, row.achievement_rate)}
      <span class="song-players-position">${index + 1}</span>
      <span class="song-players-main">
        <strong>${escapeHtml(row.username)}${row.is_self ? '（自分）' : ''}</strong>
        <span class="song-players-meta">
          <span class="p-badge ${getPartColorClass(row.part)}">${escapeHtml(row.part)}</span>
          <b>${Number(row.achievement_rate).toFixed(2)}%</b>
          <span>${getOptionBadgeMarkup(row.play_option)}</span>
        </span>
      </span>
      <span class="song-players-values">
        <strong>${formatSkill(row.skill)}</strong>
        <small>TOTAL ${formatSkill(row.total_skill)}</small>
      </span>
    </button>`;
}

// 曲にある譜面をすべて、BSC～MASの決まった列に並べる。GFは上段がギター、下段がベース。
function renderPartButtons() {
  const sides = state.instrument === 'DM' ? ['-D'] : ['-G', '-B'];
  const cells = sides
    .map(side => MASTER_PARTS.filter(part => part.endsWith(side)))
    .filter(parts => parts.some(part => state.parts.includes(part)))
    .flat()
    .map(part => {
      if (!state.parts.includes(part)) return '<span></span>';
      const count = state.rows.filter(row => row.part === part).length;
      const selected = state.part === part;
      return `<button type="button" data-song-players-part="${part}" class="${selected ? 'active' : ''}"
        aria-pressed="${selected}"${count ? '' : ' disabled'}>${part} <small>${count}</small></button>`;
    });
  return `<div class="song-players-parts" role="group" aria-label="譜面で絞り込み">${cells.join('')}</div>`;
}

function renderResult() {
  const result = $('songPlayersResult');
  if (!state.title) {
    result.innerHTML = '';
    return;
  }
  const [jacket] = getAdminJacketUrls(state.title);
  const head = `
    <div class="song-players-song">
      ${jacket ? `<img src="${escapeHtml(jacket)}" alt="">` : '<i aria-hidden="true">♫</i>'}
      <div><strong>${escapeHtml(state.title)}</strong>
        <small>${state.isHot ? 'HOT' : 'OTHER'}の対象25曲に入れている人：${state.rows.length}人</small></div>
    </div>`;
  const partButtons = renderPartButtons();
  if (!state.rows.length) {
    result.innerHTML = `${head}${partButtons}<div class="song-players-empty">この曲をスキル対象に入れているプレイヤーはいません。</div>`;
    return;
  }

  const rows = getVisibleRows();
  const visible = rows.slice(0, state.batch * ROWS_PER_BATCH);
  result.innerHTML = `${head}
    ${partButtons}
    <label class="song-players-sort">並び順
      <select id="songPlayersSort">
        <option value="skill"${state.sort === 'skill' ? ' selected' : ''}>この曲のスキル値</option>
        <option value="total"${state.sort === 'total' ? ' selected' : ''}>TOTALスキル</option>
      </select></label>
    <div class="song-players-list">${visible.map(renderPlayerRow).join('')}</div>
    ${rows.length > visible.length
      ? `<button type="button" class="song-players-more" data-song-players-more>もっと見る（残り${rows.length - visible.length}人）</button>` : ''}`;
}

async function loadPlayers(title, isHot) {
  const requestId = ++state.requestId;
  Object.assign(state, { title, isHot, rows: [], part: '', batch: 1 });
  $('songPlayersSearch').value = title;
  $('songPlayersSearch').blur();
  $('songPlayersSuggestions').innerHTML = '';
  showPicker(false);
  $('songPlayersResult').innerHTML = '';
  setStatus('プレイヤーを探しています...');
  try {
    const [rows, songs] = await Promise.all([
      getSkillTargetPlayers(title, state.instrument, state.versionId),
      getAdminSongCatalogCached(state.versionId)
    ]);
    if (requestId !== state.requestId) return;
    const levels = songs.find(song => song.title === title)?.levels || {};
    state.rows = rows;
    state.parts = MASTER_PARTS.filter(part => levels[part] != null);
    setStatus('');
    renderResult();
    $('songPlayersBody').scrollTop = 0;
  } catch (error) {
    if (requestId !== state.requestId) return;
    console.error('song players load failed:', error);
    setStatus(`取得に失敗しました：${error?.message || '不明なエラー'}`, true);
  }
}

function openSongPlayers() {
  closeMenu();
  // メニューから開くたびに最初から探す。前回の結果や、切り替え前のユーザーの表示は残さない。
  clearResult();
  state.versionId = activeVersionId;
  state.instrument = activeInstrument;
  $('songPlayersSearch').value = '';
  $('songPlayersInitial').value = '';
  $('songPlayersVersion').textContent = activeVersion?.name || '';
  renderInstrumentTabs();
  void renderSuggestions();
  $('songPlayersMask').style.display = 'flex';
}

// ユーザー詳細から戻ったときに、同じ結果と位置を表示する。
export function reopenSongPlayers() {
  $('songPlayersMask').style.display = 'flex';
  $('songPlayersBody').scrollTop = state.scrollTop;
}

export function closeSongPlayers(returnToMenu = false) {
  $('songPlayersMask').style.display = 'none';
  if (returnToMenu) openMenu();
}

async function openPlayer(userId, username) {
  state.scrollTop = $('songPlayersBody').scrollTop;
  closeSongPlayers();
  if (state.instrument !== activeInstrument) await switchInstrument(state.instrument);
  await openUserDetail(userId, username, 'song-players');
}

export function bindSongPlayersEvents() {
  // 頭文字の選択肢は、曲登録の画面と同じものを使う。
  $('songPlayersInitial').innerHTML = $('adminSongInitialFilter').innerHTML;
  $('songPlayersInitial').addEventListener('change', renderPicker);
  $('songPlayersCandidate').addEventListener('change', event => {
    const song = state.choices.find(row => row.title === event.target.value);
    if (song) void loadPlayers(song.title, song.isHot);
  });
  $('btnMenuSongPlayers').addEventListener('click', openSongPlayers);
  $('btnCloseSongPlayers').addEventListener('click', () => closeSongPlayers(true));
  $('songPlayersMask').addEventListener('click', event => {
    if (event.target === $('songPlayersMask')) closeSongPlayers();
  });
  $('songPlayersSearch').addEventListener('input', () => {
    clearResult();
    void renderSuggestions();
  });
  $('songPlayersSuggestions').addEventListener('click', event => {
    const button = event.target.closest('[data-song-players-title]');
    if (button) void loadPlayers(button.dataset.songPlayersTitle, Boolean(button.dataset.hot));
  });
  document.querySelectorAll('[data-song-players-instrument]').forEach(button => {
    button.addEventListener('click', () => {
      if (button.dataset.songPlayersInstrument === state.instrument) return;
      state.instrument = button.dataset.songPlayersInstrument;
      renderInstrumentTabs();
      if (state.title) void loadPlayers(state.title, state.isHot);
      else void renderSuggestions();
    });
  });
  $('songPlayersResult').addEventListener('click', event => {
    const part = event.target.closest('[data-song-players-part]');
    const player = event.target.closest('[data-song-players-user]');
    if (part) {
      // もう一度押すと絞り込みを外し、全員の表示へ戻る。
      state.part = state.part === part.dataset.songPlayersPart ? '' : part.dataset.songPlayersPart;
      state.batch = 1;
      renderResult();
    } else if (event.target.closest('[data-song-players-more]')) {
      state.batch++;
      renderResult();
    } else if (player) {
      void openPlayer(player.dataset.songPlayersUser, player.dataset.userName);
    }
  });
  $('songPlayersResult').addEventListener('change', event => {
    if (event.target.id !== 'songPlayersSort') return;
    state.sort = event.target.value;
    state.batch = 1;
    renderResult();
  });
}
