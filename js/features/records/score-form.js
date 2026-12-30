// スコアの登録・編集画面。
import '../../utils/choice-buttons.js';
import { $, hide, show } from '../../utils/dom.js';
import { GF_OPTIONS } from '../../utils/song-constants.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { recordMyActivity } from '../../core/profile.js';
import {
  getAppScroller, getMainPageScrollTop, pinBodyAt, scrollMainPageTo, syncGlobalModalScrollLock,
  unpinBody
} from '../../core/scroll.js';
import { currentUserId } from '../../core/session.js';
import { appState } from '../../core/state.js';
import { render } from '../../core/tabs.js';
import {
  activeInstrument, activeVersionId, instrumentParts,
  updateDmBassMirrorFieldVisibility
} from '../../core/version-and-instrument.js';
import { isAdminConfirmedSongPartChange } from '../../admin-menu-behavior.js';
import { savePrivateScoreComment } from '../../score-comments.js';
import { setMyScoreTags } from '../../score-tags.js';
import { calcSkill, deleteScore, formatLevel, formatRate, formatSkill, saveScore } from '../../scores.js';
import { getSongByTitleAndPart, getSongParts, requestSongMaster } from '../../songs.js';
import { supabase } from '../../supabase.js';
import { setSongPickerOpen } from '../admin/song-picker.js';
import { loadScores } from './record-list.js';
import { songSuggestTimer, suggestSongs } from './song-suggest.js';
import { refreshScoreTagChoices, scoreTagMap } from './tags.js';
import { getGfDefaultOption } from '../settings/display-settings.js';

let autoLoadedExistingScore = false;
let scoreModalScrollY = 0;
// 編集を始めたスコア。曲データからパートが消えていても、このパートは選べるままにする。
let openedScore = null;

// 選んだ曲にあるパートだけを表示する。曲データに無い曲は、登録依頼のためにすべて表示する。
export async function showPartsOfSong(title) {
  const instrument = activeInstrument;
  let parts = null;
  try {
    parts = await getSongParts(title, instrument, activeVersionId);
  } catch (error) {
    console.error('曲のパートの取得に失敗:', error);
  }
  if ($('formTitle').value.trim() !== title || instrument !== activeInstrument) return null;
  if (parts && openedScore?.title === title && !parts.includes(openedScore.part)) parts.push(openedScore.part);
  $('partSelect').setAvailable(parts);
  return parts;
}

async function applyPreviousScoreSettings(title, part) {
  if (appState.editingScoreId) return;

  const requestSeq = ++appState.previousScoreSettingsRequestSeq;
  const versionId = activeVersionId;
  const cleanTitle = String(title || '').trim();
  const cleanPart = String(part || '');

  // 前の曲・パートから値が残らないよう、取得前に初期値へ戻す。
  // GFは機能設定で保存したデフォルトオプションを維持し、
  // 過去データが見つかった場合だけ、その曲の設定で上書きする。
  $('formOption').value = activeInstrument === 'GF'
    ? getGfDefaultOption()
    : 'NORMAL';
  $('formDmOption').value = 'NORMAL';
  $('formPrivateComment').value = '';
  const initialOption = $('formOption').value;
  const initialDmOption = $('formDmOption').value;
  const initialComment = $('formPrivateComment').value;

  if (!cleanTitle || !cleanPart || !versionId) return;

  try {
    const { data, error } = await supabase.rpc('get_my_previous_score_settings', {
      p_title: cleanTitle,
      p_part: cleanPart,
      p_version_id: versionId
    });
    if (error) throw error;

    if (
      requestSeq !== appState.previousScoreSettingsRequestSeq ||
      appState.editingScoreId ||
      versionId !== activeVersionId ||
      cleanTitle !== $('formTitle').value.trim() ||
      cleanPart !== $('partSelect').value
    ) {
      return;
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return;

    const option = String(row.play_option || 'NORMAL');
    if (activeInstrument === 'DM') {
      if ($('formDmOption').value === initialDmOption) {
        $('formDmOption').value = option === 'BASS_MIRROR'
          ? 'BASS_MIRROR'
          : 'NORMAL';
      }
    } else if ($('formOption').value === initialOption) {
      $('formOption').value = GF_OPTIONS.includes(option) ? option : 'NORMAL';
    }

    if ($('formPrivateComment').value === initialComment) {
      $('formPrivateComment').value = String(row.private_comment || '').slice(0, 100);
    }
  } catch (error) {
    // SQL適用前でも登録自体は止めず、引き継ぎだけを無効にする。
    console.warn('前バージョン設定の取得失敗:', error);
  }
}

// コメントやタグが付いている曲では、折りたたみを開いて見えるようにする。
function openNoteDetailsIfFilled() {
  $('scoreNoteDetails').open = Boolean($('formPrivateComment').value.trim());
}

export function openScoreModal(score = null, skipInitialFocus = false) {
  appState.previousScoreSettingsRequestSeq++;
  appState.editingScoreId = score?.score_id || null;
  openedScore = score;
  autoLoadedExistingScore = false;
  appState.selectedSong = score?.song_id ? {
    id: score.song_id,
    title: score.title,
    part: score.part,
    level: score.level,
    is_hot: score.is_hot
  } : null;

  $('domModalTitle').textContent = score ? '登録情報の編集' : 'スコア登録';
  $('formTitle').value = score?.title || '';
  $('partSelect').setInstrument(activeInstrument);
  $('partSelect').value = score?.part || instrumentParts()[0];
  if (score) void showPartsOfSong(score.title);
  $('formLevel').value = score ? formatLevel(score.level) : '';
  $('formLevel').readOnly = !score || Boolean(score.song_id || score.song_request_id);
  $('formRate').value = score ? formatRate(score.achievement_rate) : '';
  $('formFc').value = score?.fc === 'FC' ? 'FC' : '';
  $('formOption').value = activeInstrument === 'DM'
    ? 'NORMAL'
    : (score?.play_option || getGfDefaultOption());
  updateDmBassMirrorFieldVisibility();
  $('formDmOption').value =
    activeInstrument === 'DM' &&
    score?.play_option === 'BASS_MIRROR'
      ? 'BASS_MIRROR'
      : 'NORMAL';
  $('formSkill').textContent = score ? formatSkill(score.skill) : '-';

  // コメントは本人だけが入力・参照できる非公開項目。
  $('scorePrivateCommentGroup').classList.remove('hidden');
  $('formPrivateComment').value = score?.private_comment || '';
  $('scoreTagGroup').classList.remove('hidden');
  refreshScoreTagChoices(score?.score_id || null);

  $('songSuggestions').innerHTML = '';
  setSongPickerOpen(false);
  $('btnSubmitForm').textContent = '保存する';
  $('editDeleteArea').classList.toggle('hidden', !score);
  hide('masterRequestArea');

  // iOS Safariではモーダル内のinputにフォーカスすると、
  // 背景ページ側のスクロール位置まで動くことがある。
  // 開く前の位置を保存してbodyを固定し、背景を一切動かさない。
  scoreModalScrollY = getMainPageScrollTop();
  document.body.classList.add('score-modal-open');
  if (!getAppScroller()) {
    pinBodyAt(scoreModalScrollY);
  }

  openNoteDetailsIfFilled();
  $('domModal').style.display = 'flex';

  if (!score && !skipInitialFocus) {
    requestAnimationFrame(() => $('formTitle').focus({ preventScroll: true }));
  }
}

export function closeModal() {
  appState.previousScoreSettingsRequestSeq++;
  appState.scoreTagChoiceRequestSeq++;
  appState.scoreTagsLoading = false;
  // iOS Safariではキーボードを閉じた直後にVisualViewportと
  // ページレイアウトの再計算がずれることがあるため、
  // blur → body固定解除 → 再描画 → scroll復元の順で処理する。
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }

  $('domModal').style.display = 'none';
  document.body.classList.remove('score-modal-open');

  unpinBody();

  const returnToCatalog = appState.catalogScoreReturn;
  appState.catalogScoreReturn = null;
  if (returnToCatalog && returnToCatalog.userId === currentUserId
      && returnToCatalog.versionId === activeVersionId) {
    $('songCatalogMask').style.display = 'flex';
  }

  const restoreY = scoreModalScrollY;

  appState.editingScoreId = null;
  autoLoadedExistingScore = false;
  appState.selectedSong = null;

  // 登録一覧を一度再描画して、Safariに残った不正なレイアウトキャッシュを破棄。
  render();

  const repairViewport = () => {
    // 一時的に再フローを強制
    document.documentElement.classList.add('ios-viewport-repair');
    void document.documentElement.offsetHeight;
    document.documentElement.classList.remove('ios-viewport-repair');

    scrollMainPageTo(restoreY);
  };

  repairViewport();
  requestAnimationFrame(() => {
    repairViewport();
    requestAnimationFrame(repairViewport);
  });

  // キーボードが完全に閉じた後にも最終補正
  setTimeout(repairViewport, 120);

  requestAnimationFrame(syncGlobalModalScrollLock);
}

export async function refreshSelectedPart() {
  const title = $('formTitle').value.trim();

  // 新規登録画面から自動的に既存データを読み込んだ後、別の曲・パートへ
  // 変更した場合は通常の新規登録状態へ戻す。
  if (autoLoadedExistingScore) {
    appState.editingScoreId = null;
    autoLoadedExistingScore = false;
    $('domModalTitle').textContent = 'スコア登録';
    $('formRate').value = '';
    $('formFc').value = '';
    $('formOption').value = activeInstrument === 'DM'
      ? 'NORMAL'
      : getGfDefaultOption();
    $('formDmOption').value = 'NORMAL';
    $('formPrivateComment').value = '';
    $('formSkill').textContent = '-';
    $('editDeleteArea').classList.add('hidden');
    refreshScoreTagChoices();
  }

  appState.selectedSong = null;
  $('formLevel').value = '';
  $('formLevel').readOnly = true;
  hide('masterRequestArea');

  await showPartsOfSong(title);
  if ($('formTitle').value.trim() !== title) return;
  const part = $('partSelect').value;
  if (!title || !part) {
    updateSkillPreview();
    return;
  }

  try {
    const song = await getSongByTitleAndPart(title, part, activeVersionId);
    if (song) {
      appState.selectedSong = song;
      $('formLevel').value = formatLevel(song.level);
      $('formLevel').readOnly = true;
      $('btnSubmitForm').textContent = '保存する';
      hide('masterRequestArea');

      // 既に登録済みの曲・パートなら現在値を表示し、保存時は既存行を更新する。
      if (!appState.editingScoreId) {
        const existingScore = appState.scores.find(score =>
          String(score.song_id || '') === String(song.id)
        );
        if (existingScore) {
          appState.editingScoreId = existingScore.score_id;
          autoLoadedExistingScore = true;
          $('domModalTitle').textContent = '登録情報の編集';
          $('formRate').value = formatRate(existingScore.achievement_rate);
          $('formFc').value = existingScore.fc === 'FC' ? 'FC' : '';
          $('formOption').value = activeInstrument === 'DM'
            ? 'NORMAL'
            : (existingScore.play_option || getGfDefaultOption());
          $('formDmOption').value =
            activeInstrument === 'DM' && existingScore.play_option === 'BASS_MIRROR'
              ? 'BASS_MIRROR'
              : 'NORMAL';
          $('formPrivateComment').value = existingScore.private_comment || '';
          $('formSkill').textContent = formatSkill(existingScore.skill);
          $('editDeleteArea').classList.remove('hidden');
          refreshScoreTagChoices(existingScore.score_id);
          openNoteDetailsIfFilled();
        }
      }
    } else {
      setMissingMasterState();
    }
  } catch (e) {
    console.error(e);
    setMissingMasterState();
  }

  if (!autoLoadedExistingScore) {
    await applyPreviousScoreSettings(title, part);
  }
  updateSkillPreview();
}

function setMissingMasterState() {
  appState.selectedSong = null;
  $('formLevel').readOnly = false;
  $('formLevel').placeholder = '例 8.50';
  $('songSuggestions').innerHTML = '';
  $('btnSubmitForm').textContent = '登録依頼して保存';
  show('masterRequestArea');
  updateSkillPreview();
}

export function updateSkillPreview() {
  const level = Number($('formLevel').value);
  const rateText = $('formRate').value;
  const rate = Number(rateText);

  $('formSkill').textContent =
    $('formLevel').value && rateText !== '' && Number.isFinite(level) && Number.isFinite(rate)
      ? formatSkill(calcSkill(level,rate))
      : '-';
}

async function submitScore() {
  const title = $('formTitle').value.trim();
  const part = $('partSelect').value;
  const rate = $('formRate').value;

  if (appState.scoreTagsLoading) throw new Error('タグを確認中です。少し待ってから保存してください。');
  if (!title) throw new Error('曲名を入力してください。');
  if (rate === '') throw new Error('達成率を入力してください。');

  // 保留中のスコアは、曲とパートを変えない限り、管理者の承認か却下まで保留のままにする。
  const keepsWaiting = Boolean(appState.editingScoreId && openedScore?.song_request_id
    && openedScore.score_id === appState.editingScoreId
    && openedScore.title === title && openedScore.part === part);

  if (keepsWaiting) appState.selectedSong = null;
  else if (!appState.selectedSong || appState.selectedSong.title !== title || appState.selectedSong.part !== part) {
    appState.selectedSong = await getSongByTitleAndPart(title, part, activeVersionId);
  }

  let songId = appState.selectedSong?.id || null;
  let requestId = null;

  // マスター未登録なら、申請とスコア保存を同時に行う
  if (!songId && !keepsWaiting) {
    // 候補を選ばずに保存したときも、難易度の入力欄と説明を表示する。
    setMissingMasterState();
    const level = $('formLevel').value;
    if (!level) throw new Error('登録依頼する難易度を入力してください。');

    const numericLevel = Number(level);
    if (!Number.isFinite(numericLevel) || numericLevel <= 0 || numericLevel > 9.99) {
      throw new Error('難易度は0.01～9.99の範囲で入力してください。');
    }

    const request = await requestSongMaster({
      title,
      part,
      proposedLevel: level,
      versionId: activeVersionId
    });

    // 申請直前の再照合で既存マスターが見つかった場合は、
    // 新規申請を作らず既存song_idへ保存する。
    if (request?.existing_song_id) {
      songId = request.existing_song_id;
      appState.selectedSong = {
        id: request.existing_song_id,
        title: request.title,
        part: request.part,
        level: request.level,
        is_hot: request.is_hot
      };
    } else {
      requestId = request.id;
    }
  }

  const numericRate = Number(rate);
  const autoFc = numericRate === 100 ? 'EXC' : $('formFc').value;
  const playOption = activeInstrument === 'DM'
    ? ($('formDmOption').value === 'BASS_MIRROR' ? 'BASS_MIRROR' : 'NORMAL')
    : $('formOption').value;

  const savedScoreId = await saveScore({
    scoreId: appState.editingScoreId,
    songId,
    requestId,
    achievementRate: rate,
    fc: autoFc,
    playOption,
    keepChart: keepsWaiting
  });

  const selectedTagIds = Array.from(
    document.querySelectorAll('#scoreTagChoices input[type="checkbox"]:checked'),
    input => input.value
  );
  await setMyScoreTags(savedScoreId, selectedTagIds);
  scoreTagMap.set(savedScoreId, new Set(selectedTagIds));

  await savePrivateScoreComment({
    scoreId: savedScoreId,
    songId,
    requestId,
    comment: $('formPrivateComment').value
  });

  await recordMyActivity('EDIT');
  closeModal();
  await loadScores();
}

export function bindScoreFormEvents() {
  $('btnHeaderAdd').addEventListener('click', () => openScoreModal());

  $('partSelect').addEventListener('change', async () => {
    const confirmedAdminTitle = isAdminConfirmedSongPartChange(appState.selectedSong, $('formTitle').value);
    ++appState.songSuggestRequestSeq;
    clearTimeout(songSuggestTimer);
    if (confirmedAdminTitle) {
      // Changing only the part of a selected song must not reopen the title picker.
      $('songSuggestions').replaceChildren();
    } else if ($('formTitle').value.trim()) {
      await suggestSongs();
    }
    await refreshSelectedPart();
  });
  $('formLevel').addEventListener('input', updateSkillPreview);
  $('formRate').addEventListener('input', updateSkillPreview);
  $('btnSubmitForm').addEventListener('click', async () => {
    const button = $('btnSubmitForm');
    const originalText = button.textContent;

    try {
      button.disabled = true;
      button.textContent = '保存中';

      await submitScore();
    } catch (e) {
      await showSiteDialog(
        e?.message || '保存に失敗しました。',
        '保存エラー'
      );
    } finally {
      button.disabled = false;

      // モーダルがまだ開いている場合だけ元の表示へ戻す
      if ($('domModal').style.display !== 'none') {
        if (appState.selectedSong) {
          button.textContent = '保存する';
        } else {
          button.textContent = originalText.includes('登録依頼')
            ? '登録依頼して保存'
            : '保存する';
        }
      }
    }
  });
  $('btnDeleteEditingScore').addEventListener('click', async () => {
    if (!appState.editingScoreId) return;

    const ok = await showSiteConfirm(
      'この登録データを削除しますか？\nこの操作は元に戻せません。',
      '登録データの削除',
      '削除する'
    );
    if (!ok) return;

    const scoreId = appState.editingScoreId;
    try {
      $('btnDeleteEditingScore').disabled = true;
      await deleteScore(scoreId);
      await recordMyActivity('EDIT');
      closeModal();
      await loadScores();
    } catch (e) {
      await showSiteDialog('削除に失敗しました: ' + e.message, 'エラー');
    } finally {
      $('btnDeleteEditingScore').disabled = false;
    }
  });

  $('btnCancelForm').addEventListener('click', closeModal);
}
