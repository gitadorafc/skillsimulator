/* スキルカラーの一覧表。
   サイト表示・ユーザーリスト・共有画像は、すべてこのテーブルを参照する。
   配色を変更するときは原則ここだけ変更する。
*/
const SKILL_COLOR_TABLE = Object.freeze([
  // 9500帯は9000帯と同じ配色。表示側で虹を流し、数字の下に金色の線を引いて区別する。
  { min: 9500, rank: 'sparkle-rainbow', type: 'gradient', direction: '90deg',
    stops: [['#e60000',0],['#f05a00',14.2857],['#e6b800',28.5714],['#12a936',42.8571],['#00aeb5',57.1429],['#1559e6',71.4286],['#681fd1',85.7143],['#bf16ad',100]] },
  { min: 9000, rank: 'deep-rainbow', type: 'gradient', direction: '90deg',
    stops: [['#e60000',0],['#f05a00',14.2857],['#e6b800',28.5714],['#12a936',42.8571],['#00aeb5',57.1429],['#1559e6',71.4286],['#681fd1',85.7143],['#bf16ad',100]] },
  { min: 8500, rank: 'rainbow', type: 'gradient', direction: '90deg',
    stops: [['#ff6f6f',0],['#ff9d55',14.2857],['#f2d044',28.5714],['#5ed072',42.8571],['#50cac7',57.1429],['#6096f5',71.4286],['#996ee9',85.7143],['#da66cd',100]] },
  { min: 8000, rank: 'gold', type: 'gradient', direction: '180deg',
    stops: [['#d89a00',0],['#ffd83d',58],['#ffffff',100]] },
  { min: 7500, rank: 'silver', type: 'gradient', direction: '180deg',
    stops: [['#8e99a5',0],['#d8dde3',58],['#ffffff',100]] },
  { min: 7000, rank: 'bronze', type: 'gradient', direction: '180deg',
    stops: [['#7d3f20',0],['#c77b45',52],['#ffffff',100]] },
  { min: 6500, rank: 'red-grad', type: 'gradient', direction: '180deg',
    stops: [['#c70023',0],['#ff4d68',58],['#ffffff',100]] },
  { min: 6000, rank: 'red', type: 'solid', color: '#ff1638' },
  { min: 5500, rank: 'purple-grad', type: 'gradient', direction: '180deg',
    stops: [['#a400d2',0],['#ea5cff',58],['#ffffff',100]] },
  { min: 5000, rank: 'purple', type: 'solid', color: '#e02cff' },
  { min: 4500, rank: 'blue-grad', type: 'gradient', direction: '180deg',
    stops: [['#0966d9',0],['#53adff',58],['#ffffff',100]] },
  { min: 4000, rank: 'blue', type: 'solid', color: '#2f91ff' },
  { min: 3500, rank: 'green-grad', type: 'gradient', direction: '180deg',
    stops: [['#0c9f2b',0],['#44e45b',55],['#ffffff',100]] },
  { min: 3000, rank: 'green', type: 'solid', color: '#22d13b' },
  { min: 2500, rank: 'yellow-grad', type: 'gradient', direction: '180deg',
    stops: [['#f5c400',0],['#ffe94d',55],['#ffffff',100]] },
  { min: 2000, rank: 'yellow', type: 'solid', color: '#ffe600' },
  { min: 1500, rank: 'orange-grad', type: 'gradient', direction: '180deg',
    stops: [['#ff5a00',0],['#ff9b43',58],['#ffffff',100]] },
  { min: 1000, rank: 'orange', type: 'solid', color: '#ff7a22' },
  { min: 0, rank: 'white', type: 'solid', color: '#ffffff' }
]);

// サイト上の文字だけに使う、読みやすさ優先の配色（色味は上の表と同じ系統）。
// 帯・枠・共有画像は上の表のまま。単色ランクとグラデーションランクの違いも残す。
const RAINBOW_TEXT = {
  dark: ['90deg', '#ff5c5c', '#ffb03a 25%', '#f7e64a 42%', '#4be36a 60%', '#45c8ff 80%', '#c08bff'],
  light: ['90deg', '#d4001a', '#d04a00 17%', '#a87900 33%', '#008036 50%', '#0061d6 68%', '#6a1ad6 84%', '#b8008f']
};
// 9500帯は虹を右へ流し続けるので、端がつながる配色を2周分並べる。
const flowingRainbow = colors => ['90deg', ...colors, ...colors, colors[0]];
const SKILL_TEXT_COLORS = Object.freeze({
  'sparkle-rainbow': {
    dark: flowingRainbow(['#ff5c5c', '#ffb03a', '#f7e64a', '#4be36a', '#45c8ff', '#c08bff']),
    light: flowingRainbow(['#d4001a', '#d04a00', '#a87900', '#008036', '#0061d6', '#6a1ad6', '#b8008f'])
  },
  'deep-rainbow': RAINBOW_TEXT,
  rainbow: {
    dark: ['90deg', '#ff8c8c', '#ffd072 28%', '#8be39a 54%', '#82bfff 78%', '#c4a0ff'],
    light: ['90deg', '#e04f5b', '#c07300 27%', '#2f8f4e 52%', '#3a7fd6 76%', '#955ed6']
  },
  gold: { dark: ['180deg', '#ffcb2e', '#ffe88a'], light: ['180deg', '#8f5a00', '#bd7c00'] },
  silver: { dark: ['180deg', '#c3ccd6', '#ffffff'], light: ['180deg', '#4b5563', '#7a8595'] },
  bronze: { dark: ['180deg', '#e09258', '#ffd3b3'], light: ['180deg', '#8a3f16', '#b8632e'] },
  'red-grad': { dark: ['180deg', '#ff6076', '#ffc2cb'], light: ['180deg', '#b3001b', '#ee3b52'] },
  red: { dark: '#ff5a70', light: '#d8132a' },
  'purple-grad': { dark: ['180deg', '#e56bff', '#f9d2ff'], light: ['180deg', '#86109f', '#c44ae0'] },
  purple: { dark: '#e863ff', light: '#a31fc7' },
  'blue-grad': { dark: ['180deg', '#5fb2ff', '#cfe8ff'], light: ['180deg', '#0b4fae', '#2b86ea'] },
  blue: { dark: '#58a9ff', light: '#0a69dc' },
  'green-grad': { dark: ['180deg', '#45e060', '#ccffd4'], light: ['180deg', '#067024', '#23a045'] },
  green: { dark: '#35d84d', light: '#0a8a2c' },
  'yellow-grad': { dark: ['180deg', '#ffdf3d', '#fff8c9'], light: ['180deg', '#7d6200', '#a88600'] },
  yellow: { dark: '#ffe600', light: '#967800' },
  'orange-grad': { dark: ['180deg', '#ff9950', '#ffdcc2'], light: ['180deg', '#b34400', '#e06a14'] },
  orange: { dark: '#ff8a3a', light: '#d45800' },
  white: { dark: '#ffffff', light: '#1f2937' }
});

function skillTextRule(selector, paint) {
  if (typeof paint === 'string') {
    return `${selector}{background:none!important;-webkit-background-clip:border-box!important;background-clip:border-box!important;` +
      `-webkit-text-fill-color:${paint}!important;color:${paint}!important;filter:none!important;}`;
  }
  // backgroundでまとめて指定すると位置まで固定され、9500帯の虹が流れなくなる。
  return `${selector}{background-color:transparent!important;background-image:linear-gradient(${paint.join(',')})!important;-webkit-background-clip:text!important;background-clip:text!important;` +
    `-webkit-text-fill-color:transparent!important;color:transparent!important;}`;
}

export function getSkillColorRowByTotalValue(totalValue) {
  const value = Number(totalValue) || 0;
  return SKILL_COLOR_TABLE.find(row => value >= row.min)
    || SKILL_COLOR_TABLE[SKILL_COLOR_TABLE.length - 1];
}

function skillColorVerticalCss(row) {
  if (!row) return '#ffffff';

  // 単色ランクは完全な単色。
  if (row.type === 'solid') {
    return row.color;
  }

  // 帯は低いので、停止位置を12～88%へ圧縮して赤～紫までを見せる。
  if (row.rank === 'rainbow' || row.rank === 'deep-rainbow' || row.rank === 'sparkle-rainbow') {
    const stops = row.stops.map(([color,pos]) => {
      const mapped = 12 + (Number(pos) / 100) * 76;
      return `${color} ${mapped}%`;
    });
    return `linear-gradient(180deg, ${stops.join(', ')})`;
  }

  // グラデーションランクだけ0%=上、100%=下。
  return `linear-gradient(180deg, ${row.stops.map(([color,pos]) => `${color} ${pos}%`).join(', ')})`;
}

function installSkillColorCss() {
  const old = document.getElementById('skill-color-table-style');
  if (old) old.remove();

  const style = document.createElement('style');
  style.id = 'skill-color-table-style';

  style.textContent = SKILL_COLOR_TABLE.map(row => {
    // TOTAL / HOT / OTHER / ユーザーリスト等の文字色
    const { dark, light } = SKILL_TEXT_COLORS[row.rank];
    const selector = `.score-rank-${row.rank}`;
    const textRule = skillTextRule(selector, dark) + skillTextRule(`body.light-mode ${selector}`, light);

    // 動きが止まっていても見分けられるよう、9500帯だけ数字の下に線を引く。
    const sparkleTextRule = row.rank === 'sparkle-rainbow'
      ? `${selector},body.light-mode ${selector}{background-size:200% 100%!important;` +
        `text-decoration:underline 2px #ffd84d!important;text-underline-offset:3px!important;text-decoration-skip-ink:none!important;` +
        `animation:skill-sparkle-text-flow calc(var(--skill-sparkle-cycle,1.6s) * 2) linear infinite,skill-sparkle-text-glow var(--skill-sparkle-cycle,1.6s) ease-in-out infinite!important;}` +
        `body.light-mode ${selector}{text-decoration-color:#c2740a!important;}`
      : '';

    // 曲別Skillは数字を白で固定し、左右の帯だけをスキルカラーにする。
    // 左右帯は「上→下」の縦グラデーションに統一する。
    // 配色そのものは同じSKILL_COLOR_TABLEを参照。
    // background-position / background-size を使うため、単色もgradient image化する。
    // これで WHITE / ORANGE / YELLOW / GREEN / BLUE / PURPLE / RED など
    // 非グラデーション帯も、グラデーション帯と同じ左右カラー帯になる。
    const sidePaint = row.type === 'solid'
      ? `linear-gradient(180deg, ${row.color} 0%, ${row.color} 100%)`
      : skillColorVerticalCss(row);

    const songBoxRule =
      `.skill-box-${row.rank}{` +
      `--skill-side-paint:${sidePaint};` +
      `background-image:${sidePaint},${sidePaint}!important;` +
      `background-position:left top,right top!important;` +
      `background-size:5px 100%,5px 100%!important;` +
      `background-repeat:no-repeat,no-repeat!important;` +
      `background-color:#101827!important;` +
      `color:#ffffff!important;-webkit-text-fill-color:#ffffff!important;` +
      `font-weight:900!important;` +
      `text-shadow:0 1px 2px rgba(0,0,0,.95)!important;` +
      `border-top:1px solid #334155!important;border-bottom:1px solid #334155!important;` +
      `border-left:0!important;border-right:0!important;` +
      `box-sizing:border-box!important;}` +
      `body.light-mode .skill-box-${row.rank}{` +
      `background-image:${sidePaint},${sidePaint}!important;` +
      `background-position:left top,right top!important;` +
      `background-size:5px 100%,5px 100%!important;` +
      `background-repeat:no-repeat,no-repeat!important;` +
      `background-color:#f3f4f6!important;` +
      `color:#ffffff!important;-webkit-text-fill-color:#ffffff!important;` +
      `-webkit-text-stroke:.45px #111827!important;` +
      `text-shadow:0 1px 2px rgba(0,0,0,.9)!important;` +
      `border-top:1px solid #cbd5e1!important;border-bottom:1px solid #cbd5e1!important;` +
      `border-left:0!important;border-right:0!important;` +
      `box-sizing:border-box!important;}`;

    // 曲別スキル190.00以上は、左右の帯に加えて上下にも虹の線を引き、四辺を囲む。
    const topPaint = row.type === 'solid' ? '' : `linear-gradient(90deg, ${row.stops.map(([color,pos]) => `${color} ${pos}%`).join(', ')})`;
    const sparkleBandRule = row.rank === 'sparkle-rainbow'
      ? `.skill-box-sparkle-rainbow,body.light-mode .skill-box-sparkle-rainbow{` +
        `background-image:${sidePaint},${sidePaint},${topPaint},${topPaint}!important;` +
        `background-position:left top,right top,left top,left bottom!important;` +
        `background-size:5px 100%,5px 100%,100% 2px,100% 2px!important;` +
        `background-repeat:no-repeat!important;` +
        `border-top:0!important;border-bottom:0!important;` +
        `box-shadow:none!important;filter:none!important;animation:none!important;}`
      : '';

    return textRule + sparkleTextRule + songBoxRule + sparkleBandRule;
  }).join('\n');

  document.head.appendChild(style);
}
installSkillColorCss();

function skillColorCanvasVerticalPaint(ctx, row, left, top, width, height) {
  if (!row) return '#ffffff';

  // 単色ランクは画面表示と同じ完全な単色にする。
  // 白へのグラデーションは次の500刻みのグラデーション帯だけに適用する。
  if (row.type === 'solid') {
    return row.color;
  }

  const g = ctx.createLinearGradient(left, top, left, top + height);

  // 9500帯は9000帯の配色を維持しながら、帯と枠の内部に白い輝きを挟む。
  if (row.rank === 'sparkle-rainbow') {
    [
      ['#e60000', 0], ['#f05a00', .14], ['#ffffff', .22], ['#fff7c2', .245],
      ['#e6b800', .29], ['#12a936', .43], ['#00aeb5', .56], ['#ffffff', .63],
      ['#bfdbfe', .655], ['#1559e6', .72], ['#681fd1', .86], ['#bf16ad', 1]
    ].forEach(([color, pos]) => g.addColorStop(pos, color));
    return g;
  }

  row.stops.forEach(([color,pos]) => {
    g.addColorStop(Number(pos) / 100, color);
  });
  return g;
}

// 共有画像のユーザー名 / TOTAL用。
// 登録曲のRAINBOW外枠と同じ170deg相当の角度をCanvas上で再現する。
// 8500未満のグラデーションは従来どおり縦方向のままにする。
export function skillColorCanvasShareTextPaint(ctx, row, left, top, width, height) {
  if (!row) return '#ffffff';

  // 0・1000・2000…の単色帯は、画面表示と同じ完全な単色にする。
  // 白へのグラデーションを加えると、次の500刻みのグラデーション帯と
  // 同じ見た目になってしまう。
  if (row.type === 'solid') return row.color;

  if (!['rainbow', 'deep-rainbow', 'sparkle-rainbow'].includes(row.rank)) {
    return skillColorCanvasVerticalPaint(ctx, row, left, top, width, height);
  }

  const angleRad = 170 * Math.PI / 180;
  const directionX = Math.sin(angleRad);
  const directionY = -Math.cos(angleRad);
  const centerX = left + width / 2;
  const centerY = top + height / 2;
  const halfLength = (
    Math.abs(width * directionX) + Math.abs(height * directionY)
  ) / 2;
  const g = ctx.createLinearGradient(
    centerX - directionX * halfLength,
    centerY - directionY * halfLength,
    centerX + directionX * halfLength,
    centerY + directionY * halfLength
  );

  row.stops.forEach(([color,pos]) => {
    g.addColorStop(Number(pos) / 100, color);
  });
  return g;
}

export function drawSkillColorCanvasSparkle(ctx, centerX, centerY, size = 9, color = '#fff7c2') {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = Math.max(1.4, size * .14);
  ctx.shadowColor = color;
  ctx.shadowBlur = size * .75;
  ctx.beginPath();
  ctx.moveTo(centerX - size, centerY);
  ctx.lineTo(centerX + size, centerY);
  ctx.moveTo(centerX, centerY - size);
  ctx.lineTo(centerX, centerY + size);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(centerX, centerY, Math.max(1.2, size * .16), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawShareTotalSparkles(ctx, row, nameX, nameWidth, totalX, totalWidth, top, height) {
  if (row?.rank !== 'sparkle-rainbow') return;

  // ユーザー名とTOTAL値の周囲だけに、控えめな固定光点を描画する。
  drawSkillColorCanvasSparkle(ctx, nameX + Math.min(nameWidth * .18, 72), top + 5, 8, '#f5d0fe');
  drawSkillColorCanvasSparkle(ctx, totalX + totalWidth + 9, top + height * .22, 10, '#fef3c7');
  drawSkillColorCanvasSparkle(ctx, totalX + totalWidth * .72, top + height + 3, 6, '#bfdbfe');
}
