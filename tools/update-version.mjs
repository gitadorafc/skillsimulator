// サイトのバージョンを更新する。
//   node tools/update-version.mjs 4.37.97
//
// index.html の meta と version.json を書き換え、CSS・JavaScriptの読み込みURLへ同じバージョンを付ける。
// JavaScriptファイルを追加・削除・改名したときも、これを実行すると importmap が作り直される。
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

const indexUrl = new URL('index.html', root);
const html = (await readFile(indexUrl, 'utf8'))
  .replace(/(<meta name="app-version" content=")[^"]*/, `$1${version}`)
  .replace(/(<script type="importmap">)[\s\S]*?(<\/script>)/, `$1\n${importMap}\n$2`)
  .replace(/(\.\/(?:css|js)\/[\w/-]+\.(?:css|js))\?v=[\w.]+(?=">)/g, `$1?v=${version}`);
await writeFile(indexUrl, html);
await writeFile(new URL('version.json', root), `${JSON.stringify({ version }, null, 2)}\n`);
console.log(`${version}: importmap ${files.length}件`);
