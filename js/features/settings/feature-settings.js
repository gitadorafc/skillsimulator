// 設定画面。
import { $ } from '../../utils/dom.js';
import { showSiteDialog } from '../../core/dialogs.js';
import { closeMenu, openMenu } from '../../core/menu.js';
import { getMyFeatureSettings } from '../../core/profile.js';
import { render } from '../../core/tabs.js';
import { supabase } from '../../supabase.js';
import {
  DISPLAY_CUSTOMIZATION_KEYS, applyLightMode, clearPendingLightMode, getGfDefaultOption,
  saveMyDisplaySettingsToSupabase, setPendingLightMode, writeLocalDisplaySettings
} from './display-settings.js';

const AUTO_SAVE_NOTE = '変更はすぐに保存されます。';
let adminFeatureSettingsRequest = 0;
// 最後に保存できた内容。保存に失敗したときは画面をここへ戻す。
let savedSettings = null;
let savedPublic = null;
let saveQueue = Promise.resolve();

function readDisplayInputs() {
  return {
    lightMode: $('settingLightMode').checked,
    skillTargetColumns: $('settingSkillTargetColumns').checked,
    gfDefaultOption: $('settingGfDefaultOption').value
  };
}

function writeDisplayInputs(settings) {
  $('settingLightMode').checked = settings.lightMode;
  $('settingSkillTargetColumns').checked = settings.skillTargetColumns;
  $('settingGfDefaultOption').value = settings.gfDefaultOption;
}

function setPublicInputs(settings) {
  // 現在の公開設定を読み込むまでは操作できないようにし、誤った値での上書きを防ぐ。
  for (const [id, value] of [['settingRecordsPublic', settings?.registrationPublic], ['settingXPublic', settings?.xPublic]]) {
    $(id).checked = Boolean(value);
    $(id).disabled = !settings;
  }
}

function showStatus(message, state = '') {
  $('featureSettingsStatus').textContent = message;
  if (state) $('featureSettingsStatus').dataset.state = state;
  else delete $('featureSettingsStatus').dataset.state;
}

async function openFeatureSettings() {
  const request = ++adminFeatureSettingsRequest;
  closeMenu();
  $('featureSettingsMask').style.display = 'flex';
  showStatus(AUTO_SAVE_NOTE);

  savedSettings = {
    lightMode: applyLightMode(),
    skillTargetColumns: localStorage.getItem(DISPLAY_CUSTOMIZATION_KEYS.skillTargetColumns) === '1',
    gfDefaultOption: getGfDefaultOption()
  };
  writeDisplayInputs(savedSettings);
  savedPublic = null;
  setPublicInputs(null);

  try {
    await saveQueue;
    const settings = await getMyFeatureSettings();
    if (request !== adminFeatureSettingsRequest) return;
    savedPublic = {
      registrationPublic: Boolean(settings.registration_public),
      xPublic: Boolean(settings.x_public)
    };
    setPublicInputs(savedPublic);
  } catch (e) {
    if (request !== adminFeatureSettingsRequest) return;
    $('featureSettingsMask').style.display = 'none';
    await showSiteDialog('機能設定の取得に失敗しました: ' + e.message, 'エラー');
  }
}

export function closeFeatureSettings(returnToMenu = false) {
  adminFeatureSettingsRequest++;
  $('featureSettingsMask').style.display = 'none';
  if (returnToMenu) openMenu();
}

// 続けて切り替えても順番どおりに保存する。
function enqueueSave(save, revert) {
  showStatus('保存中…');
  saveQueue = saveQueue.then(save).then(
    () => showStatus(`保存しました。${AUTO_SAVE_NOTE}`, 'success'),
    async error => {
      revert();
      showStatus('保存できなかったため、元の設定に戻しました。', 'error');
      await showSiteDialog(error?.message || '機能設定の保存に失敗しました。', 'エラー');
    }
  );
}

// 見た目は先に切り替え、そのあとアカウントへ保存する。
function applyDisplaySettings(settings) {
  const columnsChanged = settings.skillTargetColumns !== document.body.classList.contains('skill-target-columns');
  writeLocalDisplaySettings(settings);
  if (!columnsChanged) return;
  if (settings.skillTargetColumns && $('recordTypeFilter')) $('recordTypeFilter').value = '';
  render();
}

function saveDisplaySettings() {
  const settings = readDisplayInputs();
  setPendingLightMode(settings.lightMode);
  applyDisplaySettings(settings);
  enqueueSave(async () => {
    await saveMyDisplaySettingsToSupabase(settings);
    savedSettings = settings;
    clearPendingLightMode();
  }, () => {
    clearPendingLightMode();
    applyDisplaySettings(savedSettings);
    writeDisplayInputs(savedSettings);
  });
}

function savePublicSettings() {
  const settings = {
    registrationPublic: $('settingRecordsPublic').checked,
    xPublic: $('settingXPublic').checked
  };
  enqueueSave(async () => {
    const { error } = await supabase.rpc('set_my_feature_settings', {
      p_registration_public: settings.registrationPublic,
      p_x_public: settings.xPublic
    });
    if (error) throw error;
    savedPublic = settings;
  }, () => setPublicInputs(savedPublic));
}

export function bindFeatureSettingsEvents() {
  $('btnMenuFeatureSettings').addEventListener('click', openFeatureSettings);

  $('btnCloseFeatureSettings').addEventListener('click', () => closeFeatureSettings(true));
  $('featureSettingsMask').addEventListener('click', e => {
    if (e.target === $('featureSettingsMask')) closeFeatureSettings();
  });
  for (const id of ['settingLightMode', 'settingSkillTargetColumns', 'settingGfDefaultOption']) {
    $(id).addEventListener('change', saveDisplaySettings);
  }
  for (const id of ['settingRecordsPublic', 'settingXPublic']) {
    $(id).addEventListener('change', savePublicSettings);
  }
}
