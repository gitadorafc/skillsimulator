// 管理者かどうかの確認と、管理者向け表示の準備。
import { $ } from '../../utils/dom.js';
import { initAdminUnifiedMenuScreens } from '../../core/menu-screens.js';
import { appState } from '../../core/state.js';
import { activeTabName } from '../../core/tabs.js';
import {
  activeInstrument, activeVersionId, updateDmBassMirrorFieldVisibility
} from '../../core/version-and-instrument.js';
import { loadAdminRegisteredJackets } from '../../admin-register-ui.js';
import { isAdmin } from '../../admin.js';
import { supabase } from '../../supabase.js';
import { rememberAdminAccountSession } from '../account/account-switch.js';
import { ensureDesktopMenuTree } from './desktop-workspace.js';
import { fetchAdminUserListCached } from './users.js';
import { renderManage } from '../records/record-list.js';
import { loadTagData } from '../records/tags.js';
import { applyDisplayCustomization, applyLightMode } from '../settings/display-settings.js';
import { renderSkill } from '../skill/skill-view.js';
import { renderViewedUserSkill, viewedUserId } from '../users/user-detail.js';

export let primaryAdminEnabled = false;

/* All accounts now use one visual UI version. Authorization remains separate. */
export function updateAdminUiVersion() {
  const version = document.querySelector('meta[name="app-version"]')?.content || '4.37.15';
  const value = `APP VERSION ${version}`;
  const label = document.querySelector('.app-code-version');
  if (label) label.textContent = value;
  const desktopLabel = $('adminDesktopAppVersion');
  if (desktopLabel) desktopLabel.textContent = value;
}

export async function checkAdminAccess({ adminCheck = isAdmin(), tagData } = {}) {
  try {
    appState.adminEnabled = await adminCheck;
  } catch (e) {
    console.error('管理者判定エラー:', e);
    appState.adminEnabled = false;
  }

  // Display is shared for every authenticated user. Permission is adminEnabled,
  // which controls admin tools independently from the visual class.
  document.body.classList.add('admin-new-ui');
  const { installAdminColorTheme } = await import('../../admin-color-theme.js');
  installAdminColorTheme();
  updateAdminUiVersion();
  initAdminUnifiedMenuScreens();
  // The caching and jacket catalog use public read APIs, not administrator rights.
  void fetchAdminUserListCached('', activeInstrument, activeVersionId)
    .catch(error => console.warn('[users] prefetch:', error));
  const renderJackets = () => {
    if (activeTabName === 'RECORDS') renderManage();
    else if (activeTabName === 'SKILL') renderSkill();
    if (viewedUserId && !$('userDetailSkill')?.classList.contains('hidden')) renderViewedUserSkill();
  };
  // 大半の画像はサイト内の一覧表だけで表示できるので、DBの追加分を待たずに一度描画する。
  void loadAdminRegisteredJackets(supabase, { onManifestReady: renderJackets }).then(renderJackets).catch(error => console.warn('[cards] jacket loading failed:', error));
  $('btnAdmin').classList.toggle('hidden', !appState.adminEnabled);
  const skillSyncButton = $('btnMenuSkillSync');
  if (skillSyncButton) {
    skillSyncButton.innerHTML = '公式サイト同期 <span>›</span>';
  }
  $('tabBoard')?.classList.remove('hidden');
  $('songCatalogMenuGroup').classList.remove('hidden');
  $('btnMenuTags')?.classList.remove('hidden');
  $('recordTagFilterField')?.classList.remove('hidden');
  $('scoreTagGroup')?.classList.remove('hidden');
  $('mypageUserSwitchBlock')?.classList.remove('hidden');
  $('btnMenuSkillRanking')?.classList.remove('hidden');
  $('btnMenuSkillShareHistory')?.classList.remove('hidden');
  $('menuOfuseSupport')?.classList.remove('hidden');
  $('scorePrivateCommentGroup')?.classList.remove('hidden');
  $('adminSongPicker')?.classList.remove('hidden');
  updateDmBassMirrorFieldVisibility();

  primaryAdminEnabled = false;
  if (appState.adminEnabled) {
    try {
      const { data, error } = await supabase.rpc('is_primary_admin');
      if (error) throw error;
      primaryAdminEnabled = data === true;
    } catch (e) {
      console.error('primary admin check failed:', e);
    }

  }
  try {
    const { data } = await supabase.auth.getSession();
    if (data?.session) {
      rememberAdminAccountSession(
        data.session,
        $('headerUsername')?.textContent || ''
      );
    }
  } catch (e) {
    console.error('user switch session save failed:', e);
  }
  $('adminBulkDeleteArea')?.classList.toggle('hidden', !primaryAdminEnabled);
  $('btnMenuOfficialSkillRanking')?.classList.remove('hidden');
  $('officialRankingAdminControls')?.classList.toggle('hidden', !appState.adminEnabled);
  // Build the PC menu only after all source entries have their final visibility.
  // Otherwise the initially-hidden official ranking entry is omitted from the cloned tree.
  requestAnimationFrame(ensureDesktopMenuTree);

  try {
    await loadTagData(tagData);
  } catch (e) {
    console.error('タグ取得エラー:', e);
  }

  // 保存済みの表示カスタマイズを全ユーザーに反映。
  applyDisplayCustomization();

  // 保存済みライトモード設定を全ユーザーに反映。
  applyLightMode();

}
