// メニュー画面の開閉と、メニュー内の保存メッセージ。
import { $, isAppUi, isDesktopWidth } from '../utils/dom.js';
import { loadSongFavorites } from '../features/songs/song-catalog.js';

// 保存の成功は、開いている設定画面の中に表示する。
export function showMenuSaveStatus(elementId, message) {
  const status = $(elementId);
  if (!status) return;
  status.textContent = message;
  status.dataset.state = 'success';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
}

export function openMenu() {
  // PC幅では、メニューは左に出したまま（css/common/menu.css）。
  if (isAppUi() && isDesktopWidth()) return;
  $('menuOfuseSupport')?.classList.remove('hidden');
  $('menuMask').style.display = 'flex';
  loadSongFavorites().catch(error => console.warn('お気に入り名を取得できませんでした:', error));
}

export function closeMenu() { $('menuMask').style.display = 'none'; }

export function bindMenuEvents() {
  $('btnRefreshApp').addEventListener('click', () => window.location.reload());
  $('btnMenu').addEventListener('click', openMenu);
  $('btnCloseMenu').addEventListener('click', closeMenu);
  $('menuMask').addEventListener('click', e => { if (e.target === $('menuMask')) closeMenu(); });
}
