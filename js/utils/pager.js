// 「◀ 1 / 5 ▶」形式のページ送り。ユーザー一覧・曲一覧・ランキング・曲マスターで共用する。
export function renderPagerControls({
  totalPages,
  currentPage,
  pageAttribute = 'data-user-page',
  arrowClass = 'user-pager-arrow',
  jumpClass = 'user-pager-jump'
}) {
  if (totalPages <= 1) return '';

  const pageOptions = Array.from({ length: totalPages }, (_, index) => `
    <option value="${index}" ${index === currentPage ? 'selected' : ''}>
      ${index + 1} / ${totalPages}
    </option>`).join('');

  return `
    <button type="button" class="${arrowClass}" ${pageAttribute}="prev"
      ${currentPage <= 0 ? 'disabled' : ''} aria-label="前のページ">◀</button>
    <label class="${jumpClass}" aria-label="ページを選択">
      <select ${pageAttribute}-select>${pageOptions}</select>
    </label>
    <button type="button" class="${arrowClass}" ${pageAttribute}="next"
      ${currentPage + 1 >= totalPages ? 'disabled' : ''} aria-label="次のページ">▶</button>
  `;
}
