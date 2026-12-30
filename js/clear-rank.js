/* 達成率の横に出すクリアランク。画像はassets/clear-rank/のss.png、s.png、a.png、b.png、c.png。 */

// 'left'は達成率の左、'right'は達成率の右。空のあいだは、画面にも画像生成にも出さない。
const CLEAR_RANK_SIDE = '';

const RANK_MIN_RATES = [['SS', 95], ['S', 80], ['A', 73], ['B', 63], ['C', 0]];
const getImageUrl = rank => `./assets/clear-rank/${rank.toLowerCase()}.png`;

export const clearRankSide = CLEAR_RANK_SIDE;

export function getClearRank(achievementRate) {
  const rate = Number(achievementRate);
  if (!(rate > 0)) return '';
  return RANK_MIN_RATES.find(([, minRate]) => rate >= minRate)[0];
}

// 達成率の表示（rateMarkup）の決めた側にランクを付ける。ランクがない行も、同じ幅を空けて位置をそろえる。
export function withClearRank(rateMarkup, achievementRate) {
  if (!CLEAR_RANK_SIDE) return rateMarkup;
  const rank = getClearRank(achievementRate);
  const image = rank ? `<img src="${getImageUrl(rank)}" alt="${rank}">` : '';
  const slot = `<span class="clear-rank">${image}</span>`;
  return CLEAR_RANK_SIDE === 'left' ? slot + rateMarkup : rateMarkup + slot;
}

// 画像生成（canvas）用。読み込めなかったランクは入れない。
export async function loadClearRankImages() {
  const images = new Map();
  if (!CLEAR_RANK_SIDE) return images;
  await Promise.all(RANK_MIN_RATES.map(async ([rank]) => {
    const image = new Image();
    image.src = getImageUrl(rank);
    try {
      await image.decode();
      images.set(rank, image);
    } catch (_) { /* ランクなしで描く */ }
  }));
  return images;
}
