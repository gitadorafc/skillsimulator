import { getSkillCanvasPaint } from './skill-colors.js';
import { formatSkillHistoryDate } from './skill-history.js';
import { normalizeSongTitle } from './song-title.js';

/* スキル対象の共有画像。通常の共有と、過去の履歴との比較画像で共用する。 */
export async function renderAdminJacketSkillShareFile({
  instrument, snapshot = null, comparisonBaseline = null, currentTotals,
  currentVersionName = '', username = '', getJacketUrls = () => []
}) {
  const validSnapshot = snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot : null;
  const target = validSnapshot || currentTotals;
  const isComparison = Boolean(comparisonBaseline);
  // Match exact charts first, then match a replaced part within the same
  // song. Consume baseline rows at most once; HOT/OTHER moves are not NEW.
  const songKey = row => normalizeSongTitle(String(row?.title || ''));
  const chartKey = row => `${songKey(row)}\u0000${String(row?.part || '').toUpperCase()}`;
  const oldRows = [...(comparisonBaseline?.hotRows || []), ...(comparisonBaseline?.otherRows || [])];
  const currentRows = [
    ...(target.hotRows || []).slice(0, 25).map(row => ({row, section:'HOT'})),
    ...(target.otherRows || []).slice(0, 25).map(row => ({row, section:'OTHER'}))
  ];
  const consumed = new Set();
  const matches = new Map();
  // Exact matches have priority over cross-part matches, regardless of order.
  currentRows.forEach(({row}) => {
    const oldIndex = oldRows.findIndex((old, i) => !consumed.has(i) && chartKey(old) === chartKey(row));
    if (oldIndex >= 0) { consumed.add(oldIndex); matches.set(row, oldRows[oldIndex]); }
  });
  currentRows.forEach(({row}) => {
    if (matches.has(row)) return;
    const oldIndex = oldRows.findIndex((old, i) => !consumed.has(i) && songKey(old) === songKey(row));
    if (oldIndex >= 0) { consumed.add(oldIndex); matches.set(row, oldRows[oldIndex]); }
  });
  const comparisonRows = isComparison ? currentRows
    .filter(({row}) => {
      const old = matches.get(row);
      return !old || Number(row.skill || 0) - Number(old.skill || 0) >= .005;
    })
    .sort((a, b) => {
      const skillDiff = Number(b.row?.skill || 0) - Number(a.row?.skill || 0);
      if (Math.abs(skillDiff) > .0001) return skillDiff;
      const rateDiff = Number(b.row?.achievement_rate || 0) - Number(a.row?.achievement_rate || 0);
      if (Math.abs(rateDiff) > .0001) return rateDiff;
      return Number(b.row?.level || 0) - Number(a.row?.level || 0);
    }) : [];
  const hotRows = (target.hotRows || []).slice(0, 25);
  const otherRows = (target.otherRows || []).slice(0, 25);
  const comparisonHotRows = comparisonRows.filter(entry => entry.section === 'HOT');
  const comparisonOtherRows = comparisonRows.filter(entry => entry.section === 'OTHER');
  const tableTop = 240;
  const comparisonCardH = 118;
  const comparisonCardGap = 10;
  const comparisonSectionTop = tableTop + 52;
  const comparisonCardsTop = comparisonSectionTop + 46;
  const comparisonVisibleRows = Math.max(comparisonHotRows.length, comparisonOtherRows.length, 1);
  const comparisonCardsBottom = comparisonCardsTop + comparisonVisibleRows * comparisonCardH + Math.max(0, comparisonVisibleRows - 1) * comparisonCardGap;
  const H = isComparison ? Math.max(580, comparisonCardsBottom + 96) : 2180;
  // 横幅は曲カードの中身がちょうど収まる幅。広げると、スマホで見たときに文字が小さくなる。
  const W = isComparison ? 1390 : 1080;
  const rowH = 72;
  // Export at higher pixel density so small jackets, and labels
  // remain sharp when viewing the full saved PNG. Logical layout is unchanged.
  const exportScale = isComparison ? 1.5 : 1.8;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * exportScale);
  canvas.height = Math.round(H * exportScale);
  const ctx = canvas.getContext('2d');
  ctx.scale(exportScale, exportScale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const c = ctx;

  // The same jacket candidates as the site's song cards, with a fallback for records without artwork or cross-origin canvas permissions.
  const titles = [...new Set([...hotRows, ...otherRows]
    .map(row => String(row.title || '')))];
  const jacketMap = new Map();
  await Promise.all(titles.map(async title => {
    for (const url of getJacketUrls(title) || []) {
      try {
        const img = await new Promise((resolve, reject) => {
          const image = new Image();
          image.crossOrigin = 'anonymous';
          const timer = setTimeout(() => { image.src = ''; reject(new Error('jacket timeout')); }, 3500);
          image.onload = () => { clearTimeout(timer); resolve(image); };
          image.onerror = () => { clearTimeout(timer); reject(new Error('jacket unavailable')); };
          image.src = url;
        });
        jacketMap.set(title, img);
        break;
      } catch (_) { /* try the next image or draw the default square */ }
    }
  }));

  // 背景・文字・カードの色と形は、サイトのダークモードにそろえる（css/pages/song-card.css、css/common/layout.css）。
  const FONT = getComputedStyle(document.body).fontFamily || 'sans-serif';
  const setFont = (size, weight = 700) => { c.font = `${weight} ${size}px ${FONT}`; };
  // yは文字の上下の中心。フォントが違っても数字の中心がそろうよう、大文字の高さから位置を決める。
  const drawText = (value, x, y, size, color, { align = 'left', weight = 700, maxWidth } = {}) => {
    setFont(size, weight);
    c.fillStyle = color;
    c.textAlign = align;
    c.textBaseline = 'alphabetic';
    c.fillText(value, x, y + size * .36, maxWidth);
  };
  // 数字は1文字ずつ同じ幅で並べ、行が変わっても小数点の位置をそろえる。
  const digitWidth = () => Math.max(...[...'0123456789'].map(digit => c.measureText(digit).width));
  const numberWidth = (value, size) => {
    setFont(size);
    const cell = digitWidth();
    return [...value].reduce((sum, char) => sum + (/\d/.test(char) ? cell : c.measureText(char).width), 0);
  };
  const drawNumber = (value, x, y, size, color, { align = 'left', glow = '' } = {}) => {
    const width = numberWidth(value, size);
    const cell = digitWidth();
    const start = align === 'right' ? x - width : align === 'center' ? x - width / 2 : x;
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    const eachChar = draw => {
      let cursor = start;
      for (const char of value) {
        const charWidth = /\d/.test(char) ? cell : c.measureText(char).width;
        draw(char, cursor + charWidth / 2, y + size * .36);
        cursor += charWidth;
      }
    };
    if (glow) {
      // iPhoneのSafariでは、グラデーションの文字にshadowBlurを使うと影が下へずれる。
      // 影は使わず、薄い縁取りを太さを変えて重ねて光に見せる。
      c.save();
      c.strokeStyle = glow;
      c.lineJoin = 'round';
      c.globalAlpha = .045;
      for (let step = 1; step <= 9; step++) {
        c.lineWidth = size * .04 * step;
        eachChar((char, x1, y1) => c.strokeText(char, x1, y1));
      }
      c.restore();
    }
    c.fillStyle = color;
    eachChar((char, x1, y1) => c.fillText(char, x1, y1));
    return width;
  };
  const drawSkill = (value, totalValue, x, y, size, align = 'right') => {
    const { fill, glow } = getSkillCanvasPaint(c, totalValue, y, size);
    drawNumber(value.toFixed(2), x, y, size, fill, { align, glow });
  };
  // xは%の右端。
  const drawRate = (row, x, y, size, color) => {
    setFont(size * .72, 600);
    const numberRight = x - c.measureText('%').width - 2;
    drawNumber(Number(row.achievement_rate || 0).toFixed(2), numberRight, y, size, color, { align: 'right' });
    c.save();
    c.globalAlpha = .75;
    drawText('%', x, y + size * .1, size * .72, color, { align: 'right', weight: 600 });
    c.restore();
  };
  const fitText = (value, maxWidth, size) => {
    setFont(size);
    const source = String(value || '');
    if (c.measureText(source).width <= maxWidth) return source;
    const chars = [...source];
    while (chars.length > 1 && c.measureText(chars.join('') + '…').width > maxWidth) chars.pop();
    return chars.join('') + '…';
  };
  // 長い曲名は、まず文字を小さくして収め、それでも入らないときだけ末尾を省く。
  const drawTitle = (value, x, y, maxWidth, size) => {
    setFont(size);
    const width = c.measureText(String(value || '')).width;
    const fitted = Math.max(size * .78, Math.min(size, size * maxWidth / width));
    drawText(fitText(value, maxWidth, fitted), x, y, fitted, '#ddd6fe');
  };
  const drawBox = (left, top, width, height, radius, bg, border = '', lineWidth = 1.5) => {
    c.beginPath();
    c.roundRect(left, top, width, height, radius);
    c.fillStyle = bg;
    c.fill();
    if (!border) return;
    const inset = lineWidth / 2;
    c.beginPath();
    c.roundRect(left + inset, top + inset, width - lineWidth, height - lineWidth, radius);
    c.strokeStyle = border;
    c.lineWidth = lineWidth;
    c.stroke();
  };

  // フルコンボの印。サイトと同じく、FCは銀、EXCは金（css/common/controls.cssのclear-line）。
  const getClearType = row => Number(row.achievement_rate || 0) >= 99.999 ? 'EXC'
    : ['FC', 'EXC'].find(type => type === String(row.fc || '').toUpperCase()) || '';
  const clearMetals = {
    FC: [[0,'#8d99a8'],[.22,'#f7fafc'],[.45,'#a3aebb'],[.62,'#eef2f6'],[.85,'#7c8897'],[1,'#c9d1da']],
    EXC: [[0,'#b57a08'],[.22,'#fff1a8'],[.45,'#e0a21a'],[.62,'#ffe680'],[.85,'#a86c00'],[1,'#f2c33c']]
  };
  const clearShine = [[0,'#0003'],[.35,'#fff6'],[.6,'#0000'],[1,'#0004']];
  const gradientPaint = (stops, x1, y1, x2, y2) => {
    const gradient = c.createLinearGradient(x1, y1, x2, y2);
    stops.forEach(stop => gradient.addColorStop(...stop));
    return gradient;
  };
  const drawCard = (row, left, top, width, height) => {
    drawBox(left, top, width, height, 10, '#121d31', '#24324a');
    const type = getClearType(row);
    if (!type) return;
    const lineWidth = 7;
    c.save();
    c.beginPath();
    c.roundRect(left, top, width, height, 10);
    c.clip();
    for (const x of [left, left + width - lineWidth]) {
      c.fillStyle = gradientPaint(clearMetals[type], 0, top, 0, top + height);
      c.fillRect(x, top, lineWidth, height);
      c.fillStyle = gradientPaint(clearShine, x, 0, x + lineWidth, 0);
      c.fillRect(x, top, lineWidth, height);
    }
    c.restore();
  };

  const partColors = {
    'MAS-G': '#c51edd', 'MAS-B': '#9333ea', 'MAS-D': '#c51edd',
    'EXT-G': '#ef4444', 'EXT-B': '#c0264d', 'EXT-D': '#ef4444',
    'ADV-G': '#facc15', 'ADV-B': '#b7ac12', 'ADV-D': '#facc15',
    'BSC-G': '#3b82f6', 'BSC-B': '#4f46e5', 'BSC-D': '#3b82f6'
  };
  const getPart = row => {
    const part = String(row.part || '').toUpperCase();
    return { part, bg: partColors[part] || '#64748b', fg: part.startsWith('ADV') ? '#111827' : '#ffffff' };
  };
  // ジャケットと、その右に続く難易度。戻り値は難易度の右端。
  const drawArtAndChart = (row, left, top, size, chartWidth) => {
    c.save();
    c.beginPath();
    c.roundRect(left, top, size + chartWidth, size, 7);
    c.clip();
    c.fillStyle = '#0b2d49';
    c.fillRect(left, top, size, size);
    const img = jacketMap.get(String(row.title || ''));
    if (img) {
      const iw = img.naturalWidth || img.width;
      const ih = img.naturalHeight || img.height;
      const source = Math.min(iw, ih);
      c.drawImage(img, (iw - source) / 2, (ih - source) / 2, source, source, left, top, size, size);
    } else {
      drawText('♫', left + size / 2, top + size / 2, size * .55, '#4c88ad', { align: 'center', weight: 400 });
    }
    const { part, bg, fg } = getPart(row);
    c.fillStyle = bg;
    c.fillRect(left + size, top, chartWidth, size);
    c.restore();
    const centerX = left + size + chartWidth / 2;
    drawText(part, centerX, top + size / 2 - chartWidth * .18, chartWidth * .235, fg, { align: 'center' });
    drawNumber(Number(row.level || 0).toFixed(2), centerX, top + size / 2 + chartWidth * .17, chartWidth * .3, fg, { align: 'center' });
    return left + size + chartWidth;
  };
  // オプションの色はcss/pages/song-detail.cssの--admin-optionと同じ。
  const optionColors = {
    RAN: ['#86efac', 'transparent', '#15803d'],
    'RAN+': ['#67e8f9', 'rgba(8,81,103,.24)', '#0369a1'],
    SRA: ['#fdba74', 'transparent', '#c2410c'],
    'SRA+': ['#fecdd3', 'rgba(136,19,55,.22)', '#be123c'],
    BASS_MIRROR: ['#c4b5fd', 'rgba(76,29,149,.28)', '#7c3aed']
  };
  const drawOption = (row, left, centerY, width, height) => {
    const option = String(row.play_option || 'NORMAL').toUpperCase();
    const colors = optionColors[option];
    if (!colors || (String(row.part || '').endsWith('-D') && option !== 'BASS_MIRROR')) return;
    const [fg, bg, border] = colors;
    drawBox(left, centerY - height / 2, width, height, 4, bg, border);
    drawText(option === 'BASS_MIRROR' ? 'B-MIR' : option, left + width / 2, centerY, height * .58, fg, { align: 'center' });
  };
  const drawSectionHeading = (section, label, left, top, width, height) => {
    const [bg, fg, border] = section === 'HOT'
      ? ['#450a0a', '#fecaca', '#991b1b'] : ['#173447', '#b6ebf5', '#367e9d'];
    drawBox(left, top, width, height, 6, bg, border);
    c.save();
    c.beginPath();
    c.roundRect(left, top, width, height, 6);
    c.clip();
    c.fillStyle = border;
    c.fillRect(left, top, 6, height);
    c.restore();
    drawText(label, left + 20, top + height / 2, 21, fg);
  };

  const margin = 30;
  const right = W - margin;
  const total = Number(target.total || 0);
  c.fillStyle = '#0b1220';
  c.fillRect(0, 0, W, H);

  // 上段: 機種・バージョン・ユーザー名。機種の色はサイトの切り替えボタンと同じ。
  const isGuitar = instrument === 'GF';
  drawBox(margin, 40, 84, 60, 12, isGuitar ? '#d92a60' : '#2b821c');
  drawText(instrument, margin + 42, 70, 30, '#ffffff', { align: 'center' });
  const headline = isGuitar ? 'GITADORA GuitarFreaks' : 'GITADORA DrumMania';
  drawText(headline, margin + 102, 56, 28, '#f8fafc');
  drawText(validSnapshot?.versionName || currentVersionName, margin + 102, 87, 21, '#94a3b8');
  setFont(28);
  const nameWidth = right - (margin + 102 + c.measureText(headline).width + 40);
  const name = String(validSnapshot?.username || username || 'USER').trim() || 'USER';
  drawText(fitText(name, nameWidth, 38), right, 70, 38, '#f8fafc', { align: 'right' });

  // 下段: サイト上部と同じTOTAL / HOT / OTHER。比較画像では右に前回との比較を置く。
  const summaryTop = 120;
  const summaryH = 98;
  let summaryRight = right;
  if (isComparison) {
    const formatDate = value => formatSkillHistoryDate(value || new Date().toISOString());
    const base = Number(comparisonBaseline.total || 0);
    const change = total - base;
    const lines = [
      ['現在', formatDate(validSnapshot?.savedAt), total],
      ['前回', formatDate(comparisonBaseline.savedAt), base]
    ];
    const changeText = `${change > 0 ? '+' : ''}${change.toFixed(2)}`;
    const size = 20;
    const labelW = 40;
    const dateW = Math.max(...lines.map(([, date]) => numberWidth(date, size)));
    const skillW = Math.max(...lines.map(([, , value]) => numberWidth(value.toFixed(2), size)));
    const changeW = Math.max(numberWidth(changeText, size), 60);
    const infoGap = 22;
    const infoW = 36 + labelW + dateW + skillW + changeW + infoGap * 3;
    const infoX = right - infoW;
    const dateX = infoX + 18 + labelW + infoGap;
    const skillRight = dateX + dateW + infoGap + skillW;
    const changeRight = right - 18;
    drawBox(infoX, summaryTop, infoW, summaryH, 10, '#0f172a', '#334155');
    drawText('日時', dateX, summaryTop + 20, 17, '#94a3b8');
    drawText('スキル', skillRight, summaryTop + 20, 17, '#94a3b8', { align: 'right' });
    drawText('上昇値', changeRight, summaryTop + 20, 17, '#94a3b8', { align: 'right' });
    lines.forEach(([label, date, value], index) => {
      const y = summaryTop + 48 + index * 30;
      drawText(label, infoX + 18, y, size, index ? '#94a3b8' : '#f8fafc');
      drawNumber(date, dateX, y, size, index ? '#94a3b8' : '#f8fafc');
      drawSkill(value, value, skillRight, y, size);
    });
    drawNumber(changeText, changeRight, summaryTop + 48, size, change >= 0 ? '#60a5fa' : '#fca5a5', { align: 'right' });
    summaryRight = infoX - 18;
  }
  const summaryW = summaryRight - margin;
  drawBox(margin, summaryTop, summaryW, summaryH, 10, '#0f172a', '#334155');
  // サイトと同じく、HOTとOTHERもTOTALのスキルカラーで出す。
  [['TOTAL', total], ['HOT', Number(target.hot || 0)], ['OTHER', Number(target.other || 0)]]
    .forEach(([label, value], index) => {
      const cellW = summaryW / 3;
      const centerX = margin + cellW * (index + .5);
      if (index) {
        c.fillStyle = '#334155';
        c.fillRect(margin + cellW * index, summaryTop, 1.5, summaryH);
      }
      drawText(label, centerX, summaryTop + 25, 20, '#e2e8f0', { align: 'center' });
      drawSkill(value, total, centerX, summaryTop + 65, 42, 'center');
    });

  const columnGap = 14;
  const columnW = (W - margin * 2 - columnGap) / 2;
  const otherLeft = margin + columnW + columnGap;
  const textColor = '#edf8ff';

  // 曲カード。横並びオフのスマホと同じ並べ方（上に曲名、下にオプション・達成率・スキル値）。
  const drawTable = (section, rows, left) => {
    drawSectionHeading(section, `${section} Top25`, left, tableTop, columnW, 42);
    rows.forEach((row, index) => {
      const top = tableTop + 50 + index * rowH;
      const cardH = rowH - 6;
      drawCard(row, left, top, columnW, cardH);
      const contentX = drawArtAndChart(row, left + 15, top + 7, cardH - 14, 60) + 13;
      const skillRight = left + columnW - 18;
      const skill = Number(row.skill || 0);
      const skillSize = 25;
      const lineY = top + 46;
      drawTitle(row.title, contentX, top + 20, skillRight - contentX, 20);
      drawOption(row, contentX, lineY, 54, 23);
      drawRate(row, skillRight - numberWidth('200.00', skillSize) - 16, lineY, 19, textColor);
      drawSkill(skill, skill * 50, skillRight, lineY, skillSize);
    });
  };

  // 比較画像の曲カード。難易度は現在のもので、前回と違うときだけ前回の行の右端に前回の難易度を出す。
  const drawComparisonColumn = (section, rows, left) => {
    drawSectionHeading(section, section, left, comparisonSectionTop, columnW, 36);
    rows.forEach(({ row }, index) => {
      const top = comparisonCardsTop + index * (comparisonCardH + comparisonCardGap);
      drawCard(row, left, top, columnW, comparisonCardH);
      const contentX = drawArtAndChart(row, left + 16, top + 16, comparisonCardH - 32, 70) + 14;
      const cardRight = left + columnW - 18;
      drawTitle(row.title, contentX, top + 25, cardRight - contentX, 22);
      const size = 19;
      const skillSize = 22;
      const optionX = contentX + 48;
      const clearCenter = optionX + 56 + 26;
      const rateRight = clearCenter + 24 + numberWidth('100.00', size) + 18;
      const skillRight = rateRight + 14 + numberWidth('200.00', skillSize);
      const lastX = skillRight + 14;
      const lastW = cardRight - lastX;
      const previous = matches.get(row) || null;
      const drawLine = (entry, label, y, color) => {
        drawText(label, contentX, y, 18, color);
        if (!entry) {
          drawText('—', optionX, y, size, color);
          return;
        }
        drawRate(entry, rateRight, y, size, color);
        // 現在と前回で違うことがあるため、両端の線とは別に行ごとの文字でも出す。
        const clearType = getClearType(entry);
        if (clearType) {
          drawText(clearType, clearCenter, y, 17,
            gradientPaint(clearMetals[clearType], 0, y - 9, 0, y + 9), { align: 'center' });
        }
        drawOption(entry, optionX, y, 56, 23);
        const skill = Number(entry.skill || 0);
        drawSkill(skill, skill * 50, skillRight, y, skillSize);
      };
      drawLine(row, '現在', top + 60, textColor);
      drawLine(previous, '前回', top + 90, '#94a3b8');
      if (!previous) {
        drawText('NEW', cardRight, top + 60, 18, '#fdba74', { align: 'right' });
        return;
      }
      const delta = Number(row.skill || 0) - Number(previous.skill || 0);
      drawNumber(`${delta > 0 ? '+' : ''}${delta.toFixed(2)}`, cardRight, top + 60, 18,
        delta >= 0 ? '#60a5fa' : '#fca5a5', { align: 'right' });
      const before = getPart(previous);
      const levelText = Number(previous.level || 0).toFixed(2);
      if (before.part !== getPart(row).part || levelText !== Number(row.level || 0).toFixed(2)) {
        const pillW = Math.min(lastW, 84);
        drawBox(cardRight - pillW, top + 79, pillW, 22, 4, before.bg);
        drawText(`${before.part} ${levelText}`, cardRight - pillW / 2, top + 90, 12.5, before.fg,
          { align: 'center', maxWidth: pillW - 8 });
      }
    });
  };

  if (isComparison) {
    drawBox(margin, tableTop, W - margin * 2, 44, 6, '#1f2937', '#334155');
    drawText(`スキル更新曲  ${comparisonRows.length}曲`, margin + 20, tableTop + 22, 22, '#f8fafc');
    drawComparisonColumn('HOT', comparisonHotRows, margin);
    drawComparisonColumn('OTHER', comparisonOtherRows, otherLeft);
    if (!comparisonRows.length) {
      drawText('スキル値が上昇した曲・新規対象入りした曲はありません', W / 2, comparisonCardsTop + 50, 23, '#cbd5e1', { align: 'center' });
    }
  } else {
    drawTable('HOT', hotRows, margin);
    drawTable('OTHER', otherRows, otherLeft);
  }
  drawText('GITADORA Skill Simulator', margin, H - 46, 22, '#94a3b8');
  drawText(new Date(validSnapshot?.savedAt || Date.now()).toLocaleDateString('ja-JP'), right, H - 46, 22, '#94a3b8', { align: 'right' });

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(result => result ? resolve(result) : reject(new Error('共有画像の生成に失敗しました。')), 'image/png');
  });
  return new File([blob], `GITADORA_${instrument}_skill.png`, {type:'image/png'});
}
