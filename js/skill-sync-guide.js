export function detectSkillSyncGuideBrowser(navigatorObject = navigator) {
  const ua = String(navigatorObject.userAgent || '');
  const isMobileDevice = /(?:Android|iPhone|iPad|iPod)/.test(ua)
    || navigatorObject.userAgentData?.mobile === true;
  const isChrome = isMobileDevice
    && /(?:Chrome\/|CriOS\/|Chromium\/)/.test(ua)
    && !/(?:EdgA?\/|EdgiOS\/|OPR\/|Opera\/)/.test(ua);
  if (isChrome) return 'chrome';

  const isSafari = /Safari\//.test(ua)
    && !/(?:Chrome\/|CriOS\/|Chromium\/|EdgA?\/|EdgiOS\/|OPR\/|FxiOS\/)/.test(ua);
  return isSafari ? 'safari' : 'other';
}

const icon = path => `<svg class="skill-sync-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
const SHARE_ICON = icon('M12 15V3m0 0L8 7m4-4 4 4M5 11v8h14v-8');
const BOOK_ICON = icon('M3 5.5c3.2-.8 6-.1 9 2.1v11c-3-2.2-5.8-2.9-9-2.1v-11Zm18 0c-3.2-.8-6-.1-9 2.1v11c3-2.2 5.8-2.9 9-2.1v-11Z');

export function getSkillSyncVisualGuideMarkup(browser) {
  const isSafari = browser === 'safari';
  const step = (number, title, body) => `
    <section class="skill-sync-step">
      <span class="skill-sync-step-no">${number}</span>
      <div><strong>${title}</strong>${body}</div>
    </section>`;

  return `
    <div class="skill-sync-browser">${isSafari ? 'Safari' : 'Chrome'}での手順</div>
    ${isSafari ? `
    <details class="skill-sync-video">
      <summary>動画で見る（約58秒）</summary>
      <video controls playsinline preload="none" width="1080" height="1920" aria-label="Safariの同期手順（約58秒）">
        <source src="./assets/videos/safari-sync-guide.mp4" type="video/mp4">
        動画を再生できない場合は、下のリンクからダウンロードしてください。
      </video>
      <a href="./assets/videos/safari-sync-guide.mp4" download="safari-sync-guide.mp4">動画をダウンロード（約24MB）</a>
    </details>` : ''}
    ${step(1, '同期用コードをコピー', `
      <button type="button" class="skill-sync-button" data-sync-guide-action="copy">コードをコピー</button>`)}
    ${step(2, 'このページをブックマーク', isSafari
      ? `<p>共有ボタン ${SHARE_ICON} から「ブックマークに追加」を選びます。</p>`
      : '<p>︙メニューから「☆ ブックマーク」を選びます。</p>')}
    ${step(3, 'ブックマークを編集', `
      <p>名前は「同期用」など、好きな名前にします。</p>
      <p>URLは全部消して、コピーしたコードを貼り付けます。</p>`)}
    ${step(4, '公式サイトで実行', `
      <div class="skill-sync-card-warning">カードが複数ある場合は、参照するカードが合っているか確認してください。</div>
      <button type="button" class="skill-sync-button" data-sync-guide-action="open">GITADORA公式サイトを開く</button>
      ${isSafari
        ? `<p>公式サイトを開いたまま、ブックマーク ${BOOK_ICON} から、作った同期用ブックマークを押します。</p>`
        : '<p>公式サイトを開いたまま、アドレスバーにブックマークの名前を入力して、出てきた候補を選びます。</p>'}`)}`;
}
