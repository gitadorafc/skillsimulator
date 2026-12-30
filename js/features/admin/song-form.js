// 曲の追加・編集フォーム。追加はPC・スマホ共通、編集はスマホで使う。
import { $, escapeHtml } from '../../utils/dom.js';
import { INITIAL_GROUPS, MASTER_PARTS } from '../../utils/song-constants.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { activeVersionId } from '../../core/version-and-instrument.js';
import { deleteMasterSongTitle, getAdminSongMasterPage, saveMasterSongRows } from '../../admin.js';
import { formatLevel } from '../../scores.js';
import { normalizeSongTitle } from '../../song-title.js';
import { supabase } from '../../supabase.js';
import { checkJacketInput, openAdminJacket, saveJacket } from './jackets.js';
import { reloadMasterSongs } from './song-master.js';
import { fetchSongGroup, guessInitialGroup, guessSongIndex, reserveSongOrder, startsWithKanji } from './song-order.js';
import { openSongPosition } from './song-position.js';

const LEVELS = ['BSC', 'ADV', 'EXT', 'MAS'];
let editingRow = null;       // 編集中の曲。追加のときは null
let placement = null;        // 選んだ位置 { initialGroup, afterTitle }。編集では変更するまで null
let isPlacementChosen = false; // 自分で位置を選んだら、曲名を変えても推定し直さない
let isInitialChosen = false;
let isDuplicate = false;
let formSession = 0;
let titleTimer = null;
let groupCache = new Map();

export function closeAdminSongForm() {
  formSession += 1;
  clearTimeout(titleTimer);
  $('adminSongFormMask').style.display = 'none';
  editingRow = null;
}

function renderLevelInputs(levels) {
  const levelInput = part => `
    <input type="text" inputmode="decimal" autocomplete="off"
      aria-label="${part}" data-song-form-level="${part}"
      value="${levels?.[part] != null ? escapeHtml(formatLevel(levels[part])) : ''}" placeholder="-">`;
  $('adminSongFormLevels').innerHTML = `
    <span></span>
    ${LEVELS.map(level => `<span class="admin-level-head ${level.toLowerCase()}">${level}</span>`).join('')}
    ${[['DRUM', 'D'], ['GUITAR', 'G'], ['BASS', 'B']].map(([label, side]) =>
      `<span>${label}</span>${LEVELS.map(level => levelInput(`${level}-${side}`)).join('')}`).join('')}`;
}

export function openAdminSongForm(row = null) {
  formSession += 1;
  editingRow = row;
  placement = null;
  isPlacementChosen = false;
  isInitialChosen = Boolean(row);
  isDuplicate = false;
  groupCache = new Map();
  $('adminSongFormHeading').textContent = row ? '曲を編集' : '曲を追加';
  $('btnAdminSongFormSave').textContent = row ? '保存' : '登録';
  $('adminSongFormTitle').value = row?.title || '';
  $('adminSongFormInitial').value = row?.initial_group || '';
  $('adminSongFormType').value = row ? (row.is_hot ? 'HOT' : 'OTHER') : '';
  $('adminSongFormJacketFile').value = '';
  $('adminSongFormJacketUrl').value = '';
  renderLevelInputs(row?.levels);
  showTitleNote('');
  showPlacement();
  for (const element of $('adminSongFormMask').querySelectorAll('[data-song-form]')) {
    element.classList.toggle('hidden', (element.dataset.songForm === 'edit') !== Boolean(row));
  }
  $('adminSongFormMask').style.display = 'flex';
  $('adminSongFormMask').querySelector('.admin-dialog-body').scrollTop = 0;
  if (row) void showCurrentPlacement();
  else setTimeout(() => $('adminSongFormTitle').focus(), 0);
}

// 曲名欄のすぐ下の1行。同じ曲名の警告や、続けて追加するときの登録結果を出す。
function showTitleNote(message, { isWarning = false, canOpen = false } = {}) {
  $('adminSongFormTitleNote').classList.toggle('is-warning', isWarning);
  $('adminSongFormTitleNoteText').textContent = message;
  $('btnAdminSongFormOpenExisting').classList.toggle('hidden', !canOpen);
}

function showPlacement(text = '') {
  const button = $('btnAdminSongFormPosition');
  const isMissing = !text && !placement;
  button.classList.toggle('is-missing', isMissing);
  button.querySelector('span').textContent = text || (
    isMissing ? '選んでください'
      : placement.afterTitle == null ? 'いちばん上'
        : `「${placement.afterTitle}」の次`);
}

async function getGroup(initialGroup) {
  if (!groupCache.has(initialGroup)) {
    groupCache.set(initialGroup, await fetchSongGroup(activeVersionId, initialGroup));
  }
  return groupCache.get(initialGroup);
}

async function showCurrentPlacement() {
  const session = formSession;
  const { title, initial_group: initialGroup, official_order: order } = editingRow;
  if (!initialGroup || order == null) return;
  showPlacement('確認中...');
  try {
    const songs = await getGroup(initialGroup);
    if (session !== formSession || placement) return;
    const previous = songs[songs.findIndex(song => song.title === title) - 1];
    showPlacement(previous ? `「${previous.title}」の次` : 'いちばん上');
  } catch {
    if (session === formSession) showPlacement('今の位置のまま');
  }
}

// 曲名順で入りそうな位置を仮に選ぶ。漢字で始まる曲は読みが分からないので選んでもらう。
async function guessPlacement() {
  const session = formSession;
  const title = normalizeSongTitle($('adminSongFormTitle').value);
  const initialGroup = $('adminSongFormInitial').value;
  placement = null;
  isPlacementChosen = false;
  if (editingRow && initialGroup === editingRow.initial_group) {
    showPlacement();
    await showCurrentPlacement();
    return;
  }
  if (!title || !initialGroup || startsWithKanji(title)) {
    showPlacement();
    return;
  }
  const songs = (await getGroup(initialGroup)).filter(song => song.title !== editingRow?.title);
  if (session !== formSession || isPlacementChosen || initialGroup !== $('adminSongFormInitial').value) return;
  placement = { initialGroup, afterTitle: songs[guessSongIndex(songs, title) - 1]?.title ?? null };
  showPlacement();
}

// 大文字小文字だけが違う曲は別の曲として登録できる（例：Fireball と FIREBALL）。
async function findSameTitles(title) {
  const { data, error } = await supabase
    .from('songs')
    .select('title')
    .eq('version_id', activeVersionId)
    .ilike('title', title.replace(/[\\%_]/g, '\\$&'))
    .limit(50);
  if (error) throw error;
  return [...new Set((data ?? []).map(song => song.title))];
}

async function checkNewTitle() {
  clearTimeout(titleTimer);
  titleTimer = null;
  if (editingRow) return;
  const session = formSession;
  const title = normalizeSongTitle($('adminSongFormTitle').value);
  const isStale = () => session !== formSession || title !== normalizeSongTitle($('adminSongFormTitle').value);
  if (!isInitialChosen) $('adminSongFormInitial').value = guessInitialGroup(title);

  const guess = isPlacementChosen ? null : guessPlacement();
  const sameTitles = title ? await findSameTitles(title) : [];
  await guess;
  if (isStale()) return;
  isDuplicate = sameTitles.includes(title);
  if (isDuplicate) showTitleNote('同じ曲名がすでにあります。', { isWarning: true, canOpen: true });
  else if (sameTitles.length) showTitleNote(`よく似た「${sameTitles[0]}」があります。`, { isWarning: true });
  else showTitleNote('');
}

async function openExistingSong() {
  const title = normalizeSongTitle($('adminSongFormTitle').value);
  try {
    const { rows } = await getAdminSongMasterPage(title, 0, 200, activeVersionId);
    const row = rows.find(song => song.title === title);
    if (!row) throw new Error('曲が見つかりません。');
    openAdminSongForm(row);
  } catch (error) {
    await showSiteDialog('曲を開けませんでした: ' + error.message, 'エラー');
  }
}

async function choosePosition() {
  const title = normalizeSongTitle($('adminSongFormTitle').value);
  const initialGroup = $('adminSongFormInitial').value;
  if (!title) {
    await showSiteDialog('先に曲名を入力してください。', '並べる位置');
    return;
  }
  const session = formSession;
  const chosen = await openSongPosition({ title: editingRow?.title || title, start: placement, initialGroup });
  if (!chosen || session !== formSession) return;
  placement = chosen;
  isPlacementChosen = true;
  isInitialChosen = true;
  $('adminSongFormInitial').value = chosen.initialGroup;
  showPlacement();
}

function collectSong() {
  const title = normalizeSongTitle($('adminSongFormTitle').value);
  const type = $('adminSongFormType').value;
  const levels = Object.fromEntries(MASTER_PARTS.map(part => [
    part, $('adminSongFormLevels').querySelector(`[data-song-form-level="${part}"]`).value.trim()
  ]));
  if (!title) throw new Error('曲名を入力してください。');
  if (isDuplicate) throw new Error('同じ曲名がすでにあります。');
  if (!placement && $('adminSongFormInitial').value !== editingRow?.initial_group) {
    throw new Error($('adminSongFormInitial').value ? '並べる位置を選んでください。' : '頭文字を選んでください。');
  }
  if (!type) throw new Error('HOTかOTHERを選んでください。');
  if (!Object.values(levels).some(Boolean)) throw new Error('難易度を1つ以上入力してください。');
  return { originalTitle: editingRow?.title || '', title, isHot: type === 'HOT', levels };
}

async function saveForm(button, addNext = false) {
  const original = button.textContent;
  const buttons = $('adminSongFormMask').querySelectorAll('.admin-dialog-actions button');
  const isNew = !editingRow;
  const versionId = activeVersionId;
  const jacket = {
    file: isNew ? $('adminSongFormJacketFile').files?.[0] : null,
    url: isNew ? $('adminSongFormJacketUrl').value.trim() : ''
  };
  let jacketError = null;
  let title;
  try {
    for (const item of buttons) item.disabled = true;
    button.textContent = '保存中...';
    // 入力した直後に押されても、同じ曲名の確認と位置の推定を終えてから保存する。
    if (isNew) await checkNewTitle();
    const song = collectSong();
    title = song.title;
    checkJacketInput(jacket);
    song.initialGroup = placement?.initialGroup ?? editingRow.initial_group;
    song.officialOrder = placement
      ? await reserveSongOrder(versionId, song.originalTitle || title, placement)
      : editingRow.official_order;
    await saveMasterSongRows([song], versionId);
    if (jacket.file || jacket.url) {
      try {
        await saveJacket(title, jacket);
      } catch (error) {
        jacketError = error;
      }
    }
  } catch (error) {
    await showSiteDialog((isNew ? '曲を登録できませんでした: ' : '曲を保存できませんでした: ') + error.message, 'エラー');
    return;
  } finally {
    for (const item of buttons) item.disabled = false;
    button.textContent = original;
  }

  if (addNext) {
    const type = $('adminSongFormType').value;
    openAdminSongForm();
    $('adminSongFormType').value = type;
    showTitleNote(`「${title}」を登録しました。`);
  } else {
    closeAdminSongForm();
  }
  await reloadMasterSongs();
  if (jacketError) {
    await showSiteDialog(
      `「${title}」は登録しましたが、画像を保存できませんでした: ${jacketError.message}\n一覧からもう一度画像を登録してください。`, 'エラー');
  } else if (!addNext) {
    await showSiteDialog(`「${title}」を${isNew ? '登録' : '保存'}しました。`, '保存完了');
  }
}

async function deleteSong() {
  const row = editingRow;
  if (!row) return;
  if (!await showSiteConfirm(
    `「${row.title}」の全パートを曲マスターから削除しますか？\n登録済みユーザー記録も影響を受けるため注意してください。`,
    '曲マスター削除',
    '削除する'
  )) return;
  const button = $('btnAdminSongFormDelete');
  try {
    button.disabled = true;
    await deleteMasterSongTitle(row.title, activeVersionId);
    closeAdminSongForm();
    await reloadMasterSongs();
  } catch (e) {
    await showSiteDialog('曲マスター削除に失敗しました: ' + e.message, 'エラー');
  } finally {
    button.disabled = false;
  }
}

const logGuessError = error => console.warn('[admin songs] 位置を推定できませんでした:', error);

export function bindAdminSongFormEvents() {
  $('adminSongFormInitial').add(new Option('選択', ''));
  for (const group of INITIAL_GROUPS) $('adminSongFormInitial').add(new Option(group, group));
  $('btnAdminSongFormClose').addEventListener('click', closeAdminSongForm);
  $('btnAdminSongFormSave').addEventListener('click', event => saveForm(event.currentTarget));
  $('btnAdminSongFormSaveNext').addEventListener('click', event => saveForm(event.currentTarget, true));
  $('btnAdminSongFormDelete').addEventListener('click', deleteSong);
  $('btnAdminSongFormJacket').addEventListener('click', () => openAdminJacket(editingRow));
  $('btnAdminSongFormOpenExisting').addEventListener('click', openExistingSong);
  $('btnAdminSongFormPosition').addEventListener('click', choosePosition);
  $('adminSongFormTitle').addEventListener('input', () => {
    if (editingRow) return;
    isDuplicate = false;
    showTitleNote('');
    clearTimeout(titleTimer);
    titleTimer = setTimeout(() => checkNewTitle().catch(logGuessError), 300);
  });
  $('adminSongFormInitial').addEventListener('change', () => {
    isInitialChosen = Boolean($('adminSongFormInitial').value);
    guessPlacement().catch(logGuessError);
  });
}
