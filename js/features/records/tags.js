// タグの設定と、スコアへのタグ付け。
import { $, escapeHtml } from '../../utils/dom.js';
import { closeMenu, openMenu, showMenuSaveStatus } from '../../core/menu.js';
import { syncGlobalModalScrollLock } from '../../core/scroll.js';
import { appState } from '../../core/state.js';
import { render } from '../../core/tabs.js';
import { getMyScoreTagIds, getMyScoreTagMap, getMyTags, replaceMyTags } from '../../score-tags.js';

let myTags = [];
export let scoreTagMap = new Map();
let editingTagRows = [];

function renderTagFilterOptions() {
  const select = $('recordTagFilter');
  if (!select) return;
  const current = select.value;
  select.innerHTML = '<option value="">すべて</option>' + myTags
    .map(tag => `<option value="${escapeHtml(tag.id)}">${escapeHtml(tag.name)}</option>`)
    .join('');
  select.value = myTags.some(tag => tag.id === current) ? current : '';
}

function renderScoreTagChoices(scoreId = null) {
  const target = $('scoreTagChoices');
  if (!target) return;
  const selected = scoreId ? (scoreTagMap.get(scoreId) || new Set()) : new Set();
  target.innerHTML = myTags.length
    ? myTags.map(tag => `
        <label class="score-tag-choice">
          <input type="checkbox" value="${escapeHtml(tag.id)}" ${selected.has(tag.id) ? 'checked' : ''}>
          <span>${escapeHtml(tag.name)}</span>
        </label>`).join('')
    : '<div class="score-tag-empty">タグ設定からタグを追加できます。</div>';
}

export async function refreshScoreTagChoices(scoreId = null) {
  const requestSeq = ++appState.scoreTagChoiceRequestSeq;
  // 前に開いた曲のチェック状態を残さない。
  renderScoreTagChoices();
  appState.scoreTagsLoading = Boolean(scoreId);
  if (!scoreId) return;

  $('scoreTagChoices').innerHTML = '<div class="score-tag-empty">設定済みのタグを確認中...</div>';

  try {
    const tagIds = await getMyScoreTagIds(scoreId);
    if (requestSeq !== appState.scoreTagChoiceRequestSeq || appState.editingScoreId !== scoreId) return;
    scoreTagMap.set(scoreId, new Set(tagIds));
    renderScoreTagChoices(scoreId);
  } catch (error) {
    console.error('登録曲タグ取得エラー:', error);
    if (requestSeq === appState.scoreTagChoiceRequestSeq) {
      $('scoreTagChoices').innerHTML = '<div class="score-tag-load-error">タグを取得できませんでした。編集画面を開き直してください。</div>';
    }
  } finally {
    if (requestSeq === appState.scoreTagChoiceRequestSeq) appState.scoreTagsLoading = false;
  }
}

export function fetchTagData() {
  return Promise.all([getMyTags(), getMyScoreTagMap()]);
}

export async function loadTagData(tagData = fetchTagData()) {
  [myTags, scoreTagMap] = await tagData;
  renderTagFilterOptions();
  render();
}

function renderTagSettingsRows() {
  const target = $('tagSettingsRows');
  target.innerHTML = editingTagRows.length
    ? editingTagRows.map((tag, index) => `
        <div class="tag-settings-row">
          <input type="text" maxlength="20" value="${escapeHtml(tag.name)}" data-tag-name="${index}" aria-label="タグ名 ${index + 1}">
          <button type="button" data-delete-tag="${index}" aria-label="${escapeHtml(tag.name || `タグ${index + 1}`)}を削除">削除</button>
        </div>`).join('')
    : '<div class="tag-settings-empty">タグはまだありません。</div>';
  $('btnAddTagSetting').disabled = editingTagRows.length >= 10;
}

function openTagSettings() {
  closeMenu();
  editingTagRows = myTags.map(tag => ({ id: tag.id, name: tag.name }));
  $('tagSettingsStatus').textContent = '';
  delete $('tagSettingsStatus').dataset.state;
  renderTagSettingsRows();
  $('tagSettingsMask').style.display = 'flex';
  syncGlobalModalScrollLock();
}

export function closeTagSettings(returnToMenu = false) {
  $('tagSettingsMask').style.display = 'none';
  syncGlobalModalScrollLock();
  if (returnToMenu) openMenu();
}

async function saveTagSettings() {
  document.querySelectorAll('[data-tag-name]').forEach(input => {
    const row = editingTagRows[Number(input.dataset.tagName)];
    if (row) row.name = input.value.trim();
  });
  const names = editingTagRows.map(tag => tag.name);
  if (names.some(name => !name)) throw new Error('タグ名を入力してください。');
  if (new Set(names.map(name => name.toLocaleLowerCase('ja'))).size !== names.length) {
    throw new Error('同じ名前のタグは登録できません。');
  }

  const button = $('btnSaveTagSettings');
  const original = button.textContent;
  try {
    button.disabled = true;
    button.textContent = '保存中';
    await replaceMyTags(editingTagRows);
    await loadTagData();
    showMenuSaveStatus('tagSettingsStatus', 'タグ設定を保存しました。');
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

export function bindTagsEvents() {
  $('btnMenuTags').addEventListener('click', openTagSettings);
  $('btnCloseTagSettings').addEventListener('click', () => closeTagSettings(true));
  $('btnCancelTagSettings').addEventListener('click', () => closeTagSettings(true));
  $('tagSettingsMask').addEventListener('click', event => {
    if (event.target === $('tagSettingsMask')) closeTagSettings(true);
  });
  $('btnAddTagSetting').addEventListener('click', () => {
    if (editingTagRows.length >= 10) return;
    editingTagRows.push({ id: null, name: '' });
    renderTagSettingsRows();
    const inputs = document.querySelectorAll('[data-tag-name]');
    inputs[inputs.length - 1]?.focus();
  });
  $('tagSettingsRows').addEventListener('input', event => {
    if (!event.target.matches('[data-tag-name]')) return;
    const row = editingTagRows[Number(event.target.dataset.tagName)];
    if (row) row.name = event.target.value;
  });
  $('tagSettingsRows').addEventListener('click', event => {
    const button = event.target.closest('[data-delete-tag]');
    if (!button) return;
    editingTagRows.splice(Number(button.dataset.deleteTag), 1);
    renderTagSettingsRows();
  });
  $('btnSaveTagSettings').addEventListener('click', async () => {
    try {
      $('tagSettingsStatus').textContent = '';
      delete $('tagSettingsStatus').dataset.state;
      await saveTagSettings();
    } catch (e) {
      $('tagSettingsStatus').textContent = e.message || 'タグを保存できませんでした。';
      delete $('tagSettingsStatus').dataset.state;
    }
  });
}
