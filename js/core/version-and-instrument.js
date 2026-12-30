// GITADORAバージョンと GF / DM の切り替え。
import { $, escapeHtml } from '../utils/dom.js';
import { partsForInstrument } from '../utils/song-constants.js';
import { appState } from './state.js';
import { activeTabName, render } from './tabs.js';
import { renderPartOptions } from '../score-form-renderer.js';
import { getGameVersions } from '../versions.js';
import { adminTab } from '../features/admin/admin-screen.js';
import { syncAdminDesktopVersion } from '../features/admin/desktop-workspace.js';
import { loadAdminSongs } from '../features/admin/song-master.js';
import { loadScores } from '../features/records/record-list.js';
import { closeModal } from '../features/records/score-form.js';
import { closeRateComparison } from '../features/users/rate-comparison.js';
import {
  closeUserDetail, openUserDetail, userDetailReturnTarget, viewedUserId, viewedUserName
} from '../features/users/user-detail.js';
import { loadUsers, syncUserListSortControls } from '../features/users/user-list.js';

export let activeInstrument = localStorage.getItem('gitadora_instrument') === 'DM' ? 'DM' : 'GF';
export let activeVersionId = localStorage.getItem('gitadora_version_id') || null;
export let activeVersion = null;

export async function loadGameVersionOptions() {
  appState.gameVersions = await getGameVersions();

  if (!appState.gameVersions.length) {
    throw new Error('GITADORAバージョン情報がありません。');
  }

  const stored = appState.gameVersions.find(v => v.id === activeVersionId);
  activeVersion = stored || appState.gameVersions.find(v => v.is_current) || appState.gameVersions[0];
  activeVersionId = activeVersion.id;
  localStorage.setItem('gitadora_version_id', activeVersionId);

  $('versionSelect').innerHTML = appState.gameVersions
    .map(v => `<option value="${v.id}">${escapeHtml(v.name)}</option>`)
    .join('');
  $('versionSelect').value = activeVersionId;
  updateActiveVersionLabel();
  syncAdminDesktopVersion();
}

function updateActiveVersionLabel() {
  const label = $('headerActiveVersion');
  if (!label) return;
  const name = activeVersion?.name || activeVersion?.code || '';
  label.textContent = name ? `Ver. ${name}` : '';
  label.title = name;
}

export async function switchGameVersion(versionId) {
  const next = appState.gameVersions.find(v => v.id === versionId);
  if (!next || next.id === activeVersionId) return;

  activeVersion = next;
  activeVersionId = next.id;
  localStorage.setItem('gitadora_version_id', activeVersionId);
  updateActiveVersionLabel();
  syncAdminDesktopVersion();

  appState.selectedSong = null;
  appState.editingScoreId = null;
  appState.viewedUserScores = [];
  appState.publicUsers = [];
  appState.userListPage = 0;

  closeModal();
  closeRateComparison();
  closeUserDetail();

  await loadScores();
  if (activeTabName === 'USERS') await loadUsers({ resetPage: true });
  if (appState.adminEnabled && adminTab === 'songs' && $('adminModal').style.display !== 'none') {
    appState.adminSongPage = 0;
    await loadAdminSongs();
  }
}

export function instrumentParts() { return partsForInstrument(activeInstrument); }

export function instrumentPartOptionsHtml() {
  return renderPartOptions(instrumentParts(), activeInstrument);
}

export function isCurrentInstrumentPart(part) { return instrumentParts().includes(String(part || '')); }

export function updateDmBassMirrorFieldVisibility() {
  const enabled = activeInstrument === 'DM';
  $('dmOptionFieldGroup')?.classList.toggle('hidden', !enabled);
  document.body.classList.toggle('dm-bass-mirror-enabled', enabled);
  if (!enabled && $('formDmOption')) $('formDmOption').value = 'NORMAL';
}

export function applyInstrumentUI() {
  document.querySelectorAll('[data-instrument]').forEach(b => b.classList.toggle('active', b.dataset.instrument === activeInstrument));
  $('partSelect').innerHTML = instrumentPartOptionsHtml();
  syncUserListSortControls();

  document.body.classList.toggle('dm-mode', activeInstrument === 'DM');
  if (activeInstrument === 'DM' && $('formOption')) {
    $('formOption').value = 'NORMAL';
  }
  updateDmBassMirrorFieldVisibility();
}

export async function switchInstrument(instrument) {
  if (!['GF','DM'].includes(instrument) || instrument === activeInstrument) return;
  activeInstrument = instrument;
  localStorage.setItem('gitadora_instrument', instrument);
  appState.userListSort = { key: instrument === 'DM' ? 'dm' : 'gf', dir: 'desc' };
  appState.userListPage = 0;
  appState.selectedSong = null; appState.editingScoreId = null; appState.viewedUserScores = []; appState.publicUsers = [];
  applyInstrumentUI();
  closeModal();
  render();
  if (activeTabName === 'USERS') await loadUsers({ resetPage: true });

  if (viewedUserId && $('userDetailPage').style.display !== 'none') {
    await openUserDetail(viewedUserId, viewedUserName, userDetailReturnTarget);
  }
}

// GF / DM の切替ボタン（メイン画面とユーザー詳細の両方にある）。
async function handleInstrumentClick(e) {
  const instrumentButton = e.target.closest('[data-instrument]');

  if (instrumentButton) { await switchInstrument(instrumentButton.dataset.instrument); }
}

export function bindVersionAndInstrumentEvents() {
  $('versionSelect').addEventListener('change', async e => { await switchGameVersion(e.target.value); });

  document.addEventListener('click', handleInstrumentClick);
}
