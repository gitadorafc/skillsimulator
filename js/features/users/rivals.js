// ライバル（お気に入りユーザー）の登録と一覧。
import { $ } from '../../utils/dom.js';
import { showSiteDialog } from '../../core/dialogs.js';
import { closeMenu, openMenu } from '../../core/menu.js';
import { appState } from '../../core/state.js';
import { activeInstrument, activeVersionId, switchInstrument } from '../../core/version-and-instrument.js';
import { formatSkill } from '../../scores.js';
import { calcTargetTotals } from '../../skill-targets.js';
import { supabase } from '../../supabase.js';
import { renderFavoriteRows } from '../../user-renderer.js';
import { getMyFavorites, getUserSkillTargets, removeFavorite } from '../../users.js';
import { clearAdminUserListCache } from '../admin/users.js';
import { getTotalSkillRank } from '../skill/skill-view.js';
import { openUserDetail } from './user-detail.js';
import { loadUsers, renderUsers } from './user-list.js';

let favoriteUsers = { GF: [], DM: [] };
const pendingFavoriteMutations = new Set();
const pendingFavoriteRemovals = new Set();
let favoriteListLoadSeq = 0;

export function openRivalManage() {
  closeMenu();
  $('rivalManageMask').style.display = 'flex';
  loadFavorites().catch(console.error);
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

export async function toggleFavorite(userId, instrument = activeInstrument) {
  const user = appState.publicUsers.find(u => u.user_id === userId);
  if (!user) return;

  const mutationKey = `${instrument}:${userId}`;
  if (pendingFavoriteMutations.has(mutationKey)) return;

  const isRemoving = Boolean(user.is_favorite && instrument === activeInstrument);
  const originalFavorite = Boolean(user.is_favorite);
  const originalFavoriteRows = [...(favoriteUsers[instrument] || [])];

  if (!isRemoving && originalFavoriteRows.length >= 10) {
    await showSiteDialog('登録人数上限です。', 'ライバル登録');
    return;
  }

  pendingFavoriteMutations.add(mutationKey);
  if (isRemoving) pendingFavoriteRemovals.add(mutationKey);
  user.is_favorite = !isRemoving;
  user.favorite_pending = true;

  if (isRemoving) {
    favoriteUsers[instrument] = originalFavoriteRows.filter(
      favorite => String(favorite.favorite_user_id) !== String(userId)
    );
  } else if (!originalFavoriteRows.some(
    favorite => String(favorite.favorite_user_id) === String(userId)
  )) {
    favoriteUsers[instrument] = [
      ...originalFavoriteRows,
      {
        favorite_user_id: userId,
        username: user.username,
        total_skill: instrument === 'DM' ? user.dm_skill : user.gf_skill
      }
    ];
  }

  renderUsers();
  renderFavorites();

  try {
    if (isRemoving) {
      await removeFavorite(userId, instrument);
    } else {
      const { error: addError } = await supabase.rpc('add_favorite_v2', {
        p_favorite_user_id: userId,
        p_instrument: instrument
      });
      if (addError) throw addError;
    }

    user.favorite_pending = false;
    renderUsers();

    // 星の表示を先に確定し、重い再集計は操作完了後に行う。
    clearAdminUserListCache();
    loadUsers({ forceRefresh: true }).catch(error => console.error('ユーザー一覧再取得失敗:', error));
    loadFavorites().catch(error => console.error('ライバル一覧再取得失敗:', error));
  } catch (e) {
    user.is_favorite = originalFavorite;
    user.favorite_pending = false;
    favoriteUsers[instrument] = originalFavoriteRows;
    renderUsers();
    renderFavorites();

    const message = String(e?.message || e);

    // 同時操作などで事前判定をすり抜けてDB側の10人制限に
    // 到達した場合も、同じ上限メッセージに統一する。
    if (
      /5件|5人|10件|10人|上限|limit|maximum|max favorites|too many|RIVAL_LIMIT_REACHED/i.test(message)
    ) {
      await showSiteDialog('登録人数上限です。', 'ライバル登録');
    } else {
      console.error('ライバル登録エラー:', e);
      await showSiteDialog(
        `ライバル登録の更新に失敗しました。\n${message}`,
        'エラー'
      );
    }
  } finally {
    pendingFavoriteMutations.delete(mutationKey);
    pendingFavoriteRemovals.delete(mutationKey);
  }
}

async function removeFavoriteFromManage(userId, instrument) {
  const mutationKey = `${instrument}:${userId}`;
  if (pendingFavoriteMutations.has(mutationKey)) return;

  const originalRows = [...(favoriteUsers[instrument] || [])];
  const target = originalRows.find(
    favorite => String(favorite.favorite_user_id) === String(userId)
  );
  if (!target) return;

  pendingFavoriteMutations.add(mutationKey);
  pendingFavoriteRemovals.add(mutationKey);
  favoriteUsers[instrument] = originalRows.filter(
    favorite => String(favorite.favorite_user_id) !== String(userId)
  );
  renderFavorites();

  const publicUser = appState.publicUsers.find(user => String(user.user_id) === String(userId));
  const originalPublicFavorite = publicUser?.is_favorite;
  if (publicUser && instrument === activeInstrument) {
    publicUser.is_favorite = false;
    renderUsers();
  }

  try {
    await removeFavorite(userId, instrument);
    clearAdminUserListCache();
    loadUsers({ forceRefresh: true }).catch(error => console.error('ユーザー一覧再取得失敗:', error));
    loadFavorites().catch(error => console.error('ライバル一覧再取得失敗:', error));
  } catch (error) {
    favoriteUsers[instrument] = originalRows;
    if (publicUser && instrument === activeInstrument) {
      publicUser.is_favorite = originalPublicFavorite;
      renderUsers();
    }
    renderFavorites();
    await showSiteDialog(
      `ライバルの削除に失敗しました。\n${error?.message || error}`,
      'エラー'
    );
  } finally {
    pendingFavoriteMutations.delete(mutationKey);
    pendingFavoriteRemovals.delete(mutationKey);
  }
}

async function loadFavorites() {
  const requestSeq = ++favoriteListLoadSeq;
  try {
    const [gf, dm] = await Promise.all([
      getMyFavorites('GF'),
      getMyFavorites('DM')
    ]);

    const enrich = async (rows, instrument) => {
      return Promise.all((rows ?? []).map(async fav => {
        try {
          const targetRows = await getUserSkillTargets(
            fav.favorite_user_id,
            instrument,
            activeVersionId
          );
          const target = calcTargetTotals(targetRows);
          return { ...fav, total_skill: target.total };
        } catch (error) {
          console.warn(`${instrument}ライバルスキル取得失敗:`, fav.favorite_user_id, error);
          return { ...fav, total_skill: null };
        }
      }));
    };

    const [gfWithSkill, dmWithSkill] = await Promise.all([
      enrich(gf, 'GF'),
      enrich(dm, 'DM')
    ]);

    // 連続操作中に古い取得結果が返っても、現在の一覧を巻き戻さない。
    if (requestSeq !== favoriteListLoadSeq) return;

    const excludePendingRemovals = (rows, instrument) => rows.filter(
      favorite => !pendingFavoriteRemovals.has(
        `${instrument}:${favorite.favorite_user_id}`
      )
    );

    favoriteUsers = {
      GF: excludePendingRemovals(gfWithSkill, 'GF'),
      DM: excludePendingRemovals(dmWithSkill, 'DM')
    };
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
    await removeFavoriteFromManage(
      favoriteRemove.dataset.favoriteRemove,
      favoriteRemove.dataset.favoriteInstrument || 'GF'
    );
  }
}

export function bindRivalsEvents() {
  document.addEventListener('click', handleRivalListClick);

  $('btnMenuRivals').addEventListener('click', openRivalManage);

  $('btnCloseRivalManage').addEventListener('click', () => closeRivalManage(true));
  $('rivalManageMask').addEventListener('click', e => { if (e.target === $('rivalManageMask')) closeRivalManage(); });
}
