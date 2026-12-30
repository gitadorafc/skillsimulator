// 起動時のローディング画面。
import { $, hide, show } from '../utils/dom.js';

export function setAppLoading(status = '') {
  if (status) $('appLoadingStatus').textContent = status;
  show('appLoadingScreen');
}

export function finishAppLoading() { hide('appLoadingScreen'); }
