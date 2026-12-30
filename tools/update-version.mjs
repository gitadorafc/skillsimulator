// サイトのバージョンを更新する。番号は自動で決まるので、指定しない。
//   git fetch origin main && git merge origin/main
//   node tools/update-version.mjs
//   node tools/update-version.mjs --check   （mainへ取り込む直前の確認。mainより新しい番号かを見る）
//
// 番号は「日本時間の年月日＋その日の更新回数3桁」（例: 20261231001）。
// 公開中（origin/main）の番号の次を付けるので、同じブランチで何度実行しても番号は進まない。
//
// index.html の meta と version.json を書き換え、CSS・JavaScriptの読み込みURLへ同じバージョンを付ける。
// JavaScriptファイルを追加・削除・改名したときも、これを実行すると importmap と先読みの一覧が作り直される。
import { execFileSync } from 'node:child_process';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const args = process.argv.slice(2);
const checkOnly = args.length === 1 && args[0] === '--check';
if (args.length && !checkOnly) {
  console.error('番号は自動で決まります。引数なしで実行してください: node tools/update-version.mjs');
  process.exit(1);
}

const git = (...params) => execFileSync('git', params, { cwd: fileURLToPath(root), encoding: 'utf8' });
git('fetch', '--quiet', 'origin', 'main');
const publishedVersion = JSON.parse(git('show', 'origin/main:version.json')).version;

function nextVersion(published) {
  // 日本は夏時間がないので、常に UTC+9 時間。
  const today = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10).replaceAll('-', '');
  const [, day, count] = /^(\d{8})(\d{3})$/.exec(published) || [];
  if (!day || day < today) return `${today}001`;
  if (count === '999') throw new Error('1日の更新回数が999回を超えました。');
  return `${day}${String(Number(count) + 1).padStart(3, '0')}`;
}

if (checkOnly) {
  const { version: current } = JSON.parse(await readFile(new URL('version.json', root), 'utf8'));
  if (!/^\d{11}$/.test(current) || (/^\d{11}$/.test(publishedVersion) && current <= publishedVersion)) {
    console.error(`番号が古いままです（このブランチ ${current} / 公開中 ${publishedVersion}）。mainを取り込んでから、引数なしで実行し直してください。`);
    process.exit(1);
  }
  console.log(`OK: ${current}（公開中 ${publishedVersion}）`);
  process.exit(0);
}
const version = nextVersion(publishedVersion);

// 公式サイト側で直接読み込まれるファイルと、importされないファイルは importmap に載せない。
const isImported = file => !/^js\/(eamusement-|bootstrap\.js|version-check\.js)/.test(file);
const files = (await readdir(new URL('js/', root), { recursive: true }))
  .filter(name => name.endsWith('.js'))
  .map(name => `js/${name.replaceAll('\\', '/')}`)
  .filter(isImported)
  .sort();
const imports = Object.fromEntries(files.map(file => [`./${file}`, `./${file}?v=${version}`]));
const importMap = JSON.stringify({ imports }, null, 2);

// 画面を開いた直後に必ず使うファイルは、順番を待たずにまとめて読み込み始める。
// app.js から静的 import でたどれるファイルと、js/bootstrap.js が読み込む画面部品が対象。
const startupModules = new Set(['js/app.js', 'js/admin-color-theme.js']);
const externalModules = new Set();
for (const file of startupModules) {
  const source = await readFile(new URL(file, root), 'utf8');
  for (const [, specifier] of source.matchAll(/^(?:import|export)\s(?:[\w\s{},*$]*?\sfrom\s*)?['"]((?:\.|https:)[^'"]+)['"]/gm)) {
    if (specifier.startsWith('.')) startupModules.add(new URL(specifier, new URL(file, 'file:///')).pathname.slice(1));
    else externalModules.add(specifier);
  }
}
const bootstrap = await readFile(new URL('js/bootstrap.js', root), 'utf8');
const partials = [...bootstrap.matchAll(/'\.\.\/(partials\/[\w-]+\.html)'/g)].map(match => match[1]);
const supabaseUrl = (await readFile(new URL('js/config.js', root), 'utf8')).match(/SUPABASE_URL = '([^']+)'/)[1];
const preloads = [
  `<link rel="preconnect" href="${supabaseUrl}" crossorigin>`,
  ...partials.map(file => `<link rel="preload" as="fetch" crossorigin href="./${file}?v=${version}">`),
  ...[...externalModules].map(url => `<link rel="modulepreload" href="${url}">`),
  ...[...startupModules].sort().map(file => `<link rel="modulepreload" href="./${file}?v=${version}">`)
].join('\n');

const indexUrl = new URL('index.html', root);
const html = (await readFile(indexUrl, 'utf8'))
  .replace(/(<meta name="app-version" content=")[^"]*/, `$1${version}`)
  .replace(/(<script type="importmap">)[\s\S]*?(<\/script>)/, `$1\n${importMap}\n$2`)
  .replace(/(<!-- preload:start -->)[\s\S]*?(<!-- preload:end -->)/, `$1\n${preloads}\n$2`)
  .replace(/(\.\/(?:css|js)\/[\w/-]+\.(?:css|js))\?v=[\w.]+(?=">)/g, `$1?v=${version}`);
await writeFile(indexUrl, html);
await writeFile(new URL('version.json', root), `${JSON.stringify({ version }, null, 2)}\n`);
console.log(`${version}: importmap ${files.length}件、先読み ${startupModules.size + externalModules.size + partials.length}件`);
