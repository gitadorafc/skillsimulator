// 管理者用のスコア一括削除。
import { $ } from '../../utils/dom.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { appState } from '../../core/state.js';
import { activeInstrument, activeVersion, activeVersionId } from '../../core/version-and-instrument.js';
import { supabase } from '../../supabase.js';
import { primaryAdminEnabled } from './admin-access.js';
import { loadScores } from '../records/record-list.js';

async function adminBulkDeleteCurrentScores() {
  if (!appState.adminEnabled || !primaryAdminEnabled) {
    await showSiteDialog('この機能はadmin専用です。', '権限エラー');
    return;
  }

  const instrumentLabel = activeInstrument === 'DM' ? 'DM' : 'GF';
  const versionLabel = activeVersion?.name || activeVersion?.code || '現在のVERSION';

  const ok = await showSiteConfirm(
    `${versionLabel} の ${instrumentLabel} 登録曲をすべて削除しますか？\nこの操作は元に戻せません。`,
    '登録曲の一括削除',
    '一括削除する'
  );
  if (!ok) return;

  const button = $('btnAdminBulkDeleteScores');
  const original = button?.textContent || '登録曲を一括削除';

  try {
    if (button) {
      button.disabled = true;
      button.textContent = '削除中...';
    }

    const { data, error } = await supabase.rpc('admin_bulk_delete_my_scores', {
      p_version_id: activeVersionId,
      p_instrument: activeInstrument
    });
    if (error) throw error;

    await loadScores();

    const deleted = Number(data) || 0;
    await showSiteDialog(
      `${instrumentLabel} の登録曲を ${deleted}件削除しました。`,
      '一括削除完了'
    );
  } catch (e) {
    await showSiteDialog(
      '一括削除に失敗しました: ' + (e?.message || e),
      'エラー'
    );
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = original;
    }
  }
}

export function bindAdminBulkDeleteEvents() {
  $('btnAdminBulkDeleteScores')?.addEventListener('click', adminBulkDeleteCurrentScores);
}
