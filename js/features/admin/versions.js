// 管理画面のGITADORAバージョン管理。
import { $, escapeHtml } from '../../utils/dom.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { appState } from '../../core/state.js';
import {
  renderAdminVersionList as renderAdminVersionListMarkup, renderAdminVersionManagerLoading
} from '../../admin-renderer.js';
import { deleteGameVersion, reorderGameVersions } from '../../admin.js';
import { getGameVersions } from '../../versions.js';

export async function loadAdminVersionManager() {
  $('adminBody').classList.remove('admin-body-table');
  $('adminBody').innerHTML = renderAdminVersionManagerLoading();

  $('btnRefreshAdminVersions')?.addEventListener('click', loadAdminVersionManager);

  try {
    appState.gameVersions = await getGameVersions();
    renderAdminVersionList(appState.gameVersions);
  } catch (e) {
    const container = $('adminVersionManager');
    if (container) container.innerHTML = `<div class="empty-state">取得失敗: ${escapeHtml(e.message)}</div>`;
  }
}

function renderAdminVersionList(versions) {
  const container = $('adminVersionManager');
  if (!container) return;

  container.innerHTML = renderAdminVersionListMarkup(versions);

  $('btnRefreshAdminVersions')?.addEventListener('click', loadAdminVersionManager);

  container.querySelectorAll('.admin-version-row').forEach((row, index) => {
    const versionId = row.dataset.versionId;
    row.querySelector('.btn-version-up')
      ?.addEventListener('click', () => moveAdminVersion(versions, index, index - 1));
    row.querySelector('.btn-version-down')
      ?.addEventListener('click', () => moveAdminVersion(versions, index, index + 1));
    row.querySelector('.btn-version-delete')
      ?.addEventListener('click', () => removeAdminVersion(versions, versionId));
  });
}

async function moveAdminVersion(versions, fromIndex, toIndex) {
  if (toIndex < 0 || toIndex >= versions.length) return;
  const reordered = versions.slice();
  const [moved] = reordered.splice(fromIndex, 1);
  reordered.splice(toIndex, 0, moved);

  try {
    await reorderGameVersions(reordered.map(v => v.id));
    appState.gameVersions = await getGameVersions();
    renderAdminVersionList(appState.gameVersions);
  } catch (e) {
    await showSiteDialog('並び替えに失敗しました: ' + e.message, 'エラー');
  }
}

async function removeAdminVersion(versions, versionId) {
  const target = versions.find(v => v.id === versionId);
  const confirmed = await showSiteConfirm(
    `「${target?.name || ''}」を削除します。この操作は取り消せません。`,
    'バージョン削除',
    '削除する'
  );
  if (!confirmed) return;

  try {
    await deleteGameVersion(versionId);
    appState.gameVersions = await getGameVersions();
    renderAdminVersionList(appState.gameVersions);
  } catch (e) {
    await showSiteDialog('削除に失敗しました: ' + e.message, 'エラー');
  }
}
