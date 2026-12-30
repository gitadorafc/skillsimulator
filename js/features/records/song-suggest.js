// スコア登録画面の曲名候補と、難易度の修正報告。
import { $, hide } from '../../utils/dom.js';
import { showSiteDialog } from '../../core/dialogs.js';
import { appState } from '../../core/state.js';
import { activeInstrument, activeVersionId } from '../../core/version-and-instrument.js';
import { renderSongSuggestions } from '../../score-form-renderer.js';
import { formatLevel } from '../../scores.js';
import { getSongByTitleAndPart, requestSongLevelCorrection, searchSongTitles } from '../../songs.js';
import { refreshSelectedPart, updateSkillPreview } from './score-form.js';
import { getGfDefaultOption } from '../settings/display-settings.js';

export let songSuggestTimer = null;

export async function suggestSongs() {
  const requestSeq = ++appState.songSuggestRequestSeq;
  const title = $('formTitle').value.trim();
  const currentPart = $('partSelect').value;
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
  hide('levelCorrectionArea');
  hide('levelCorrectionForm');
  updateSkillPreview();

  if (!title) {
    $('songSuggestions').innerHTML = '';
    return;
  }

  try {
    // 候補検索と完全一致確認を並列で実行して待ち時間を短縮する。
    const [rows, exactCurrentSong] = await Promise.all([
      searchSongTitles(title, instrument, versionId),
      currentPart
        ? getSongByTitleAndPart(title, currentPart, versionId)
        : Promise.resolve(null)
    ]);

    // 文字入力中に古い検索結果が後から返ってきても画面へ反映しない。
    // 例：「一網」検索の応答が「一網打尽」検索より後に返るケースを防止。
    if (
      requestSeq !== appState.songSuggestRequestSeq ||
      $('formTitle').value.trim() !== title ||
      $('partSelect').value !== currentPart ||
      activeVersionId !== versionId ||
      activeInstrument !== instrument
    ) {
      return;
    }

    $('songSuggestions').innerHTML = renderSongSuggestions(rows, title, exactCurrentSong);

    // 入力途中の完全一致では自動確定しない。
    // Flow → Flower のように続けて入力できる仕様を維持する。
    appState.selectedSong = null;
    $('formLevel').value = '';
    $('formLevel').readOnly = true;
    hide('levelCorrectionArea');
    hide('levelCorrectionForm');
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
  $('btnOpenLevelCorrection').addEventListener('click', () => {
    $('correctionLevel').value = appState.selectedSong ? formatLevel(appState.selectedSong.level) : '';
    $('levelCorrectionForm').classList.toggle('hidden');
  });

  $('btnSendLevelCorrection').addEventListener('click', async () => {
    const button = $('btnSendLevelCorrection');
    if (!appState.selectedSong?.id) {
      await showSiteDialog('対象譜面を取得できません。', 'エラー');
      return;
    }

    const proposedLevel = $('correctionLevel').value;
    const numericProposedLevel = Number(proposedLevel);
    if (!proposedLevel || !Number.isFinite(numericProposedLevel) || numericProposedLevel <= 0 || numericProposedLevel > 9.99) {
      await showSiteDialog('難易度は0.01～9.99の範囲で入力してください。', '入力エラー');
      return;
    }

    const original = button.textContent;
    try {
      button.disabled = true;
      button.textContent = '送信中';
      await requestSongLevelCorrection({
        songId: appState.selectedSong.id,
        proposedLevel,
        versionId: activeVersionId
      });
      hide('levelCorrectionForm');
      await showSiteDialog('難易度修正依頼を送信しました。', '送信完了');
    } catch (e) {
      await showSiteDialog(e.message || '難易度修正依頼の送信に失敗しました。', 'エラー');
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  });

  $('formTitle').addEventListener('input', scheduleSongSuggestions);

  // IME変換確定時は待ち時間なしで最新候補を再取得する。
  // iPhone/日本語入力で入力完了後に候補が追いつかないケースを減らす。
  $('formTitle').addEventListener('compositionend', () => {
    clearTimeout(songSuggestTimer);
    suggestSongs();
  });

  document.addEventListener('click', handleSuggestionClick);
}
