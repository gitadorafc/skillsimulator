// HOT曲などの点滅アニメーションの足並みをそろえる処理。
import { $, isAppUi } from '../utils/dom.js';

// One animation clock for the own header and every admin song list, including
// viewed-user lists. The identical collector works for both screens; there is
// no profile-specific CSS animation or timing correction.
let adminPulseFramePending = false;
const ADMIN_PULSE_ANIMATION_NAMES = new Set([
  'skill-sparkle-text-glow', 'skill-sparkle-text-sweep',
  'skill-sparkle-border-pulse', 'skill-sparkle-band-pulse', 'admin-song-border-pulse'
]);
const ADMIN_PULSE_TARGET_SELECTOR = [
  '.score-val.score-rank-sparkle-rainbow',
  '.ar-record.skill-row-sparkle-rainbow',
  '.dc-card:has(.skill-box-sparkle-rainbow)'
].join(',');

function getAdminPulseRoots() {
  const ownHeader = document.querySelector('#appScreen > .p-header');
  const ids = ['viewSkill', 'viewAllManage', 'userDetailSkill', 'userDetailRecords'];
  // CSS display:none suppresses animations for inactive screens.
  const viewedHeader = document.querySelector('#userDetailPage .user-detail-summary');
  // Own-page and viewed-user lists use one animation clock. Never exclude
  // viewed-user cards based on which independent scrollpane is active.
  const visible = node => node && node.getClientRects().length &&
    getComputedStyle(node).display !== 'none';
  return [ownHeader, viewedHeader, ...ids.map(id => $(id))].filter(visible);
}

export function syncAdminPublicPulsePhase() {
  if (!isAppUi() ||
      document.body.classList.contains('app-scrolling')) return;
  const ownHeader = document.querySelector('#appScreen > .p-header');
  const master = [...(ownHeader?.querySelectorAll('.score-val.score-rank-sparkle-rainbow') || [])]
    .flatMap(element => element.getAnimations({subtree:false}))
    .find(animation => animation.animationName === 'skill-sparkle-text-glow' && animation.currentTime != null);
  if (!master) return;
  const phase = Number(master.currentTime);
  for (const root of getAdminPulseRoots()) {
    root.querySelectorAll(ADMIN_PULSE_TARGET_SELECTOR).forEach(element => {
      element.getAnimations({subtree:true}).forEach(animation => {
        if (!ADMIN_PULSE_ANIMATION_NAMES.has(animation.animationName) || animation.currentTime == null) return;
        if (Math.abs(Number(animation.currentTime) - phase) < 12) return;
        try { animation.currentTime = phase; } catch (_) { /* detached animation */ }
      });
    });
  }
}

export function scheduleAdminPublicPulsePhase() {
  if (!isAppUi() || adminPulseFramePending) return;
  adminPulseFramePending = true;
  // Match the fixed own-header clock after the new CSS animations exist.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    adminPulseFramePending = false;
    syncAdminPublicPulsePhase();
  }));
}
