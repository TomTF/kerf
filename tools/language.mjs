/**
 * Languages of Kerf.
 *
 *   npm run language -- new fr Français    a new language: its texts start as the English ones
 *   npm run language -- check [fr]         what is still to be translated
 *
 * What a language is made of stands in ui/src/lib/i18n/README.md.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const I18N = 'ui/src/lib/i18n';
const MARK = 'New languages go above this line';
const read = (p) => readFileSync(join(ROOT, p), 'utf8').replaceAll('\r\n', '\n');
const write = (p, text) => writeFileSync(join(ROOT, p), text);

/** Every string and what stands around it, for a piece of Rust from `(` to its `)`. */
function callArguments(code, open) {
  const args = [[]];
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    const c = code[i];
    if (c === '"') {
      let text = '';
      for (i++; code[i] !== '"'; i++) {
        if (code[i] !== '\\') text += code[i];
        else if (code[++i] === '\n') while (/\s/.test(code[i + 1])) i++;
        else text += { n: '\n', t: '\t' }[code[i]] ?? code[i];
      }
      args.at(-1).push({ text, depth });
    } else if (c === "'" && /^'(\\.|[^\\])'/.test(code.slice(i, i + 4))) i += code[i + 1] === '\\' ? 3 : 2;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) {
      if (--depth === 0) return args;
    } else if (c === ',' && depth === 1) args.push([]);
  }
  return args;
}

/** `Not sent: {e}` → `Not sent: {1}`, as the files name the places. */
function numbered(text) {
  let n = 0;
  return text.replace(/\{\{|\}\}|\{[^{}]*\}/g, (p) => (p === '{{' ? '{' : p === '}}' ? '}' : `{${++n}}`));
}

function rustFiles(dir) {
  return readdirSync(join(ROOT, dir), { withFileTypes: true, recursive: true })
    .filter((f) => f.isFile() && f.name.endsWith('.rs') && f.name !== 'tests.rs')
    .map((f) => join(f.parentPath, f.name));
}

/** The English texts of the Rust side: the second argument of every `pick(…)` and `.say(…)`. */
function backendTexts() {
  const texts = new Set();
  for (const path of [...rustFiles('crates'), ...rustFiles('src-tauri/src')]) {
    if (/[\\/](tests|kerf-i18n|kerf-sim)[\\/]/.test(path)) continue;
    const code = readFileSync(path, 'utf8').replaceAll('\r\n', '\n').split('#[cfg(test)]\nmod ')[0];
    // `.pick(` without `kerf_i18n` is the G-code: German or English only.
    for (const call of code.matchAll(/(?<![.\w])pick\(|\.say\(/g)) {
      const english = callArguments(code, call.index + call[0].length - 1)[1] ?? [];
      // Deeper strings are values put into the text, not the text.
      const top = Math.min(...english.map((s) => s.depth));
      for (const s of english) if (s.depth === top && /\p{L}{3}/u.test(s.text)) texts.add(numbered(s.text));
    }
  }
  return [...texts].sort();
}

function insertAbove(path, line) {
  const text = read(path);
  if (!text.includes(MARK)) throw new Error(`${path}: the line "${MARK}" is missing`);
  write(path, text.replace(new RegExp(`^( *)(.*${MARK})`, 'm'), (_, space, rest) => `${space}${line}\n${space}${rest}`));
}

function create(code, name) {
  if (!/^[a-z]{2}$/.test(code ?? '') || !name) throw new Error('Usage: npm run language -- new fr Français');
  const dir = `${I18N}/${code}`;
  if (existsSync(join(ROOT, dir))) throw new Error(`${dir} is there already`);
  const decimal = new Intl.NumberFormat(code).format(1.5).includes(',') ? ',' : '.';
  const english = new Intl.DisplayNames('en', { type: 'language' }).of(code);

  mkdirSync(join(ROOT, dir));
  for (const file of readdirSync(join(ROOT, I18N, 'en'))) {
    const text = read(`${I18N}/en/${file}`)
      .replaceAll('typeof German', 'Gaps<typeof German>')
      .replace('export const en: Messages', `export const ${code}: Translation`)
      .replace("import type { Messages } from '../de';", "import type { Translation } from '../languages';")
      .replace(/^(import type \{ \w+ as German.*)$/m, "$1\nimport type { Gaps } from '../languages';")
      .replaceAll('English texts', `${english} texts`);
    write(`${dir}/${file}`, text);
  }
  insertAbove(`${I18N}/languages.ts`, `${code}: { name: '${name.replaceAll("'", "\\'")}', decimal: '${decimal}', ai: '${english}', messages: filled(en, ${code}) },`);
  write(`${I18N}/languages.ts`, read(`${I18N}/languages.ts`).replace("import { en } from './en';\n", `import { en } from './en';\nimport { ${code} } from './${code}';\n`));

  mkdirSync(join(ROOT, 'crates/kerf-i18n/lang'), { recursive: true });
  write(`crates/kerf-i18n/lang/${code}.json`, `${JSON.stringify({ decimal, texts: Object.fromEntries(backendTexts().map((t) => [t, ''])) }, null, 2)}\n`);
  insertAbove('crates/kerf-i18n/src/lib.rs', `("${code}", include_str!("../lang/${code}.json")),`);

  const page = 'crates/kerf-phone/page/page.js';
  const block = /^ {2}en: \{\n[\s\S]*?^ {2}\},\n/m.exec(read(page))[0];
  write(page, read(page).replace(block, `${block}${block.replace('  en:', `  ${code}:`)}`));
  write('ui/index.html', read('ui/index.html').replace(/( data-en="([^"]*)")/, `$1 data-${code}="$2"`));

  console.log(`${name} is there, with the English texts. To translate:
  ${dir}/                            the app
  crates/kerf-i18n/lang/${code}.json     messages of the Rust side ("" shows in English)
  crates/kerf-phone/page/page.js     the page on the phone, block "${code}"
  ui/index.html                      the words below the logo, data-${code}
What is left: npm run language -- check ${code}`);
}

/** The texts of `own` that are missing or read as the English ones. */
function open(english, own, path = '') {
  if (own === undefined) return [path];
  if (typeof english === 'object' && english !== null) return Object.keys(english).flatMap((k) => open(english[k], own[k], path ? `${path}.${k}` : k));
  return /\p{L}{3}/u.test(String(english)) && String(own) === String(english) ? [path] : [];
}

async function check(only) {
  const { createServer } = await import('vite');
  const server = await createServer({ configFile: join(ROOT, 'vite.config.ts'), server: { middlewareMode: true }, logLevel: 'error', appType: 'custom' });
  try {
    const { LANGS } = await server.ssrLoadModule('/src/lib/i18n/languages.ts');
    const { en } = await server.ssrLoadModule('/src/lib/i18n/en/index.ts');
    const known = backendTexts();
    const codes = LANGS.filter((l) => l !== 'de' && l !== 'en' && (!only || l === only));
    if (!codes.length) console.log(only ? `There is no language "${only}".` : 'German and English are always complete; there is no other language.');
    for (const code of codes) {
      const own = (await server.ssrLoadModule(`/src/lib/i18n/${code}/index.ts`))[code];
      const app = open(en, own);
      const { texts } = JSON.parse(read(`crates/kerf-i18n/lang/${code}.json`));
      const rust = known.filter((t) => !texts[t]);
      const gone = Object.keys(texts).filter((t) => !known.includes(t));
      console.log(`${code}: ${app.length} texts of the app, ${rust.length} of ${known.length} messages of the Rust side still in English${gone.length ? `, ${gone.length} no longer used` : ''}`);
      if (only) {
        for (const p of app) console.log(`  app   ${p}`);
        for (const t of rust) console.log(`  rust  ${t}`);
        for (const t of gone) console.log(`  gone  ${t}`);
      }
    }
  } finally {
    await server.close();
  }
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === 'new') create(args[0], args.slice(1).join(' '));
  else if (command === 'check') await check(args[0]);
  else throw new Error('Usage: npm run language -- new fr Français | check [fr]');
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
