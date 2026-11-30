// Admin-dialog-only stylesheet loader.
// Keep each placeholder at its original location in index.html so that
// loading the style never changes stylesheet cascade order.
let stylesPromise = null;

export function ensureAdminDialogStyles() {
  if (stylesPromise) return stylesPromise;
  const placeholders = [...document.querySelectorAll('template[data-admin-stylesheet]')];
  stylesPromise = Promise.all(placeholders.map((marker) => new Promise((resolve, reject) => {
    const href = marker.getAttribute('data-admin-stylesheet');
    if (!href || !href.startsWith('./css/admin/')) {
      reject(new Error('Unexpected admin stylesheet path'));
      return;
    }
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.addEventListener('load', resolve, { once: true });
    link.addEventListener('error', () => reject(new Error(`Could not load ${href}`)), { once: true });
    marker.before(link);
  }))).catch((error) => {
    // Reload from clean placeholders if a network request fails. Avoid
    // duplicating already-injected CSS or showing an unstyled dialog.
    placeholders.forEach(marker => {
      const before = marker.previousElementSibling;
      if (before?.tagName === 'LINK' && before.getAttribute('href') === marker.getAttribute('data-admin-stylesheet')) {
        before.remove();
      }
    });
    stylesPromise = null;
    throw error;
  });
  return stylesPromise;
}
