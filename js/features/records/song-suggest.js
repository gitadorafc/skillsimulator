// スコア登録画面の曲名候補と、難易度の修正報告。
import { $, hide } from '../../utils/dom.js';
import { appState } from '../../core/state.js';
import { activeInstrument, activeVersionId } from '../../core/version-and-instrument.js';
import { renderSongSuggestions } from '../../score-form-renderer.js';
import { partsForInstrument } from '../../utils/song-constants.js';
import { searchSongsByTitle } from '../../utils/search-key.js';
import { getAdminSongCatalogCached } from '../songs/song-catalog.js';
import { refreshSelectedPart, showPartsOfSong, updateSkillPreview } from './score-form.js';
import { getGfDefaultOption } from '../settings/display-settings.js';

export let songSuggestTimer = null;

export async function suggestSongs() {
  const requestSeq = ++appState.songSuggestRequestSeq;
  const title = $('formTitle').value.trim();
  const versionId = activeVersionId;
  const instrument = activeInstrument;

  appState.selectedSong = null;
  if (!appState.editingScoreId) {
    appState.previousScoreSettingsRequestSeq++;
    $('formOption').value = activeInstrument === 'GF'
      ? getGfDefaultOption()
      : 'NORMAL';
    $('formDmOption').value = 'NORMAL';
    $('formPrivateComment').value = '';
  }
  $('formLevel').value = '';
  $('formLevel').readOnly = true;
  hide('masterRequestArea');
  updateSkillPreview();

  if (!title) {
    $('songSuggestions').innerHTML = '';
    $('partSelect').setAvailable(null);
    return;
  }

  try {
    // 候補検索と、入力した曲名が曲データにあるかの確認を並列で実行して待ち時間を短縮する。
    const [rows, songParts] = await Promise.all([
      getAdminSongCatalogCached(versionId)
        .then(songs => searchSongsByTitle(songs, title, partsForInstrument(instrument)).slice(0, 30)),
      showPartsOfSong(title)
    ]);

    // 文字入力中に古い検索結果が後から返ってきても画面へ反映しない。
    // 例：「一網」検索の応答が「一網打尽」検索より後に返るケースを防止。
    if (
      requestSeq !== appState.songSuggestRequestSeq ||
      $('formTitle').value.trim() !== title ||
      activeVersionId !== versionId ||
      activeInstrument !== instrument
    ) {
      return;
    }

    $('songSuggestions').innerHTML = renderSongSuggestions(rows, title, Boolean(songParts));

    // 入力途中の完全一致では自動確定しない。
    // Flow → Flower のように続けて入力できる仕様を維持する。
    appState.selectedSong = null;
    $('formLevel').value = '';
    $('formLevel').readOnly = true;
      hide('masterRequestArea');
    updateSkillPreview();
  } catch (e) {
    if (requestSeq === appState.songSuggestRequestSeq) {
      console.error(e);
    }
  }
}

function scheduleSongSuggestions() {
  clearTimeout(songSuggestTimer);
  songSuggestTimer = setTimeout(() => {
    suggestSongs();
  }, 60);
}

export async function selectSongTitle(title) {
  // A committed title supersedes any pending suggestion request.
  ++appState.songSuggestRequestSeq;
  clearTimeout(songSuggestTimer);
  $('formTitle').value = title;
  $('songSuggestions').innerHTML = '';
  await refreshSelectedPart();
}

// 曲名候補の選択。
async function handleSuggestionClick(e) {
  const suggestion = e.target.closest('.suggestion');

  if (suggestion) {
    if (suggestion.dataset.requestTitle) {
      $('formTitle').value = suggestion.dataset.requestTitle;
      $('songSuggestions').innerHTML = '';
      await refreshSelectedPart();
    } else {
      await selectSongTitle(suggestion.dataset.title);
    }
  }
}

export function bindSongSuggestEvents() {
  $('formTitle').addEventListener('input', scheduleSongSuggestions);

  // IME変換確定時は待ち時間なしで最新候補を再取得する。
  // iPhone/日本語入力で入力完了後に候補が追いつかないケースを減らす。
  $('formTitle').addEventListener('compositionend', () => {
    clearTimeout(songSuggestTimer);
    suggestSongs();
  });

  document.addEventListener('click', handleSuggestionClick);
}
