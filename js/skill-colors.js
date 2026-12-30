/* スキルカラーの一覧表。
   サイト表示・ユーザーリスト・共有画像は、すべてこのテーブルを参照する。
   配色を変更するときは原則ここだけ変更する。
*/
const SKILL_COLOR_TABLE = Object.freeze([
  // 8500以上の虹の色は下のRAINBOW_FLOWで決める。
  { min: 9500, rank: 'sparkle-rainbow' },
  { min: 9000, rank: 'deep-rainbow' },
  { min: 8500, rank: 'rainbow' },
  // 8000以下は公式のスキルカラー表から取った色。グラデーションは上が濃く、下が白っぽい。
  { min: 8000, rank: 'gold', type: 'gradient', direction: '180deg', stops: [['#d4a617',0],['#fbf888',100]] },
  { min: 7500, rank: 'silver', type: 'gradient', direction: '180deg', stops: [['#9e9e9e',0],['#e7f5f4',100]] },
  { min: 7000, rank: 'bronze', type: 'gradient', direction: '180deg', stops: [['#c96418',0],['#fad6c4',100]] },
  { min: 6500, rank: 'red-grad', type: 'gradient', direction: '180deg', stops: [['#e9052b',0],['#fff7f6',100]] },
  { min: 6000, rank: 'red', type: 'solid', color: '#e90022' },
  { min: 5500, rank: 'purple-grad', type: 'gradient', direction: '180deg', stops: [['#ec3ff1',0],['#fffbff',100]] },
  { min: 5000, rank: 'purple', type: 'solid', color: '#ef39f2' },
  { min: 4500, rank: 'blue-grad', type: 'gradient', direction: '180deg', stops: [['#2487f0',0],['#f8fafd',100]] },
  { min: 4000, rank: 'blue', type: 'solid', color: '#1e86f6' },
  { min: 3500, rank: 'green-grad', type: 'gradient', direction: '180deg', stops: [['#06c524',0],['#f7fef8',100]] },
  { min: 3000, rank: 'green', type: 'solid', color: '#01c721' },
  { min: 2500, rank: 'yellow-grad', type: 'gradient', direction: '180deg', stops: [['#fcda06',0],['#fdfbf2',100]] },
  { min: 2000, rank: 'yellow', type: 'solid', color: '#ffd904' },
  { min: 1500, rank: 'orange-grad', type: 'gradient', direction: '180deg', stops: [['#fd872e',0],['#fefbf8',100]] },
  { min: 1000, rank: 'orange', type: 'solid', color: '#ff8527' },
  { min: 0, rank: 'white', type: 'solid', color: '#ffffff' }
]);

// サイト上の文字の配色。8000以下のダークモードは上の表の色をそのまま使う。
// 白い背景では下端の白が消えるため、ライトモードは同じ色味で濃くする。
// 8500以上の虹は公式と同じく上下のグラデーションで、下から上へ流れる。
// 8500帯は淡い虹、9000帯は濃い虹、9500帯は濃い虹＋光。流れる速さは共通。
const PALE = {
  dark: ['#9bd3ff', '#9cf0ae', '#fff09a', '#ffcb94', '#ffa9bf', '#d6b4ff'],
  light: ['#3f9ae6', '#3dae78', '#b9962c', '#ec8450', '#e8629b', '#a27ae8']
};
const VIVID = {
  dark: ['#2fb8ff', '#2fe35a', '#ffe92e', '#ff9d1f', '#ff4b4b', '#d25cff'],
  light: ['#0062e0', '#008a3a', '#a87900', '#d95000', '#e00020', '#a010c8']
};
const RAINBOW_SECONDS = 1.5; // 虹が1周する時間。3つのランクで共通。
const GLOW_COLOR = '#ff7bd5';
const RAINBOW_FLOW = Object.freeze({
  rainbow: { colors: PALE },
  'deep-rainbow': { colors: VIVID },
  'sparkle-rainbow': { colors: VIVID, glow: { dark: `0 0 3px ${GLOW_COLOR}`, light: `0 0 2.5px ${GLOW_COLOR}` } }
});
// 端がつながる1周分の虹。上下に繰り返して並べ、1周分動かす。
const rainbowPaint = colors => `linear-gradient(180deg,${[...colors, colors[0]].join(',')})`;
const SKILL_TEXT_COLORS = Object.freeze({
  gold: { light: ['#9a6b00', '#dfab00'] },
  silver: { light: ['#555b63', '#93a1a6'] },
  bronze: { light: ['#a04405', '#dd8a58'] },
  'red-grad': { light: ['#d00020', '#f7728a'] },
  red: { light: '#e00020' },
  'purple-grad': { light: ['#b80fbe', '#e878ee'] },
  purple: { light: '#cf1fd6' },
  'blue-grad': { light: ['#0a5cc4', '#5ea6f7'] },
  blue: { light: '#1273e6' },
  'green-grad': { light: ['#007d16', '#4dbd64'] },
  green: { light: '#00961a' },
  'yellow-grad': { light: ['#857000', '#c9ae00'] },
  yellow: { light: '#a88600' },
  'orange-grad': { light: ['#c84e00', '#f7904c'] },
  orange: { light: '#e06200' },
  white: { light: '#1f2937' }
});

function skillTextRule(selector, paint) {
  if (typeof paint === 'string') {
    return `${selector}{background:none!important;-webkit-background-clip:border-box!important;background-clip:border-box!important;` +
      `-webkit-text-fill-color:${paint}!important;color:${paint}!important;filter:none!important;text-shadow:none!important;}`;
  }
  // 上から下へのグラデーション。行の高さではなく数字の高さに合わせて色を変える。
  return clippedTextRule(selector, `linear-gradient(180deg,${paint[0]} calc(50% - .34em),${paint[1]} calc(50% + .36em))`);
}

function clippedTextRule(selector, image) {
  // backgroundでまとめて指定すると位置まで固定され、虹が流れなくなる。
  return `${selector}{background-color:transparent!important;background-image:${image}!important;-webkit-background-clip:text!important;background-clip:text!important;` +
    `-webkit-text-fill-color:transparent!important;color:transparent!important;text-shadow:none!important;}`;
}

function rainbowTextRule(rank) {
  const { colors, glow } = RAINBOW_FLOW[rank];
  const selector = `.score-rank-${rank}`;
  const light = `body.light-mode ${selector}`;
  return clippedTextRule(selector, rainbowPaint(colors.dark)) + clippedTextRule(light, rainbowPaint(colors.light)) +
    `${selector},${light}{background-size:100% 1em!important;background-repeat:repeat!important;animation:skill-text-flow ${RAINBOW_SECONDS}s linear infinite!important;}` +
    (glow ? `${selector}{filter:drop-shadow(${glow.dark})!important;}${light}{filter:drop-shadow(${glow.light})!important;}` : '');
}

export function getSkillColorRowByTotalValue(totalValue) {
  const value = Number(totalValue) || 0;
  return SKILL_COLOR_TABLE.find(row => value >= row.min)
    || SKILL_COLOR_TABLE[SKILL_COLOR_TABLE.length - 1];
}

function installSkillColorCss() {
  const old = document.getElementById('skill-color-table-style');
  if (old) old.remove();

  const style = document.createElement('style');
  style.id = 'skill-color-table-style';

  style.textContent = SKILL_COLOR_TABLE.map(row => {
    // TOTAL / HOT / OTHER / ユーザーリスト等の文字色
    if (RAINBOW_FLOW[row.rank]) return rainbowTextRule(row.rank);
    const colors = SKILL_TEXT_COLORS[row.rank];
    const dark = colors.dark || row.color || row.stops.map(([color]) => color);
    const { light } = colors;
    const selector = `.score-rank-${row.rank}`;
    return skillTextRule(selector, dark) + skillTextRule(`body.light-mode ${selector}`, light);
  }).join('\n');

  document.head.appendChild(style);
}
installSkillColorCss();

// 共有画像の数字の塗り。サイトのダークモードの文字と同じ配色を、文字の中心と大きさに合わせて作る。
// 虹は止まった1枚なので、1周分を文字の高さに収める。glowは9500帯の光の色。
export function getSkillCanvasPaint(ctx, totalValue, centerY, fontSize) {
  const row = getSkillColorRowByTotalValue(totalValue);
  const flow = RAINBOW_FLOW[row.rank];
  if (!flow && row.type === 'solid') return { fill: row.color, glow: '' };
  const colors = flow ? [...flow.colors.dark, flow.colors.dark[0]] : row.stops.map(([color]) => color);
  const [above, below] = flow ? [.5, .5] : [.34, .36];
  const fill = ctx.createLinearGradient(0, centerY - fontSize * above, 0, centerY + fontSize * below);
  colors.forEach((color, index) => fill.addColorStop(index / (colors.length - 1), color));
  return { fill, glow: flow?.glow ? GLOW_COLOR : '' };
}
