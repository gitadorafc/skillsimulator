// サイトのバージョンを更新する。
//   node tools/update-version.mjs 4.37.97
//
// index.html の meta と version.json を書き換え、CSS・JavaScriptの読み込みURLへ同じバージョンを付ける。
// JavaScriptファイルを追加・削除・改名したときも、これを実行すると importmap と先読みの一覧が作り直される。
import { readFile, readdir, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version || '')) {
  console.error('使い方: node tools/update-version.mjs 4.37.97');
  process.exit(1);
}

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
