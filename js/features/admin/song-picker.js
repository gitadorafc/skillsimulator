// 頭文字の一覧から曲を選ぶ欄。曲登録の画面と、プレイヤー検索と共通の部品。
import { $ } from '../../utils/dom.js';
import { appState } from '../../core/state.js';
import { activeInstrument, activeVersionId } from '../../core/version-and-instrument.js';
import { renderAdminSongPickerOptions } from '../../admin-renderer.js';
import { adminSongCategory } from '../../admin-song-utils.js';
import { getAdminSongPickerChoices } from '../../admin.js';
import { selectSongTitle } from '../records/song-suggest.js';

// 選んだ頭文字の曲を、公式の並び順で曲名の欄へ入れる。曲登録とプレイヤー検索で使う。
export function renderSongPickerOptions(initialSelect, songSelect, choices, currentTitle = '') {
  const group = initialSelect.value;
  if (!group) {
    songSelect.innerHTML = '<option value="">先に頭文字を選択</option>';
    songSelect.disabled = true;
    return;
  }

  const rows = choices
    .filter(row => group === 'new'
      ? row.isHot
      : adminSongCategory(row) === group)
    .sort((a, b) => {
      const aOrder = Number.isFinite(a.officialOrder) ? a.officialOrder : Number.MAX_SAFE_INTEGER;
      const bOrder = Number.isFinite(b.officialOrder) ? b.officialOrder : Number.MAX_SAFE_INTEGER;
      return aOrder - bOrder ||
        a.title.localeCompare(b.title, 'ja', { numeric:true, sensitivity:'base' });
    });

  songSelect.innerHTML = renderAdminSongPickerOptions(rows);
  songSelect.value = rows.some(row => row.title === currentTitle) ? currentTitle : '';
  songSelect.disabled = rows.length === 0;
}

// 曲の一覧を返す。直前と同じバージョン・機種なら読み込み済みのものを使う。
// 読み込み中と失敗は曲名の欄に表示し、失敗したときは null を返す。
export async function loadSongPickerChoices(songSelect, versionId, instrument) {
  const key = `${versionId}:${instrument}`;
  if (appState.adminSongPickerKey === key && appState.adminSongPickerChoices.length) {
    return appState.adminSongPickerChoices;
  }
  songSelect.disabled = true;
  songSelect.innerHTML = '<option value="">曲名を読み込み中...</option>';
  try {
    const rows = await getAdminSongPickerChoices(versionId, instrument);
    appState.adminSongPickerChoices = rows;
    appState.adminSongPickerKey = key;
    return rows;
  } catch (error) {
    console.error('曲名候補の取得に失敗:', error);
    songSelect.disabled = true;
    songSelect.innerHTML = '<option value="">候補を取得できません</option>';
    return null;
  }
}

export function renderAdminSongPickerCandidates() {
  renderSongPickerOptions(
    $('adminSongInitialFilter'), $('adminSongCandidate'),
    appState.adminSongPickerChoices, $('formTitle').value
  );
}

// 「頭文字の一覧から選ぶ」の開閉。曲の一覧は最初に開いたときだけ読み込む。
export function setSongPickerOpen(open) {
  $('adminSongPicker').classList.toggle('hidden', !open);
  $('btnToggleSongPicker').setAttribute('aria-expanded', String(open));
  if (!open) {
    $('adminSongInitialFilter').value = '';
    $('adminSongCandidate').value = '';
    return;
  }
  prepareAdminSongPicker().catch(console.error);
}

async function prepareAdminSongPicker() {
  if (!activeVersionId) return;
  const versionId = activeVersionId;
  const instrument = activeInstrument;
  const rows = await loadSongPickerChoices($('adminSongCandidate'), versionId, instrument);
  if (!rows || versionId !== activeVersionId || instrument !== activeInstrument) return;
  renderAdminSongPickerCandidates();
}

export function bindAdminSongPickerEvents() {
  $('adminSongCandidate')?.addEventListener('change', async event => {
    const title = event.target.value;
    if (!title) return;
    setSongPickerOpen(false);
    await selectSongTitle(title);
  });
  $('btnToggleSongPicker').addEventListener('click', () =>
    setSongPickerOpen($('adminSongPicker').classList.contains('hidden')));
}
