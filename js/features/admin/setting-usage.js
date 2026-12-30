// 管理画面の設定利用状況。
import { $, escapeHtml } from '../../utils/dom.js';
import { renderAdminSettingUsage } from '../../admin-renderer.js';
import { getAdminFeatureSettingUsage } from '../../admin.js';

export async function loadAdminSettingUsage() {
  $('adminBody').classList.remove('admin-body-table');
  $('adminBody').innerHTML = '<div class="empty-state">読み込み中...</div>';

  try {
    const rows = await getAdminFeatureSettingUsage();
    const first = rows[0] || {};
    const trackedCount = Number(first.tracked_count) || 0;
    const totalUsers = Number(first.total_users) || 0;
    const booleanRows = rows.filter(row => row.setting_key !== 'GF_DEFAULT_OPTION');
    const optionRows = rows.filter(row => row.setting_key === 'GF_DEFAULT_OPTION');
    $('adminBody').innerHTML = renderAdminSettingUsage({
      trackedCount,
      totalUsers,
      booleanRows,
      optionRows
    });

    $('btnRefreshAdminSettingUsage')?.addEventListener('click', loadAdminSettingUsage);
  } catch (e) {
    $('adminBody').innerHTML = `<div class="empty-state">取得失敗: ${escapeHtml(e.message)}</div>`;
  }
}
