// 設定画面。
import { $ } from '../../utils/dom.js';
import { showSiteDialog } from '../../core/dialogs.js';
import { closeMenu, openMenu, showMenuSaveStatus } from '../../core/menu.js';
import { getMyFeatureSettings } from '../../core/profile.js';
import { render } from '../../core/tabs.js';
import { supabase } from '../../supabase.js';
import {
  DISPLAY_CUSTOMIZATION_KEYS, applyLightMode, clearPendingLightMode, getGfDefaultOption,
  saveMyDisplaySettingsToSupabase, setPendingLightMode, writeLocalDisplaySettings
} from './display-settings.js';

let adminFeatureSettingsRequest = 0;

async function openFeatureSettings() {
  const request = ++adminFeatureSettingsRequest;
  closeMenu();
  $('featureSettingsMask').style.display = 'flex';
  $('featureSettingsStatus').textContent = '';
  delete $('featureSettingsStatus').dataset.state;

  const lightInput = $('settingLightMode');
  lightInput.disabled = false;
  lightInput.checked = applyLightMode();

  const lightNote = $('settingLightModeNote');
  if (lightNote) {
    lightNote.textContent = '画面をライトテーマに切り替えます。';
  }

  const columnsInput = $('settingSkillTargetColumns');
  if (columnsInput) {
    columnsInput.disabled = false;
    columnsInput.checked =
      localStorage.getItem(DISPLAY_CUSTOMIZATION_KEYS.skillTargetColumns) === '1';
  }

  const gfDefaultOptionInput = $('settingGfDefaultOption');
  if (gfDefaultOptionInput) {
    gfDefaultOptionInput.value = getGfDefaultOption();
  }

  try {
    const settings = await getMyFeatureSettings();
    $('settingRecordsPublic').checked = Boolean(settings.registration_public);
    if (request !== adminFeatureSettingsRequest) return;
    $('settingXPublic').checked = Boolean(settings.x_public);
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

async function saveFeatureSettings() {
  const button = $('btnSaveFeatureSettings');
  const original = button.textContent;
  try {
    button.disabled = true;
    button.textContent = '保存中';
    $('featureSettingsStatus').textContent = '';
    delete $('featureSettingsStatus').dataset.state;

    const light = $('settingLightMode').checked;
    const skillTargetColumns = Boolean($('settingSkillTargetColumns')?.checked);
    const displaySettings = writeLocalDisplaySettings({
      lightMode: light,
      skillTargetColumns,
      gfDefaultOption: $('settingGfDefaultOption')?.value || 'NORMAL'
    });
    await saveMyDisplaySettingsToSupabase(displaySettings);
    clearPendingLightMode();
    if (skillTargetColumns && $('recordTypeFilter')) $('recordTypeFilter').value = '';
    render();

    const { error } = await supabase.rpc('set_my_feature_settings', {
      p_registration_public: $('settingRecordsPublic').checked,
      p_x_public: $('settingXPublic').checked
    });
    if (error) throw error;

    showMenuSaveStatus('featureSettingsStatus', '機能設定を保存しました。');
  } catch (e) {
    $('featureSettingsStatus').textContent = '保存に失敗しました。';
    delete $('featureSettingsStatus').dataset.state;
    await showSiteDialog(e?.message || '機能設定の保存に失敗しました。', 'エラー');
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

export function bindFeatureSettingsEvents() {
  $('btnMenuFeatureSettings').addEventListener('click', openFeatureSettings);

  $('btnCloseFeatureSettings').addEventListener('click', () => closeFeatureSettings(true));
  $('featureSettingsMask').addEventListener('click', e => {
    if (e.target === $('featureSettingsMask')) closeFeatureSettings();
  });
  $('btnSaveFeatureSettings').addEventListener('click', saveFeatureSettings);
  $('settingLightMode').addEventListener('change', e => {
    // 画面への即時反映と端末内の設定値を同期する。
    // サーバー上の他の表示設定は「保存する」でまとめて確定する。
    const enabled = e.target.checked;
    localStorage.setItem('gitadora_light_mode', enabled ? '1' : '0');
    setPendingLightMode(enabled);
    applyLightMode(enabled);
  });
}
