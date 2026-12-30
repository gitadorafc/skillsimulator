// スマホ用の曲マスター編集画面。
import { $, escapeHtml } from '../../utils/dom.js';
import { INITIAL_GROUPS, MASTER_PARTS } from '../../utils/song-constants.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { appState } from '../../core/state.js';
import { activeVersionId } from '../../core/version-and-instrument.js';
import { deleteMasterSongTitle } from '../../admin.js';
import { formatLevel } from '../../scores.js';
import { openAdminJacket } from './jackets.js';
import { adminMasterRows, loadAdminSongs, saveMasterSongRow } from './song-master.js';

let adminMasterMobileIndex = null;
let adminMasterMobileIsNew = false;

export function isMobileAdminMaster() {
  return window.matchMedia('(max-width: 768px)').matches;
}

export function closeAdminMasterMobile() {
  const mask = $('adminMasterMobileMask');
  if (mask) mask.style.display = 'none';
  adminMasterMobileIndex = null;
  adminMasterMobileIsNew = false;
}

export function openAdminMasterMobile(row = null, index = null) {
  const mask = $('adminMasterMobileMask');
  if (!mask) return;
  adminMasterMobileIndex = index;
  adminMasterMobileIsNew = !row;
  $('adminMasterMobileHeading').textContent = row ? '曲マスター編集' : '曲マスター追加';
  $('adminMasterMobileTitle').value = row?.title || '';
  $('adminMasterMobileInitial').innerHTML = [
    '<option value="">選択</option>',
    ...INITIAL_GROUPS.map(value => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`)
  ].join('');
  $('adminMasterMobileInitial').value = row?.initial_group || '';
  $('adminMasterMobileOrder').value = row?.official_order == null ? '' : row.official_order;
  $('adminMasterMobileHot').checked = Boolean(row?.is_hot);
  let jacketBtn = $('adminMasterMobileJacketButton');
  if (!jacketBtn) { jacketBtn = document.createElement('button'); jacketBtn.id = 'adminMasterMobileJacketButton'; jacketBtn.type = 'button'; jacketBtn.textContent = 'ジャケット画像を編集'; jacketBtn.addEventListener('click', () => openAdminJacket(adminMasterRows[adminMasterMobileIndex])); $('adminMasterMobileLevels').before(jacketBtn); }
  jacketBtn.style.display = row ? '' : 'none';
  const levelValue = part => row?.levels?.[part] != null ? escapeHtml(formatLevel(row.levels[part])) : '';
  const levelInput = part => `
    <input type="text" inputmode="decimal" autocomplete="off"
      aria-label="${escapeHtml(part)}" data-mobile-master-level="${escapeHtml(part)}"
      value="${levelValue(part)}" placeholder="-">`;
  $('adminMasterMobileLevels').innerHTML = `
    <div class="admin-master-level-corner"></div>
    <div class="admin-master-level-head bsc">BSC</div>
    <div class="admin-master-level-head adv">ADV</div>
    <div class="admin-master-level-head ext">EXT</div>
    <div class="admin-master-level-head mas">MAS</div>

    <div class="admin-master-level-row-label dm">DM</div>
    ${levelInput('BSC-D')}${levelInput('ADV-D')}${levelInput('EXT-D')}${levelInput('MAS-D')}

    <div class="admin-master-level-row-label gf-g">GF Guitar</div>
    ${levelInput('BSC-G')}${levelInput('ADV-G')}${levelInput('EXT-G')}${levelInput('MAS-G')}

    <div class="admin-master-level-row-label gf-b">GF Bass</div>
    ${levelInput('BSC-B')}${levelInput('ADV-B')}${levelInput('EXT-B')}${levelInput('MAS-B')}
  `;
  $('btnAdminMasterMobileDelete').classList.toggle('hidden', !row);
  mask.style.display = 'flex';
  setTimeout(() => $('adminMasterMobileTitle')?.focus(), 0);
}

function collectAdminMasterMobileRow() {
  const levels = {};
  MASTER_PARTS.forEach(part => {
    levels[part] = document.querySelector(`[data-mobile-master-level="${part}"]`)?.value ?? '';
  });
  const initialGroup = $('adminMasterMobileInitial').value || '';
  const orderRaw = $('adminMasterMobileOrder').value ?? '';
  const officialOrder = String(orderRaw).trim() === '' ? null : Number(String(orderRaw).replace(/,/g, ''));
  if (!initialGroup) throw new Error('頭文字を選択してください。');
  if (officialOrder == null || !Number.isFinite(officialOrder) || officialOrder < 0) {
    throw new Error('並び順は0以上の数値で入力してください。');
  }
  return {
    originalTitle: adminMasterMobileIsNew ? '' : (adminMasterRows[adminMasterMobileIndex]?.title || ''),
    title: $('adminMasterMobileTitle').value || '',
    initialGroup,
    officialOrder,
    isHot: Boolean($('adminMasterMobileHot').checked),
    levels
  };
}

async function saveAdminMasterMobile() {
  const button = $('btnAdminMasterMobileSave');
  const original = button.textContent;
  const wasNew = adminMasterMobileIsNew;
  try {
    button.disabled = true;
    button.textContent = '保存中...';
    await saveMasterSongRow(collectAdminMasterMobileRow());
    appState.adminSongPickerKey = '';
    appState.adminSongPickerChoices = [];
    closeAdminMasterMobile();
    await loadAdminSongs();
    await showSiteDialog(wasNew ? '新規曲を登録しました。' : '曲マスターを保存しました。', '保存完了');
  } catch (e) {
    await showSiteDialog('曲マスター保存に失敗しました: ' + e.message, 'エラー');
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

async function deleteAdminMasterMobile() {
  const row = adminMasterRows[adminMasterMobileIndex];
  if (!row) return;
  if (!await showSiteConfirm(
    `「${row.title}」の全パートを曲マスターから削除しますか？\n登録済みユーザー記録も影響を受けるため注意してください。`,
    '曲マスター削除',
    '削除する'
  )) return;
  const button = $('btnAdminMasterMobileDelete');
  try {
    button.disabled = true;
    await deleteMasterSongTitle(row.title, activeVersionId);
    closeAdminMasterMobile();
    await loadAdminSongs();
  } catch (e) {
    await showSiteDialog('曲マスター削除に失敗しました: ' + e.message, 'エラー');
  } finally {
    button.disabled = false;
  }
}

export function bindAdminSongMasterMobileEvents() {
  $('btnAdminMasterMobileClose')?.addEventListener('click', closeAdminMasterMobile);
  $('btnAdminMasterMobileSave')?.addEventListener('click', saveAdminMasterMobile);
  $('btnAdminMasterMobileDelete')?.addEventListener('click', deleteAdminMasterMobile);
  $('adminMasterMobileMask')?.addEventListener('click', event => {
    if (event.target === $('adminMasterMobileMask')) closeAdminMasterMobile();
  });
}
