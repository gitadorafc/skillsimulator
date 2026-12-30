// 管理画面のGITADORAバージョン管理。
import { $ } from '../../utils/dom.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { appState } from '../../core/state.js';
import { renderAdminVersionList } from '../../admin-renderer.js';
import { deleteGameVersion, reorderGameVersions } from '../../admin.js';
import { getGameVersions } from '../../versions.js';
import { loadAdminBody } from './admin-body.js';

export async function loadAdminVersionManager({ quiet = false } = {}) {
  const shown = await loadAdminBody(async () => {
    appState.gameVersions = await getGameVersions();
    return renderAdminVersionList(appState.gameVersions);
  }, { quiet });
  if (!shown) return;

  const versions = appState.gameVersions;
  $('adminBody').querySelectorAll('.admin-version-row').forEach((row, index) => {
    const onClick = (selector, handler) => row.querySelector(selector).addEventListener('click', handler);
    onClick('.btn-version-up', () => moveAdminVersion(versions, index, index - 1));
    onClick('.btn-version-down', () => moveAdminVersion(versions, index, index + 1));
    onClick('.btn-version-delete', () => removeAdminVersion(versions, row.dataset.versionId));
  });
}

async function moveAdminVersion(versions, fromIndex, toIndex) {
  if (toIndex < 0 || toIndex >= versions.length) return;
  const reordered = versions.slice();
  const [moved] = reordered.splice(fromIndex, 1);
  reordered.splice(toIndex, 0, moved);

  try {
    await reorderGameVersions(reordered.map(v => v.id));
    await loadAdminVersionManager({ quiet: true });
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
    await loadAdminVersionManager({ quiet: true });
  } catch (e) {
    await showSiteDialog('削除に失敗しました: ' + e.message, 'エラー');
  }
}
