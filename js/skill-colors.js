/* スキルカラーの一覧表。
   サイト表示・ユーザーリスト・共有画像は、すべてこのテーブルを参照する。
   配色を変更するときは原則ここだけ変更する。
*/
const SKILL_COLOR_TABLE = Object.freeze([
  // 9500帯は9000帯と同じ配色。明滅の有無で区別する。
  { min: 9500, rank: 'sparkle-rainbow', type: 'gradient', direction: '90deg',
    stops: [['#e60000',0],['#f05a00',14.2857],['#e6b800',28.5714],['#12a936',42.8571],['#00aeb5',57.1429],['#1559e6',71.4286],['#681fd1',85.7143],['#bf16ad',100]] },
  { min: 9000, rank: 'deep-rainbow', type: 'gradient', direction: '90deg',
    stops: [['#e60000',0],['#f05a00',14.2857],['#e6b800',28.5714],['#12a936',42.8571],['#00aeb5',57.1429],['#1559e6',71.4286],['#681fd1',85.7143],['#bf16ad',100]] },
  { min: 8500, rank: 'rainbow', type: 'gradient', direction: '90deg',
    stops: [['#ff8787',0],['#ffad6f',14.2857],['#f0d967',28.5714],['#7bd889',42.8571],['#6fd3d0',57.1429],['#7ca9f5',71.4286],['#aa88eb',85.7143],['#df82d4',100]] },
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
// 帯・枠・共有画像は上の表のまま。
// 小さい文字では縦のグラデーションが単色に見えるため、グラデーションランクは左から右へ色を変える。
// 虹のランクは3つとも右へ流す。8500帯は淡い虹、9000帯は鮮やかな虹、9500帯は9000帯と同じ虹に明滅を足す。
// 端がつながる配色をcycles周分並べ、1周分ずつ動かして繰り返す。
const flowingRainbow = (colors, cycles) => ['90deg', ...Array(cycles).fill(colors).flat(), colors[0]];
const VIVID_FLOW = {
  dark: flowingRainbow(['#ff4b4b', '#ff9d1f', '#ffe92e', '#2fe35a', '#2fb8ff', '#b070ff'], 2),
  light: flowingRainbow(['#e00020', '#d95000', '#a87900', '#008a3a', '#0062e0', '#7a18e0', '#c8009a'], 2)
};
const RAINBOW_FLOW = {
  rainbow: { size: '166.67%', from: '250%', seconds: 3.6 },
  'deep-rainbow': { size: '200%', from: '100%', seconds: 2.2 },
  'sparkle-rainbow': { size: '200%', from: '100%', seconds: 2.2 }
};
const SKILL_TEXT_COLORS = Object.freeze({
  'sparkle-rainbow': VIVID_FLOW,
  'deep-rainbow': VIVID_FLOW,
  rainbow: {
    dark: flowingRainbow(['#ffb8b8', '#ffe7a3', '#b4f0bf', '#b3dcff', '#dcc6ff'], 1),
    light: flowingRainbow(['#cc626d', '#ab7a2a', '#4f9066', '#4f84c4', '#9069bd'], 1)
  },
  gold: { dark: ['90deg', '#ffa200', '#fff3bf'], light: ['90deg', '#7a4300', '#cf9000'] },
  silver: { dark: ['90deg', '#8b9aad', '#ffffff'], light: ['90deg', '#2b3645', '#93a0b0'] },
  bronze: { dark: ['90deg', '#cf6f33', '#ffe0c8'], light: ['90deg', '#5e2408', '#d67a38'] },
  'red-grad': { dark: ['90deg', '#ff3452', '#ffd3d9'], light: ['90deg', '#85001a', '#ff4d66'] },
  red: { dark: '#ff5a70', light: '#d8132a' },
  'purple-grad': { dark: ['90deg', '#cf30ff', '#fadcff'], light: ['90deg', '#560070', '#dc5ff7'] },
  purple: { dark: '#e863ff', light: '#a31fc7' },
  'blue-grad': { dark: ['90deg', '#2f93ff', '#d9ecff'], light: ['90deg', '#063075', '#3d9bff'] },
  blue: { dark: '#58a9ff', light: '#0a69dc' },
  'green-grad': { dark: ['90deg', '#14c838', '#d6ffdd'], light: ['90deg', '#044717', '#2ab04a'] },
  green: { dark: '#35d84d', light: '#0a8a2c' },
  'yellow-grad': { dark: ['90deg', '#ffc800', '#fffacf'], light: ['90deg', '#574300', '#c29f00'] },
  yellow: { dark: '#ffe600', light: '#967800' },
  'orange-grad': { dark: ['90deg', '#ff7414', '#ffe0ca'], light: ['90deg', '#8a2c00', '#f5801f'] },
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

// グラデーションランクの下端は白。白い背景では枠が途切れて見えるため、ライトモードでは淡い色で止める。
const LIGHT_FRAME_ENDS = {
  gold: '#ffe27a', silver: '#c3cad3', bronze: '#e6b48f', 'red-grad': '#ff9fae', 'purple-grad': '#f2a6ff',
  'blue-grad': '#a3d2ff', 'green-grad': '#9cefa8', 'yellow-grad': '#fff08a', 'orange-grad': '#ffc794'
};
function frameEndColor(row, light) {
  return (light && LIGHT_FRAME_ENDS[row.rank]) || row.stops[row.stops.length - 1][0];
}

function skillColorVerticalCss(row, light = false) {
  // 単色ランクは完全な単色。背景画像として重ねるため、gradientの形で返す。
  if (row.type === 'solid') {
    const color = light && row.rank === 'white' ? '#94a3b8' : row.color;
    return `linear-gradient(${color},${color})`;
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
  return `linear-gradient(180deg, ${row.stops.map(([color,pos]) => `${pos === 100 ? frameEndColor(row, light) : color} ${pos}%`).join(', ')})`;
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

    const flow = RAINBOW_FLOW[row.rank];
    const flowAnimation = glow => `animation:skill-text-flow ${flow.seconds}s linear infinite` +
      (row.rank === 'sparkle-rainbow' ? `,${glow} var(--skill-sparkle-cycle,1.6s) ease-in-out infinite` : '') + '!important;';
    const flowRule = flow
      ? `${selector},body.light-mode ${selector}{--skill-flow-from:${flow.from};background-size:${flow.size} 100%!important;` +
        `${flowAnimation('skill-sparkle-text-glow')}}` +
        `body.light-mode ${selector}{${flowAnimation('skill-sparkle-text-glow-light')}}`
      : '';

    // 曲別Skillの数字は無地の上に置き、四辺をそのランクの色で囲む。
    // 左右は上から下へのグラデーション。上下は、虹のランクは横向きの虹、それ以外は左右の帯の端と同じ色にする。
    const frame = light => {
      const side = skillColorVerticalCss(row, light);
      const flat = color => `linear-gradient(${color},${color})`;
      const isRainbow = row.type !== 'solid' && row.rank.includes('rainbow');
      const [top, bottom] = isRainbow
        ? Array(2).fill(`linear-gradient(90deg, ${row.stops.map(([color,pos]) => `${color} ${pos}%`).join(', ')})`)
        : row.type === 'solid' ? [side, side]
          : [flat(row.stops[0][0]), flat(frameEndColor(row, light))];
      return `--skill-frame-paint:${side},${side},${top},${bottom};background-image:var(--skill-frame-paint)!important;`;
    };
    const songBoxRule =
      `.skill-box-${row.rank}{${frame(false)}` +
      `background-position:left top,right top,left top,left bottom!important;` +
      `background-size:5px 100%,5px 100%,100% 2px,100% 2px!important;` +
      `background-repeat:no-repeat!important;` +
      `background-color:#101827!important;` +
      `color:#ffffff!important;-webkit-text-fill-color:#ffffff!important;` +
      `font-weight:900!important;` +
      `text-shadow:0 1px 2px rgba(0,0,0,.95)!important;` +
      `border:0!important;box-sizing:border-box!important;}` +
      `body.light-mode .skill-box-${row.rank}{${frame(true)}` +
      `background-color:#fff!important;` +
      `color:#111827!important;-webkit-text-fill-color:#111827!important;` +
      `text-shadow:none!important;}`;

    return textRule + flowRule + songBoxRule;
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
