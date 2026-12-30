// 曲マスターへ追加する曲の候補選択。
import { $ } from '../../utils/dom.js';
import { appState } from '../../core/state.js';
import { activeInstrument, activeVersionId } from '../../core/version-and-instrument.js';
import { renderAdminSongPickerOptions } from '../../admin-renderer.js';
import { adminSongCategory } from '../../admin-song-utils.js';
import { getAdminSongPickerChoices } from '../../admin.js';
import { selectSongTitle } from '../records/song-suggest.js';

export function renderAdminSongPickerCandidates() {
  const initialSelect = $('adminSongInitialFilter');
  const songSelect = $('adminSongCandidate');
  if (!initialSelect || !songSelect) return;

  const group = initialSelect.value;
  const currentTitle = $('formTitle')?.value || '';

  if (!group) {
    songSelect.innerHTML = '<option value="">頭文字を選択してください</option>';
    songSelect.disabled = true;
    return;
  }

  const rows = appState.adminSongPickerChoices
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

  const key = `${activeVersionId}:${activeInstrument}`;
  if (appState.adminSongPickerKey === key && appState.adminSongPickerChoices.length) {
    renderAdminSongPickerCandidates();
    return;
  }

  const songSelect = $('adminSongCandidate');
  if (songSelect) {
    songSelect.disabled = true;
    songSelect.innerHTML = '<option value="">曲名を読み込み中...</option>';
  }

  try {
    const rows = await getAdminSongPickerChoices(activeVersionId, activeInstrument);
    if (`${activeVersionId}:${activeInstrument}` !== key) return;
    appState.adminSongPickerChoices = rows;
    appState.adminSongPickerKey = key;
    renderAdminSongPickerCandidates();
  } catch (error) {
    console.error('曲名候補の取得に失敗:', error);
    if (songSelect) {
      songSelect.disabled = true;
      songSelect.innerHTML = '<option value="">候補を取得できません</option>';
    }
  }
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
