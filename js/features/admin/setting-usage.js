// 管理画面の設定利用状況。
import { renderAdminSettingUsage } from '../../admin-renderer.js';
import { getAdminFeatureSettingUsage } from '../../admin.js';
import { loadAdminBody } from './admin-body.js';

// 設定画面にある項目だけを表示する。集計には廃止した設定も含まれる。
const DISPLAY_SETTING_KEYS = ['LIGHT_MODE', 'SKILL_TARGET_COLUMNS'];

export async function loadAdminSettingUsage() {
  await loadAdminBody(async () => {
    const rows = await getAdminFeatureSettingUsage();
    const first = rows[0] || {};
    return renderAdminSettingUsage({
      trackedCount: Number(first.tracked_count) || 0,
      totalUsers: Number(first.total_users) || 0,
      booleanRows: rows.filter(row => DISPLAY_SETTING_KEYS.includes(row.setting_key)),
      optionRows: rows.filter(row => row.setting_key === 'GF_DEFAULT_OPTION')
    });
  });
}
