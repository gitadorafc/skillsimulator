// スキル画像の作成と共有。
import { $ } from '../../utils/dom.js';
import { showSiteDialog } from '../../core/dialogs.js';
import { activeInstrument, activeVersion } from '../../core/version-and-instrument.js';
import { bearMedal, getAdminJacketUrls, loadAdminRegisteredJackets } from '../../admin-register-ui.js';
import { shareGeneratedSkillFiles } from '../../skill-share.js';
import { supabase } from '../../supabase.js';
import { totals } from './skill-view.js';

export async function createSkillShareFile(instrument, snapshot = null, comparisonBaseline = null) {
  const data = {
    instrument,
    snapshot,
    comparisonBaseline,
    currentTotals: totals(instrument),
    currentVersionName: activeVersion?.name || '',
    username: $('headerUsername')?.textContent || ''
  };
  // 管理者・一般ユーザー共通の画像エンジン。比較元は本人の保存履歴RPCから取得する。
  const { renderAdminJacketSkillShareFile } = await import('../../admin-skill-share-renderer.js');
  await loadAdminRegisteredJackets(supabase);
  return renderAdminJacketSkillShareFile({
    ...data,
    getJacketUrls: getAdminJacketUrls,
    getMedalSvg: bearMedal
  });
}

export async function shareSkillImage(selection = activeInstrument) {
  const instruments = selection === 'BOTH' ? ['GF', 'DM'] : [selection];
  // mapが渡す(index, array)をsnapshot引数へ混入させない。
  const files = await Promise.all(
    instruments.map(instrument => createSkillShareFile(instrument))
  );
  const skillLines = instruments
    .map(instrument => `GITADORA ${instrument} SKILL ${Number(totals(instrument).total).toFixed(2)}`);
  await shareGeneratedSkillFiles(files, skillLines, showSiteDialog);
}
