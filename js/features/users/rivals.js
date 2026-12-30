// ライバル（お気に入りユーザー）の登録と一覧。
import { $ } from '../../utils/dom.js';
import { showSiteConfirm, showSiteDialog } from '../../core/dialogs.js';
import { closeMenu, openMenu } from '../../core/menu.js';
import { currentUserId } from '../../core/session.js';
import { appState } from '../../core/state.js';
import { activeInstrument, activeVersionId, switchInstrument } from '../../core/version-and-instrument.js';
import { formatSkill } from '../../scores.js';
import { supabase } from '../../supabase.js';
import { renderFavoriteRows } from '../../user-renderer.js';
import { getMyRivals, removeFavorite } from '../../users.js';
import { clearAdminUserListCache } from '../admin/users.js';
import { getTotalSkillRank } from '../skill/skill-view.js';
import { openUserDetail, renderUserDetailRival } from './user-detail.js';
import { loadUsers, renderUsers } from './user-list.js';

let favoriteUsers = { GF: [], DM: [] };
// favoriteUsers を取得したユーザー。未取得のときや、アカウントを切り替えた直後は currentUserId と一致しない。
let favoritesOwnerId = null;
const pendingFavoriteMutations = new Set();
let favoriteListLoadSeq = 0;

export function openRivalManage() {
  closeMenu();
  $('rivalManageMask').style.display = 'flex';
  loadFavorites();
}

function closeRivalManage(returnToMenu = false) {
  $('rivalManageMask').style.display = 'none';
  if (returnToMenu) openMenu();
}

async function openFavoriteUserDetail(userId, username, instrument) {
  closeRivalManage();

  if (instrument !== activeInstrument) {
    await switchInstrument(instrument);
  }

  await openUserDetail(userId, username, 'rivals');
}

const favoritesLoaded = () => Boolean(currentUserId) && favoritesOwnerId === currentUserId;

// 登録しているライバルの人数。未取得のときは null。
export const getRivalCount = instrument => favoritesLoaded() ? favoriteUsers[instrument].length : null;

// 一覧の行は、表示中の楽器についての登録状態だけを持つ。
const findPublicUser = (userId, instrument) => instrument === activeInstrument
  ? appState.publicUsers.find(user => String(user.user_id) === String(userId))
  : undefined;

// registered は、まだ取得できていないとき null。
export function getRivalState(userId, instrument) {
  const registered = favoritesLoaded()
    ? favoriteUsers[instrument].some(row => String(row.favorite_user_id) === String(userId))
    : findPublicUser(userId, instrument)?.is_favorite ?? null;
  return { registered, pending: pendingFavoriteMutations.has(`${instrument}:${userId}`) };
}

// ライバルの登録・解除。ユーザー一覧、ユーザー詳細、ライバル管理の表示を先に変え、失敗したら元に戻す。
async function setRival({ userId, username, instrument, register }) {
  const mutationKey = `${instrument}:${userId}`;
  if (pendingFavoriteMutations.has(mutationKey)) return;

  const isTarget = row => String(row.favorite_user_id) === String(userId);
  const originalRow = favoriteUsers[instrument].find(isTarget);

  if (register && favoritesLoaded() && !originalRow && favoriteUsers[instrument].length >= 10) {
    await showSiteDialog('登録人数上限です。', 'ライバル登録');
    return;
  }

  const showRegistered = (registered, pending) => {
    const user = findPublicUser(userId, instrument);
    const skill = instrument === 'DM' ? user?.dm_skill : user?.gf_skill;
    const rows = favoriteUsers[instrument].filter(row => !isTarget(row));
    if (registered) rows.push(originalRow || { favorite_user_id: userId, username, total_skill: skill });
    favoriteUsers[instrument] = rows;
    if (user) {
      user.is_favorite = registered;
      user.favorite_pending = pending;
      renderUsers();
    }
    renderFavorites();
  };

  // 操作前に始めた取得の結果で、これからの変更を巻き戻さない。
  favoriteListLoadSeq++;
  pendingFavoriteMutations.add(mutationKey);
  showRegistered(register, true);

  let failure = null;
  try {
    if (register) {
      const { error } = await supabase.rpc('add_favorite_v2', {
        p_favorite_user_id: userId,
        p_instrument: instrument
      });
      if (error) throw error;
    } else {
      await removeFavorite(userId, instrument);
    }
  } catch (error) {
    failure = error;
  }

  pendingFavoriteMutations.delete(mutationKey);
  showRegistered(failure ? !register : register, false);

  // 星の表示を先に確定し、重い再集計は操作がすべて終わってから行う。
  if (!pendingFavoriteMutations.size) {
    clearAdminUserListCache();
    loadUsers({ forceRefresh: true }).catch(error => console.error('ユーザー一覧再取得失敗:', error));
    loadFavorites();
  }

  if (!failure) return;
  const message = String(failure?.message || failure);
  // 事前の人数確認をすり抜けてDB側の10人制限に達した場合も、同じ上限メッセージに統一する。
  if (register && /5件|5人|10件|10人|上限|limit|maximum|max favorites|too many|RIVAL_LIMIT_REACHED/i.test(message)) {
    await showSiteDialog('登録人数上限です。', 'ライバル登録');
    return;
  }
  console.error('ライバル更新エラー:', failure);
  await showSiteDialog(`ライバルの${register ? '登録' : '削除'}に失敗しました。\n${message}`, 'エラー');
}

const confirmRivalRemoval = username =>
  showSiteConfirm(`「${username}」をライバルから削除しますか？`, 'ライバルの削除', '削除する');

// ユーザー一覧の☆。
export async function toggleFavorite(userId, instrument = activeInstrument) {
  const user = findPublicUser(userId, instrument);
  if (!user) return;
  await setRival({ userId, username: user.username, instrument, register: !user.is_favorite });
}

// ユーザー詳細の☆。
export async function toggleRivalFromDetail(userId, username, instrument) {
  const { registered, pending } = getRivalState(userId, instrument);
  if (registered === null || pending) return;
  if (registered && !await confirmRivalRemoval(username)) return;
  await setRival({ userId, username, instrument, register: !registered });
}

export async function loadFavorites() {
  // 登録・解除の途中では取得しない。終わったときに setRival が取り直す。
  if (pendingFavoriteMutations.size) return;
  const requestSeq = ++favoriteListLoadSeq;
  const ownerId = currentUserId;
  try {
    const rivals = await getMyRivals(activeVersionId);

    // 連続操作中に古い取得結果が返っても、現在の一覧を巻き戻さない。
    if (requestSeq !== favoriteListLoadSeq || ownerId !== currentUserId) return;

    const rowsFor = instrument => rivals.filter(favorite => favorite.instrument === instrument);
    favoriteUsers = { GF: rowsFor('GF'), DM: rowsFor('DM') };
    favoritesOwnerId = ownerId;
    renderFavorites();
  } catch (e) {
    if (requestSeq !== favoriteListLoadSeq) return;
    $('favoriteUserListGF').innerHTML = `<div class="empty-state">GFライバルの取得に失敗しました</div>`;
    $('favoriteUserListDM').innerHTML = `<div class="empty-state">DMライバルの取得に失敗しました</div>`;
    console.error(e);
  }
}

function renderFavoriteList(instrument) {
  const rows = [...(favoriteUsers[instrument] || [])].sort((a, b) => {
    const skillA = Number(a.total_skill);
    const skillB = Number(b.total_skill);

    const validA = Number.isFinite(skillA);
    const validB = Number.isFinite(skillB);

    if (validA && validB && skillB !== skillA) return skillB - skillA;
    if (validA !== validB) return validA ? -1 : 1;

    return String(a.username || '').localeCompare(String(b.username || ''), 'ja');
  });

  const target = $(`favoriteUserList${instrument}`);

  target.innerHTML = renderFavoriteRows({
    rows,
    instrument,
    getTotalSkillRank,
    formatSkill
  });
}

function renderFavorites() {
  renderFavoriteList('GF');
  renderFavoriteList('DM');
  renderUserDetailRival();
}

// ライバル管理の「詳細を開く」「削除」。
async function handleRivalListClick(e) {
  const favoriteOpen = e.target.closest('[data-favorite-open]');
  const favoriteRemove = e.target.closest('[data-favorite-remove]');

  if (favoriteOpen) {
    await openFavoriteUserDetail(
      favoriteOpen.dataset.favoriteOpen,
      favoriteOpen.dataset.favoriteName,
      favoriteOpen.dataset.favoriteViewInstrument || activeInstrument
    );
    return;
  }

  if (favoriteRemove) {
    const name = favoriteRemove.closest('[data-favorite-row]').querySelector('.name').textContent;
    if (!await confirmRivalRemoval(name)) return;
    await setRival({
      userId: favoriteRemove.dataset.favoriteRemove,
      username: name,
      instrument: favoriteRemove.dataset.favoriteInstrument || 'GF',
      register: false
    });
  }
}

export function bindRivalsEvents() {
  document.addEventListener('click', handleRivalListClick);

  $('btnMenuRivals').addEventListener('click', openRivalManage);

  $('btnCloseRivalManage').addEventListener('click', () => closeRivalManage(true));
  $('rivalManageMask').addEventListener('click', e => { if (e.target === $('rivalManageMask')) closeRivalManage(); });
}
