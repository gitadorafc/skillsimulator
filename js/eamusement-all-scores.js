(async () => {
  'use strict';

  const RUNNING_KEY = '__gitadoraAllScoreSyncRunning';
  const ORIGIN = 'https://p.eagate.573.jp';
  const APP_ORIGIN = 'https://gitadorafc.github.io';
  const PROGRESS_ID = '__gitadoraAllScoreSyncProgress';
  // MAX_REQUESTS: 公式サイトの曲のページを同時に読む数の上限。負担をかけないよう、これ以上増やさない。
  const CONFIG = {
    MAX_REQUESTS: 16, MAX_SONGS: 10, RETRY_COUNT: 4, RETRY_WAIT_MS: 500, REQUEST_TIMEOUT_MS: 30000,
    BUSY_WAIT_MS: 1500, RECOVERY_SONGS: 5, MAX_OFFLINE_SONGS: 10, MAX_FAILED_RETRIES: 5, SEND_CHUNK_SIZE: 50
  };
  const DIFF_MAP = { BASIC:'BSC', ADVANCED:'ADV', EXTREME:'EXT', MASTER:'MAS' };
  const DIFF_RANK = { BSC:1, ADV:2, EXT:3, MAS:4 };

  if (window[RUNNING_KEY]) {
    document.getElementById(PROGRESS_ID)?.scrollIntoView({ block:'center' });
    return;
  }

  const slug = location.pathname.match(/\/game\/gfdm\/([^/]+)\//)?.[1] || '';
  if (location.origin !== ORIGIN || !/^gitadora_/i.test(slug)) {
    alert('GITADORAの公式ページで実行してください。');
    return;
  }

  function readLaunchPayload() {
    const direct = window.__GITADORA_OFFICIAL_SYNC_LAUNCH__;
    if (direct?.syncId) return direct;
    if (!location.hash.startsWith('#gitadora-all-score-sync=')) return null;
    try {
      return JSON.parse(decodeURIComponent(location.hash.slice('#gitadora-all-score-sync='.length)));
    } catch (_) {
      return null;
    }
  }

  const launch = readLaunchPayload();
  const targetWindow = launch?.targetWindow || window.opener;
  const instruments = Array.isArray(launch?.instruments)
    ? launch.instruments.filter(value => value === 'GF' || value === 'DM')
    : ['GF','DM'];
  if (!launch?.syncId || !['highest','all','range'].includes(launch?.mode) || launch?.slug !== slug || !targetWindow || !instruments.length) {
    alert('Skill Simulatorの「公式サイト同期」から実行してください。');
    return;
  }
  if (launch.mode === 'range') {
    const validateRange = (minValue, maxValue) => {
      const min = Number(minValue);
      const max = Number(maxValue);
      return Number.isFinite(min) && Number.isFinite(max) && min > 0 && max > 0 && min <= max;
    };
    if (instruments.includes('GF') && !validateRange(launch.gfMinLevel, launch.gfMaxLevel)) {
      alert('GFの難易度幅の指定が正しくありません。');
      return;
    }
    if (instruments.includes('DM') && !validateRange(launch.dmMinLevel, launch.dmMaxLevel)) {
      alert('DMの難易度幅の指定が正しくありません。');
      return;
    }
  }

  window[RUNNING_KEY] = true;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  let totalSongs = 0;
  let totalRecords = 0;
  let failedSongs = 0;
  let seq = 0;
  const processedTitles = new Set();
  function ensureProgressUi() {
    let root = document.getElementById(PROGRESS_ID);
    if (root) return root;
    const style = document.createElement('style');
    style.textContent = `
      #${PROGRESS_ID}{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:rgba(2,6,23,.62);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Yu Gothic",Meiryo,sans-serif;color:#f8fafc}
      #${PROGRESS_ID} .gas-card{width:min(92vw,500px);border:2px solid #3b82f6;border-radius:18px;background:#0f172a;box-shadow:0 24px 80px rgba(0,0,0,.45);overflow:hidden}
      #${PROGRESS_ID} .gas-head{padding:18px 20px 10px;font-size:21px;font-weight:800}
      #${PROGRESS_ID} .gas-body{padding:0 20px 20px}
      #${PROGRESS_ID} .gas-status{font-size:14px;line-height:1.6;color:#e2e8f0;min-height:45px}
      #${PROGRESS_ID} .gas-meta{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin:12px 0;color:#94a3b8;font-size:11px}
      #${PROGRESS_ID} .gas-meta strong{display:block;color:#f8fafc;font-size:15px;margin-top:2px}
      #${PROGRESS_ID} .gas-bar{height:12px;border-radius:999px;background:#334155;overflow:hidden}
      #${PROGRESS_ID} .gas-fill{width:0%;height:100%;background:#3b82f6;transition:width .18s ease}
      #${PROGRESS_ID} .gas-percent{text-align:right;margin-top:7px;color:#cbd5e1;font-size:13px;font-weight:700}
      #${PROGRESS_ID} .gas-note{margin-top:12px;color:#94a3b8;font-size:11px;line-height:1.5}
      #${PROGRESS_ID} .gas-actions{display:none;justify-content:flex-end;margin-top:14px}
      #${PROGRESS_ID} .gas-close{min-width:96px;height:36px;padding:0 18px;border:1px solid #64748b;border-radius:10px;background:#1e293b;color:#fff;font:inherit;font-weight:800;cursor:pointer}
      #${PROGRESS_ID} .gas-close:active{transform:translateY(1px)}
      #${PROGRESS_ID} .gas-error{color:#fecaca}
      #${PROGRESS_ID} .gas-done{color:#bbf7d0}
    `;
    document.head.appendChild(style);
    root = document.createElement('div');
    root.id = PROGRESS_ID;
    root.innerHTML = `
      <div class="gas-card" role="status" aria-live="polite">
        <div class="gas-head">${launch.mode === 'all' ? '全曲同期（全パート）' : launch.mode === 'range' ? '全曲同期（難易度幅指定）' : '全曲同期（最高難易度）'}</div>
        <div class="gas-body">
          <div class="gas-status">準備中...</div>
          <div class="gas-meta">
            <div>カテゴリ<strong class="gas-cat">-</strong></div>
            <div>確認曲数<strong class="gas-song">0曲</strong></div>
            <div>取得件数<strong class="gas-count">0件</strong></div>
          </div>
          <div class="gas-bar"><div class="gas-fill"></div></div>
          <div class="gas-percent">0%</div>
          <div class="gas-note">公式サイトから達成率を取得し、Skill Simulatorへ順次登録しています。この画面を閉じずにお待ちください。</div>
          <div class="gas-actions"><button type="button" class="gas-close">閉じる</button></div>
        </div>
      </div>`;
    root.querySelector('.gas-close').addEventListener('click', () => root.remove());
    document.body.appendChild(root);
    return root;
  }

  function updateProgress({ status, catText, percent, state } = {}) {
    const root = ensureProgressUi();
    const statusEl = root.querySelector('.gas-status');
    if (status != null) statusEl.textContent = status;
    statusEl.classList.toggle('gas-error', state === 'error');
    statusEl.classList.toggle('gas-done', state === 'done');
    if (catText != null) root.querySelector('.gas-cat').textContent = catText;
    root.querySelector('.gas-song').textContent = `${totalSongs}曲`;
    root.querySelector('.gas-count').textContent = `${totalRecords}件`;
    if (percent != null) {
      const value = Math.max(0, Math.min(100, Number(percent) || 0));
      root.querySelector('.gas-fill').style.width = `${value}%`;
      root.querySelector('.gas-percent').textContent = `${Math.floor(value)}%`;
    }
    const actionsEl = root.querySelector('.gas-actions');
    if (actionsEl) actionsEl.style.display = (state === 'done' || state === 'error') ? 'flex' : 'none';
  }

  function toDocument(html) { return new DOMParser().parseFromString(html, 'text/html'); }
  function isOfficialErrorPage(doc) {
    const text = String(doc?.body?.innerText || '').replace(/\s+/g, ' ');
    return /エラーが発生しました|時間をおいてもう一度お試しください/.test(text);
  }
  function getTitle(doc) {
    for (const selector of ['.live_title','.music_title','.music_name','.title_name']) {
      const value = String(doc.querySelector(selector)?.textContent || '').trim();
      if (value) return value;
    }
    return null;
  }
  function getDifficulty(table, type) {
    for (const selector of [`.diff_${type} .diff_area`,`.diff_${type.toLowerCase()} .diff_area`,`[class*="diff_${type}"] .diff_area`,`[class*="diff_${type.toLowerCase()}"] .diff_area`]) {
      const value = String(table.querySelector(selector)?.textContent || '').trim();
      if (/^\d+\.\d{2}$/.test(value)) return Number(value);
    }
    return null;
  }
  function getAchievement(table) {
    for (const row of table.querySelectorAll('tr')) {
      const cells = [...row.querySelectorAll('th,td')];
      if (!cells.length) continue;
      const label = String(cells[0]?.textContent || '').replace(/\s+/g,'').trim();
      if (!label.includes('達成率')) continue;
      const valueText = cells.slice(1).map(cell => cell.textContent || '').join(' ');
      // 公式サイトでは達成率100.00%を「MAX」と表記する曲がある。
      if (valueText.trim().toUpperCase() === 'MAX') return 100;
      const match = valueText.match(/(\d{1,3}(?:\.\d+)?)\s*%/);
      if (!match) return null;
      const value = Number(match[1]);
      return Number.isFinite(value) && value >= 0 && value <= 100 ? Number(value.toFixed(2)) : null;
    }
    const text = String(table.textContent || '').replace(/\s+/g,' ');
    if (/達成率\s*MAX(?=\s|$)/i.test(text)) return 100;
    const fallback = text.match(/達成率\s*(\d{1,3}(?:\.\d+)?)\s*%/);
    if (!fallback) return null;
    const value = Number(fallback[1]);
    return Number.isFinite(value) && value >= 0 && value <= 100 ? Number(value.toFixed(2)) : null;
  }

  function playedChartsGF(doc) {
    const rows = [];
    let part = null;
    for (const el of doc.querySelectorAll('.md_part_GUITAR,.md_part_BASS,table.md.music_detail')) {
      if (el.classList.contains('md_part_GUITAR')) { part = 'G'; continue; }
      if (el.classList.contains('md_part_BASS')) { part = 'B'; continue; }
      if (el.tagName !== 'TABLE' || !part) continue;
      const rate = getAchievement(el);
      if (rate == null) continue;
      for (const type of ['BASIC','ADVANCED','EXTREME','MASTER']) {
        const level = getDifficulty(el, type);
        if (level == null) continue;
        rows.push({ part:`${DIFF_MAP[type]}-${part}`, level, rate, instrument:'GF' });
      }
    }
    return rows;
  }

  function playedChartsDM(doc) {
    const rows = [];
    for (const table of doc.querySelectorAll('table.md.music_detail')) {
      const rate = getAchievement(table);
      if (rate == null) continue;
      for (const type of ['BASIC','ADVANCED','EXTREME','MASTER']) {
        const level = getDifficulty(table, type);
        if (level == null) continue;
        rows.push({ part:`${DIFF_MAP[type]}-D`, level, rate, instrument:'DM' });
      }
    }
    return rows;
  }

  function chooseHighest(rows, instrument) {
    const candidates = rows.filter(row => row.instrument === instrument);
    if (!candidates.length) return [];
    candidates.sort((a,b) =>
      b.level - a.level ||
      (DIFF_RANK[b.part.split('-')[0]] || 0) - (DIFF_RANK[a.part.split('-')[0]] || 0) ||
      a.part.localeCompare(b.part)
    );
    return [candidates[0]];
  }

  function getCategoryContext(doc = document, sourceUrl = location.href) {
    let select = null;
    for (const selector of ['select[name="cat"]','#cat','select.music_category']) {
      select = doc.querySelector(selector);
      if (select) break;
    }
    if (!select) return null;
    const form = select.closest('form');
    const options = [...select.options].map(option => ({ value:String(option.value ?? ''), label:String(option.textContent || '').trim() }))
      .filter(option => option.value !== '' && option.label !== '' && !/曲名カテゴリ.*選択|選択.*曲名カテゴリ/.test(option.label));
    return {
      selectName:select.name || 'cat',
      // action省略時はフォームが属する文書自身へ送信する。
      formAction:form?.getAttribute('action') || sourceUrl,
      sourceUrl,
      formMethod:String(form?.method || 'get').toLowerCase(), form, options
    };
  }
  function collectFormParams(form, selectedName, selectedValue) {
    const params = new URLSearchParams();
    if (form) {
      for (const el of form.elements || []) {
        if (!el?.name || el.disabled) continue;
        const type = String(el.type || '').toLowerCase();
        if ((type === 'checkbox' || type === 'radio') && !el.checked) continue;
        if (el.name === selectedName || ['submit','button','image','file'].includes(type)) continue;
        params.append(el.name, el.value ?? '');
      }
    }
    params.set(selectedName, selectedValue);
    return params;
  }
  // 公式サイトが混雑（429 / 503）を返したら、全体を少し休ませ、同時に確認する曲数も半分にする。
  // 読み込めるようになったら、RECOVERY_SONGS曲ごとに1曲ずつ元へ戻す。
  const maxSongs = Math.min(CONFIG.MAX_SONGS, Math.floor(CONFIG.MAX_REQUESTS / instruments.length));
  let songLimit = maxSongs;
  let songsSinceBusy = 0;
  let pausedUntil = 0;
  function slowDown() {
    if (Date.now() < pausedUntil) return;
    pausedUntil = Date.now() + CONFIG.BUSY_WAIT_MS;
    songLimit = Math.max(2, Math.floor(songLimit / 2));
    songsSinceBusy = 0;
  }
  function speedUp() {
    if (songLimit < maxSongs && ++songsSinceBusy % CONFIG.RECOVERY_SONGS === 0) songLimit++;
  }

  async function fetchText(url, init) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CONFIG.REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(url, { credentials:'include', cache:'no-store', redirect:'follow', ...init, signal:controller.signal });
      return { response, html:response.ok ? await response.text() : '' };
    } catch (error) {
      // 通信断と時間切れは、ブラウザごとに文言が違うのでここで再試行の対象にする。
      const failure = new Error(controller.signal.aborted ? '通信が時間切れになりました' : '通信できませんでした', { cause:error });
      failure.retryable = true;
      failure.offline = true;
      throw failure;
    } finally {
      clearTimeout(timer);
    }
  }

  // 通信断・429・サーバー側一時エラーだけ再試行する。
  // 認証切れなどをリトライで隠さないようHTTP状態も確認する。
  async function fetchOfficialPage(url, init = {}, label = '', attempts = CONFIG.RETRY_COUNT) {
    let lastError;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      while (Date.now() < pausedUntil) await sleep(pausedUntil - Date.now());
      try {
        const { response, html } = await fetchText(url, init);
        if (/\/gate\/p\/login|login\.html/i.test(response.url)) {
          const error = new Error('公式サイトからログアウトされています。再ログインしてください。');
          error.loggedOut = true;
          throw error;
        }
        if (!response.ok) {
          if (response.status === 429 || response.status === 503) slowDown();
          const error = new Error(`HTTP ${response.status}`);
          error.retryable = [408,429,500,502,503,504].includes(response.status);
          throw error;
        }
        const doc = toDocument(html);
        if (isOfficialErrorPage(doc)) {
          const error = new Error('公式サイトが一時的なエラーを返しました');
          error.retryable = true;
          throw error;
        }
        return { doc, responseUrl:response.url || url };
      } catch (error) {
        lastError = error;
        if (!error.retryable || attempt === attempts) break;
        if (label) updateProgress({ status:`${label}の通信を再試行中...（${attempt}/${attempts-1}回）` });
        // 同時に失敗した通信が、同時にやり直さないよう少しずらす。
        await sleep(CONFIG.RETRY_WAIT_MS * attempt * (1 + Math.random() / 2));
      }
    }
    if (!label || lastError.loggedOut) throw lastError;
    throw new Error(`${label}の取得に失敗しました: ${lastError.message}`, { cause:lastError });
  }

  async function fetchCategoryDocument(context, option) {
    const actionUrl = new URL(context.formAction, context.sourceUrl);
    if (actionUrl.origin !== ORIGIN) throw new Error('カテゴリの送信先が公式サイト以外です。同期を中止しました。');
    const params = collectFormParams(context.form, context.selectName, option.value);
    let fetchUrl = actionUrl.href;
    const init = { method:context.formMethod === 'post' ? 'POST' : 'GET' };
    if (init.method === 'POST') {
      init.headers = { 'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8' };
      init.body = params.toString();
    } else {
      for (const [key,value] of params) actionUrl.searchParams.set(key,value);
      fetchUrl = actionUrl.href;
    }
    try {
      return await fetchOfficialPage(fetchUrl, init, `カテゴリ「${option.label}」`);
    } catch (error) {
      // 認証情報を含み得るクエリ文字列・フォーム値は記録しない。
      if (/HTTP 404/.test(String(error?.message || ''))) {
        throw new Error(`${error.message}（送信方式: ${init.method} / 送信先: ${actionUrl.pathname}）`);
      }
      throw error;
    }
  }
  function extractDetailUrls(doc, baseUrl) {
    const seen = new Set();
    const urls = [];
    for (const anchor of doc.querySelectorAll('a[href*="music_detail.html"]')) {
      const href = anchor.getAttribute('href');
      if (!href) continue;
      const url = new URL(href, baseUrl);
      if (seen.has(url.href)) continue;
      seen.add(url.href);
      urls.push({url, label:String(anchor.textContent || '').replace(/\s+/g, ' ').trim().slice(0,180)});
    }
    return urls;
  }
  function makeDmUrl(gfUrl) { const u = new URL(gfUrl.href); u.searchParams.set('gtype','dm'); return u; }
  // 難易度の選び方（最高難易度・全パート・難易度幅）に合う譜面だけを残す。
  function selectRows(rows) {
    if (launch.mode === 'highest') return [...chooseHighest(rows,'GF'), ...chooseHighest(rows,'DM')];
    if (launch.mode !== 'range') return rows;
    const ranges = {
      GF:[Number(launch.gfMinLevel), Number(launch.gfMaxLevel)],
      DM:[Number(launch.dmMinLevel), Number(launch.dmMaxLevel)]
    };
    return rows.filter(row => row.level >= ranges[row.instrument][0] && row.level <= ranges[row.instrument][1]);
  }

  // 1曲分のページを読む。failedには読み込めなかった機種を入れ、あとでその機種だけやり直す。
  async function fetchSong(gfUrl, targets = instruments, attempts = CONFIG.RETRY_COUNT) {
    const pages = await Promise.all(targets.map(async instrument => {
      const url = instrument === 'DM' ? makeDmUrl(gfUrl) : gfUrl;
      try {
        return { instrument, doc:(await fetchOfficialPage(url.href, {}, '', attempts)).doc };
      } catch (error) {
        // ログアウトは何曲続けても直らないので、同期全体を止める。
        if (error.loggedOut) throw error;
        return { instrument, error };
      }
    }));
    const loaded = pages.filter(page => page.doc);
    const title = loaded.length ? getTitle(loaded[0].doc) : null;
    const rows = title
      ? selectRows(loaded.flatMap(page => page.instrument === 'DM' ? playedChartsDM(page.doc) : playedChartsGF(page.doc)))
      : [];
    return {
      title,
      records:rows.map(row => ({ title, part:row.part, rate:row.rate, level:row.level, category:'OTHER' })),
      failed:pages.filter(page => page.error).map(page => page.instrument),
      offline:pages.every(page => page.error?.offline),
      reason:pages.find(page => page.error)?.error.message || ''
    };
  }

  function waitForAck(currentSeq, timeoutMs = 60000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { cleanup(); reject(new Error('応答待ちタイムアウト')); }, timeoutMs);
      function cleanup() { clearTimeout(timer); window.removeEventListener('message', onMessage); }
      function onMessage(event) {
        if (event.origin !== APP_ORIGIN || event.source !== targetWindow) return;
        const data = event.data || {};
        if (data.type !== 'GITADORA_ALL_SCORE_SYNC_ACK' || data.syncId !== launch.syncId || data.seq !== currentSeq) return;
        cleanup();
        if (data.error) reject(new Error(data.error)); else resolve(data.result || null);
      }
      window.addEventListener('message', onMessage);
    });
  }
  async function sendChunk(records) {
    if (!records.length) return;
    const currentSeq = ++seq;
    const payload = { type:'GITADORA_ALL_SCORE_SYNC_CHUNK', syncId:launch.syncId, seq:currentSeq, slug, mode:launch.mode, instruments, records };
    for (let attempt=1; attempt<=3; attempt++) {
      if (targetWindow.closed) throw new Error('Skill Simulatorの同期先タブが閉じられました。');
      // 再送でも同じsyncId/seqを送る。受信側は保存済み結果を再応答する。
      const response = waitForAck(currentSeq);
      targetWindow.postMessage(payload, APP_ORIGIN);
      try {
        await response;
        return;
      } catch (error) {
        if (error?.message !== '応答待ちタイムアウト') throw error;
        if (attempt === 3) throw new Error(`Skill Simulatorから保存結果の応答がありません（送信 ${currentSeq}、3回確認）。同期先タブを確認してください。`);
        updateProgress({ status:`Skill Simulatorの応答を再確認しています…（送信 ${currentSeq}、${attempt}/2回目）` });
      }
    }
  }
  // 登録は公式サイトの読み込みと並行して、順番に1つずつ送る。
  let unsentRecords = [];
  let sending = Promise.resolve();
  let sendError = null;
  function sendInBackground(records) {
    sending = sending.then(() => sendError ? null : sendChunk(records)).catch(error => { sendError = error; });
  }
  function addRecords(records) {
    totalRecords += records.length;
    unsentRecords.push(...records);
    while (unsentRecords.length >= CONFIG.SEND_CHUNK_SIZE) sendInBackground(unsentRecords.splice(0, CONFIG.SEND_CHUNK_SIZE));
  }
  async function finishSending() {
    if (unsentRecords.length) sendInBackground(unsentRecords.splice(0));
    await sending;
    if (sendError) throw sendError;
  }

  // 曲の確認。読み込みは同時に進めるが、結果は一覧の順に受け取る。
  // 同じ曲名が2回出たときに、どちらを使うかが通信の速さで変わらないようにするため。
  const waitingSongs = [];
  const runningSongs = new Set();
  let retrySongs = [];
  let offlineSongs = 0;
  let stopError = null;

  function acceptSong(entry) {
    const { item, data } = entry;
    offlineSongs = data.offline ? offlineSongs + 1 : 0;
    if (!data.title) {
      if (data.failed.length) retrySongs.push({ item, targets:instruments, reason:data.reason });
      else failedSongs++;
      return;
    }
    if (processedTitles.has(data.title)) return;
    processedTitles.add(data.title);
    totalSongs++;
    addRecords(data.records);
    // 片方の機種だけ読めなかった曲は、読めなかった機種だけやり直す。
    if (data.failed.length) retrySongs.push({ item, targets:data.failed, title:data.title, reason:data.reason });
  }

  function acceptFinishedSongs() {
    while (waitingSongs[0]?.data) {
      const entry = waitingSongs.shift();
      acceptSong(entry);
      updateProgress({ status:entry.status, catText:entry.catText, percent:entry.percent });
    }
    if (offlineSongs >= CONFIG.MAX_OFFLINE_SONGS) {
      throw new Error('公式サイトと通信できなくなりました。通信状態を確認して、もう一度お試しください。');
    }
  }

  function throwIfStopped() {
    if (stopError) throw stopError;
    if (sendError) throw sendError;
  }

  async function startSong(entry) {
    while (runningSongs.size >= songLimit) await Promise.race(runningSongs);
    throwIfStopped();
    waitingSongs.push(entry);
    const task = fetchSong(entry.item.url)
      .then(data => { entry.data = data; if (!data.failed.length) speedUp(); acceptFinishedSongs(); })
      .catch(error => { stopError ||= error; })
      .finally(() => runningSongs.delete(task));
    runningSongs.add(task);
  }

  // 確認中の曲をすべて終わらせ、読み込めなかった曲を少しずつやり直す。
  async function finishSongs() {
    await Promise.all(runningSongs);
    throwIfStopped();
    const songs = retrySongs;
    retrySongs = [];
    if (songs.length) await sleep(CONFIG.RETRY_WAIT_MS * 2);
    let failedRetries = 0;
    for (const [index, song] of songs.entries()) {
      throwIfStopped();
      // 続けて失敗するときは、やり直しても直らないとみて残りはあきらめる。
      if (failedRetries >= CONFIG.MAX_FAILED_RETRIES) {
        failedSongs += songs.length - index;
        break;
      }
      updateProgress({ status:`読み込めなかった曲をもう一度確認中... ${index+1} / ${songs.length}` });
      const data = await fetchSong(song.item.url, song.targets, 1);
      const title = data.title || song.title;
      if (data.failed.length || !title) {
        failedSongs++;
        failedRetries++;
        console.warn('曲詳細取得失敗', title || song.item.label || '(曲名取得不可)', data.reason || song.reason);
      } else {
        failedRetries = 0;
      }
      // 登録済みの曲の残りの機種か、まだ受け取っていない曲だけを足す。
      if (!data.title || (!song.title && processedTitles.has(data.title))) continue;
      if (!song.title) { processedTitles.add(data.title); totalSongs++; }
      addRecords(data.records);
    }
    updateProgress();
  }

  // 曲のURLにカテゴリの値が入っているかを調べる。
  // 入っていれば、曲のページは「直前に開いたカテゴリ」に左右されないので、次のカテゴリを先に読める。
  // たまたま同じ値だった場合と区別するため、2つのカテゴリで確かめてから使う。
  const categoryKeyMatches = new Map();
  function urlsNameTheirCategory(items, categoryValue) {
    if (!items.length) return true;
    const keys = [...items[0].url.searchParams.keys()]
      .filter(key => items.every(item => item.url.searchParams.get(key) === categoryValue));
    if (items.length > 1) keys.forEach(key => categoryKeyMatches.set(key, (categoryKeyMatches.get(key) || 0) + 1));
    return keys.some(key => categoryKeyMatches.get(key) >= 2);
  }

  let wakeLock = null;
  try {
    ensureProgressUi();
    // 同期中に画面が消えて止まらないようにする。使えないブラウザでは何もしない。
    navigator.wakeLock?.request('screen').then(lock => { wakeLock = lock; }).catch(() => {});
    let context = getCategoryContext();
    if (!context?.options?.length) {
      updateProgress({ status:'曲別成績の一覧情報を取得しています…', percent:0 });
      const listUrl = new URL(`/game/gfdm/${slug}/p/playdata/music.html`, location.origin);
      const { doc, responseUrl } = await fetchOfficialPage(listUrl.href, {}, '曲別成績の一覧ページ');
      context = getCategoryContext(doc, responseUrl);
    }
    if (!context?.options?.length) throw new Error('曲名カテゴリを取得できませんでした。');
    targetWindow.postMessage({ type:'GITADORA_ALL_SCORE_SYNC_START', syncId:launch.syncId, slug, mode:launch.mode, instruments }, APP_ORIGIN);
    const categoryCount = context.options.length;
    const seenUrls = new Set();
    let nextPage = null;
    for (const [categoryIndex, option] of context.options.entries()) {
      const label = option.label || option.value;
      const catText = `${categoryIndex+1} / ${categoryCount}（${label}）`;
      if (!nextPage) updateProgress({ status:`カテゴリ「${label}」の一覧を取得中...`, catText, percent:categoryIndex/categoryCount*100 });
      const { doc, responseUrl } = await (nextPage || fetchCategoryDocument(context, option));
      nextPage = null;
      const items = extractDetailUrls(doc, responseUrl);
      const independent = urlsNameTheirCategory(items, option.value);
      const nextOption = context.options[categoryIndex + 1];

      for (const [index, item] of items.entries()) {
        if (seenUrls.has(item.url.href)) continue;
        // URLだけで曲が決まらないときは、同じURLでもカテゴリが違えば別の曲になる。
        if (independent) seenUrls.add(item.url.href);
        await startSong({
          item, catText,
          status:`「${label}」 ${index+1} / ${items.length}曲を確認中...`,
          percent:(categoryIndex + (index+1)/items.length)/categoryCount*100
        });
        // このカテゴリの曲を出し終える少し前に、次のカテゴリの一覧を読み始める。
        if (independent && nextOption && !nextPage && index >= items.length - maxSongs * 2) {
          nextPage = fetchCategoryDocument(context, nextOption);
          nextPage.catch(() => {});
        }
      }
      if (!independent) await finishSongs();
    }
    await finishSongs();
    updateProgress({ status:'Skill Simulatorへの登録が終わるのを待っています…', percent:99 });
    await finishSending();
    targetWindow.postMessage({ type:'GITADORA_ALL_SCORE_SYNC_DONE', syncId:launch.syncId, slug, mode:launch.mode, totalSongs, totalRecords, failedSongs }, APP_ORIGIN);
    updateProgress({ status:`取得完了：${totalSongs}曲 / ${totalRecords}件。${failedSongs ? `曲詳細の取得失敗 ${failedSongs}曲（公式サイトの通信・ログイン状態を確認してください）。` : ''}Skill Simulatorへの登録が完了しました。`, percent:100, state:'done' });
  } catch (error) {
    console.error(error);
    const message = error?.message || String(error);
    // 止まるまでに読み込めた分は登録し、Skill Simulatorにも止まったことを伝える。
    await Promise.all(runningSongs);
    await finishSending().catch(() => {});
    if (!targetWindow.closed) {
      targetWindow.postMessage({ type:'GITADORA_ALL_SCORE_SYNC_ABORT', syncId:launch.syncId, slug, error:message }, APP_ORIGIN);
    }
    updateProgress({
      status:`同期に失敗しました：${message}${sendError || !totalRecords ? '' : `（ここまでの${totalRecords}件は登録しました）`}`,
      state:'error'
    });
  } finally {
    wakeLock?.release().catch(() => {});
    window[RUNNING_KEY] = false;
    window.__GITADORA_SKILL_SIMULATOR_SYNC_RUNNING__ = false;
    delete window.__GITADORA_OFFICIAL_SYNC_LAUNCH__;
  }
})();
