// 曲マスターの一覧で曲を動かす。つまみのドラッグと「位置」ボタンの両方で、動かした時点で保存する。
import { $ } from '../../utils/dom.js';
import { showSiteDialog } from '../../core/dialogs.js';
import { activeVersionId } from '../../core/version-and-instrument.js';
import { adminTab } from './admin-screen.js';
import { enableDragSort } from './drag-sort.js';
import { adminMasterRows, canDragSongs, reloadMasterSongs } from './song-master.js';
import { moveSong } from './song-order.js';
import { openSongPosition } from './song-position.js';

const UNDO_TIME = 10000;
let isSaving = false;
let undoMove = null; // 直前の移動を元に戻す処理
let toastTimer = null;

const songOf = row => adminMasterRows[Number(row.dataset.songIndex)];
const visibleRows = () => [...$('adminBody').querySelectorAll('[data-song-index]')]
  .filter(row => row.getClientRects().length);

export function hideMoveToast() {
  clearTimeout(toastTimer);
  undoMove = null;
  $('adminMoveToast').classList.add('hidden');
}

function showMoveToast(message, undo = null) {
  hideMoveToast();
  undoMove = undo;
  $('adminMoveToast').querySelector('span').textContent = message;
  $('btnAdminMoveUndo').classList.toggle('hidden', !undo);
  $('adminMoveToast').classList.remove('hidden');
  toastTimer = setTimeout(hideMoveToast, undo ? UNDO_TIME : 3000);
}

function highlightSong(title) {
  const row = visibleRows().find(item => songOf(item)?.title === title);
  row?.scrollIntoView({ block: 'nearest' });
  row?.classList.add('is-moved');
}

// action は保存の処理。元に戻す処理を返したら「元に戻す」を出す。
async function runMove(title, message, action) {
  if (isSaving) return;
  isSaving = true;
  hideMoveToast();
  $('adminBody').classList.add('is-saving-move');
  let undo;
  let failure = null;
  try {
    undo = await action();
  } catch (error) {
    failure = error;
  }
  try {
    // 失敗したときも読み直して、保存されている並びへ戻す。
    if (adminTab === 'songs' && $('adminModal').style.display !== 'none') {
      await reloadMasterSongs();
      if (!failure) {
        highlightSong(title);
        showMoveToast(message, undo);
      }
    }
  } finally {
    isSaving = false;
    $('adminBody').classList.remove('is-saving-move');
  }
  if (failure) await showSiteDialog('位置を変更できませんでした: ' + failure.message, 'エラー');
}

const saveMove = (title, placement, place) => {
  const versionId = activeVersionId;
  return runMove(title, `「${title}」を${place}へ動かしました`, () => moveSong(versionId, title, placement));
};

// 離れた場所や別の頭文字へは、一覧から選んで動かす。
export async function chooseSongPosition(song) {
  const placement = await openSongPosition({ title: song.title, initialGroup: song.initial_group });
  if (!placement) return;
  await saveMove(song.title, placement,
    placement.afterTitle == null ? `${placement.initialGroup}のいちばん上` : `「${placement.afterTitle}」の次`);
}

// 頭文字が同じ曲の中だけで並び替える。位置が未設定の曲は対象にしない。
function getDragRows(handle) {
  if (isSaving || !canDragSongs()) return [];
  const { initial_group: initialGroup, official_order: order } = songOf(handle.closest('[data-song-index]'));
  if (!initialGroup || order == null) return [];
  return visibleRows().filter(row => {
    const song = songOf(row);
    return song.initial_group === initialGroup && song.official_order != null;
  });
}

function dropSong(row, previousRow, nextRow) {
  const { title, initial_group: initialGroup } = songOf(row);
  if (nextRow) nextRow.before(row);
  else previousRow.after(row);
  // ページの先頭では前の曲が見えていないので、次の曲を基準にする。
  const placement = previousRow
    ? { initialGroup, afterTitle: songOf(previousRow).title }
    : { initialGroup, beforeTitle: songOf(nextRow).title };
  void saveMove(title, placement, previousRow
    ? `「${placement.afterTitle}」の次`
    : `「${placement.beforeTitle}」の前`);
}

export function bindAdminSongMoveEvents() {
  enableDragSort($('adminBody'), {
    getRows: getDragRows,
    getLabel: row => songOf(row).title,
    getTopInset: () => $('adminMasterTable')?.tHead.offsetHeight || 0,
    onDrop: dropSong
  });
  $('btnAdminMoveUndo').addEventListener('click', () => {
    const undo = undoMove;
    if (undo) void runMove(undo.title, '元に戻しました', () => undo.run());
  });
}
