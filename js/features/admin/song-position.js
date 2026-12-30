// 「並べる位置」の選択画面。頭文字ごとの曲一覧から、どの曲の次に置くかを選ぶ。
import { $, escapeHtml } from '../../utils/dom.js';
import { INITIAL_GROUPS } from '../../utils/song-constants.js';
import { activeVersionId } from '../../core/version-and-instrument.js';
import { enableDragSort } from './drag-sort.js';
import { fetchSongGroup, guessSongIndex, startsWithKanji } from './song-order.js';

let picker = null; // { title, versionId, start, resolve }
let listRequest = 0;

const list = () => $('adminSongPositionList');
const currentRow = () => list().querySelector('.is-current');
const selectedAfterTitle = () => currentRow().previousElementSibling.dataset.afterTitle ?? null;

function updateMoveButtons() {
  const row = currentRow();
  row.querySelector('[data-move="up"]').disabled = row.previousElementSibling.matches('[data-top]');
  row.querySelector('[data-move="down"]').disabled = !row.nextElementSibling;
}

// 今の位置が分からない曲は、曲名順で推定した位置（漢字で始まる曲は最後）に仮置きする。
function getStartIndex(songs, initialGroup) {
  const { title, start } = picker;
  if (start?.initialGroup === initialGroup && start.afterTitle !== undefined) {
    const index = start.afterTitle === null ? 0 : songs.findIndex(song => song.title === start.afterTitle) + 1;
    if (index || start.afterTitle === null) return index;
  }
  return startsWithKanji(title) ? songs.length : guessSongIndex(songs, title);
}

async function loadList() {
  const request = ++listRequest;
  const initialGroup = $('adminSongPositionInitial').value;
  $('btnAdminSongPositionSave').disabled = true;
  if (!initialGroup) {
    list().innerHTML = '<div class="empty-state">頭文字を選んでください</div>';
    return;
  }
  list().innerHTML = '<div class="empty-state">読み込み中...</div>';
  let songs;
  try {
    songs = await fetchSongGroup(picker.versionId, initialGroup);
  } catch (error) {
    if (request === listRequest) {
      list().innerHTML = `<div class="empty-state">曲の一覧を読み込めませんでした。${escapeHtml(error.message)}</div>`;
    }
    return;
  }
  if (request !== listRequest || !picker) return;

  const ownIndex = songs.findIndex(song => song.title === picker.title);
  if (ownIndex >= 0 && songs[ownIndex].order != null && !picker.start) {
    picker.start = { initialGroup, afterTitle: songs[ownIndex - 1]?.title ?? null };
  }
  const others = songs.filter(song => song.title !== picker.title);
  list().innerHTML = `
    <button type="button" class="admin-position-row" data-top>いちばん上に置く</button>
    ${others.map(song => `
      <button type="button" class="admin-position-row" data-after-title="${escapeHtml(song.title)}">${escapeHtml(song.title)}</button>`).join('')}`;
  const row = document.createElement('div');
  row.className = 'admin-position-row is-current';
  row.innerHTML = `
    <i class="admin-drag-handle" aria-hidden="true"></i>
    <span>${escapeHtml(picker.title)}</span>
    <button type="button" class="admin-btn" data-move="up" aria-label="1つ上へ">▲</button>
    <button type="button" class="admin-btn" data-move="down" aria-label="1つ下へ">▼</button>`;
  list().children[getStartIndex(others, initialGroup)].after(row);
  updateMoveButtons();
  row.scrollIntoView({ block: 'center' });
  $('btnAdminSongPositionSave').disabled = false;
}

function finish(result) {
  if (!picker) return;
  const { resolve } = picker;
  picker = null;
  listRequest += 1;
  $('adminSongPositionMask').style.display = 'none';
  resolve(result);
}

export const closeSongPosition = () => finish(null);

// start は { initialGroup, afterTitle }。afterTitle が null なら先頭、undefined なら未定。
// 選んだ位置を返す。閉じたときや位置が変わらないときは null。
export function openSongPosition({ title, start = null, initialGroup = start?.initialGroup || '', versionId = activeVersionId }) {
  closeSongPosition();
  return new Promise(resolve => {
    picker = { title, versionId, start, resolve };
    $('adminSongPositionTitle').textContent = title;
    $('adminSongPositionInitial').value = initialGroup;
    $('adminSongPositionMask').style.display = 'flex';
    void loadList();
  });
}

function saveSongPosition() {
  const initialGroup = $('adminSongPositionInitial').value;
  const afterTitle = selectedAfterTitle();
  const { start } = picker;
  finish(start?.initialGroup === initialGroup && start.afterTitle === afterTitle
    ? null
    : { initialGroup, afterTitle });
}

export function bindAdminSongPositionEvents() {
  $('adminSongPositionInitial').add(new Option('選択', ''));
  for (const group of INITIAL_GROUPS) $('adminSongPositionInitial').add(new Option(group, group));
  $('adminSongPositionInitial').addEventListener('change', loadList);
  $('btnAdminSongPositionClose').addEventListener('click', closeSongPosition);
  $('btnAdminSongPositionSave').addEventListener('click', saveSongPosition);
  enableDragSort(list(), {
    getRows: () => [...list().querySelectorAll('[data-after-title], .is-current')],
    getLabel: () => picker.title,
    onDrop(row, previousRow) {
      (previousRow ?? list().querySelector('[data-top]')).after(row);
      updateMoveButtons();
    }
  });
  list().addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const row = currentRow();
    if (button.dataset.move === 'up') row.previousElementSibling.before(row);
    else if (button.dataset.move === 'down') row.nextElementSibling.after(row);
    else button.after(row);
    updateMoveButtons();
    row.scrollIntoView({ block: 'nearest' });
  });
}
