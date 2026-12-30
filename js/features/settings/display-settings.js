// 明るさ・並び方などの表示設定の保存と反映。
import { GF_OPTIONS } from '../../utils/song-constants.js';
import { currentUserId } from '../../core/session.js';
import { supabase } from '../../supabase.js';

export const DISPLAY_CUSTOMIZATION_KEYS = Object.freeze({
  skillTargetColumns: 'gitadora_skill_target_columns'
});

// 未保存のテーマ変更はログイン時のDB同期で上書きしない。ユーザー別に保持し、
// アカウントへの保存が成功した時点でのみ未保存フラグを消す。
const LIGHT_MODE_PENDING_PREFIX = 'gitadora_light_mode_pending:';
const GF_DEFAULT_OPTION_STORAGE_PREFIX = 'gitadora_gf_default_option:';

export function applyLightMode(enabled = null) {
  const isLight = enabled == null
    ? localStorage.getItem('gitadora_light_mode') === '1'
    : Boolean(enabled);

  document.documentElement.classList.toggle('light-mode', isLight);
  document.body.classList.toggle('light-mode', isLight);
  document.querySelector('meta[name="theme-color"]')?.setAttribute(
    'content',
    isLight ? '#f8fafc' : '#111827'
  );
  return isLight;
}

function pendingLightModeKey() {
  return currentUserId ? `${LIGHT_MODE_PENDING_PREFIX}${currentUserId}` : null;
}

function getPendingLightMode() {
  const key = pendingLightModeKey();
  if (!key) return null;
  const value = localStorage.getItem(key);
  return value === '1' ? true : value === '0' ? false : null;
}

export function setPendingLightMode(enabled) {
  const key = pendingLightModeKey();
  if (key) localStorage.setItem(key, enabled ? '1' : '0');
}

export function clearPendingLightMode() {
  const key = pendingLightModeKey();
  if (key) localStorage.removeItem(key);
}

function getGfDefaultOptionStorageKey() {
  return `${GF_DEFAULT_OPTION_STORAGE_PREFIX}${currentUserId || 'anonymous'}`;
}

export function getGfDefaultOption() {
  const value = localStorage.getItem(getGfDefaultOptionStorageKey()) || 'NORMAL';
  return GF_OPTIONS.includes(value) ? value : 'NORMAL';
}

function setGfDefaultOption(value) {
  const normalized = GF_OPTIONS.includes(value) ? value : 'NORMAL';
  localStorage.setItem(getGfDefaultOptionStorageKey(), normalized);
  return normalized;
}

function readLocalDisplaySettings() {
  return {
    lightMode: localStorage.getItem('gitadora_light_mode') === '1',
    skillTargetColumns:
      localStorage.getItem(DISPLAY_CUSTOMIZATION_KEYS.skillTargetColumns) === '1',
    gfDefaultOption: getGfDefaultOption()
  };
}

export function writeLocalDisplaySettings(settings) {
  const lightMode = Boolean(settings?.lightMode);
  const skillTargetColumns = Boolean(settings?.skillTargetColumns);
  const gfDefaultOption = setGfDefaultOption(
    settings?.gfDefaultOption || 'NORMAL'
  );

  localStorage.setItem('gitadora_light_mode', lightMode ? '1' : '0');
  localStorage.setItem(
    DISPLAY_CUSTOMIZATION_KEYS.skillTargetColumns,
    skillTargetColumns ? '1' : '0'
  );

  applyLightMode(lightMode);
  applyDisplayCustomization(skillTargetColumns);

  return {
    lightMode,
    skillTargetColumns,
    gfDefaultOption
  };
}

export async function saveMyDisplaySettingsToSupabase(settings) {
  const normalized = {
    lightMode: Boolean(settings?.lightMode),
    skillTargetColumns: Boolean(settings?.skillTargetColumns),
    gfDefaultOption: GF_OPTIONS.includes(settings?.gfDefaultOption)
      ? settings.gfDefaultOption
      : 'NORMAL'
  };

  const { error } = await supabase.rpc('set_my_display_settings', {
    p_light_mode: normalized.lightMode,
    p_skill_target_columns: normalized.skillTargetColumns,
    p_text_size_up: false, // 廃止済み設定。既存のSupabase RPC引数は互換性のため維持
    p_gf_default_option: normalized.gfDefaultOption
  });
  if (error) throw error;
  return normalized;
}

export async function syncMyDisplaySettings() {
  if (!currentUserId) return readLocalDisplaySettings();

  const localSettings = readLocalDisplaySettings();
  const pendingLightMode = getPendingLightMode();
  if (pendingLightMode !== null) localSettings.lightMode = pendingLightMode;

  try {
    const { data, error } = await supabase.rpc('get_my_display_settings');
    if (error) throw error;

    const row = Array.isArray(data) ? data[0] : data;

    // 初回だけ現在の端末設定をSupabaseへ移行する。
    // DBの初期値で既存設定を上書きしない。
    if (!row?.has_settings) {
      await saveMyDisplaySettingsToSupabase(localSettings);
      clearPendingLightMode();
      return writeLocalDisplaySettings(localSettings);
    }

    // 保存済み設定はDBを正とする。ただし端末で切り替えた未保存のテーマは
    // 再読み込み後も優先し、次に設定を変えて保存できた時点でDBへ確定する。
    return writeLocalDisplaySettings({
      lightMode: pendingLightMode ?? Boolean(row.light_mode),
      skillTargetColumns: Boolean(row.skill_target_columns),
      gfDefaultOption: row.gf_default_option || 'NORMAL'
    });
  } catch (error) {
    // SQL未適用時や一時的な通信障害でも従来の端末設定で利用を継続する。
    console.warn('表示設定のSupabase同期に失敗しました:', error);
    return writeLocalDisplaySettings(localSettings);
  }
}

export function applyDisplayCustomization(skillTargetColumns = null) {
  const columnsEnabled = (
    skillTargetColumns == null
      ? localStorage.getItem(DISPLAY_CUSTOMIZATION_KEYS.skillTargetColumns) === '1'
      : Boolean(skillTargetColumns)
  );
  // 対象コンテナ側で表示中かを判定するため、設定値は他ユーザー画面でも維持する。
  document.body.classList.toggle('skill-target-columns', columnsEnabled);

  return { skillTargetColumns: columnsEnabled };
}
