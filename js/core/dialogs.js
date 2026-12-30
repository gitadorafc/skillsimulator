// サイト共通のお知らせ・確認・入力ダイアログ。
import { $ } from '../utils/dom.js';
import { createSiteDialogController } from '../site-dialog.js';

const siteDialog = createSiteDialogController($);
export const showSiteDialog = siteDialog.showDialog;
export const showSiteConfirm = siteDialog.showConfirm;
export const showSitePrompt = siteDialog.showPrompt;
const closeSiteDialog = siteDialog.close;

export function bindDialogsEvents() {
  $('siteDialogOk').addEventListener('click', () => closeSiteDialog(true));
  $('siteDialogInput').addEventListener('keydown', e => { if (e.key === 'Enter') closeSiteDialog(true); });
  $('siteDialogCancel').addEventListener('click', () => closeSiteDialog(false));
  $('siteDialogMask').addEventListener('click', e => {
    if (e.target === $('siteDialogMask')) closeSiteDialog(siteDialog.isConfirmMode() ? false : true);
  });
}
