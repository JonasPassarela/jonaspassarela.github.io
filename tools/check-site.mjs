// Verificação determinística do site (Node puro, sem dependência). Não vai ao ar.
// Uso, na pasta do site: node tools/check-site.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UNTOUCHED = [
  'app-ads.txt',
  'privacy.html',
  'magic-deck-master/privacy.html',
  'magic-deck-master/terms.html',
];
const PAGES = ['index.html', '404.html'];
const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; " +
  "manifest-src 'self'; base-uri 'none'; form-action 'none'";
const MAX_IMAGE = 200 * 1024;
const MAX_PAGE = 1024 * 1024;
const SITE_URL = 'https://jonaspassarela.github.io/';
const GITHUB_PRIVACY =
  'https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement';
const IMAGE_EXT = /\.(png|jpe?g|webp|avif|gif|svg|ico)$/i;

const problems = [];
const fail = (rule, message) => problems.push(`[${rule}] ${message}`);
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');
const exists = (file) => existsSync(path.join(ROOT, file)) && statSync(path.join(ROOT, file)).isFile();
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const stripComments = (text) => text.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

// Tags de um HTML, com os atributos já separados.
function tagsOf(html) {
  const tags = [];
  for (const match of stripComments(html).matchAll(/<([a-zA-Z][\w:-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/g)) {
    const attrs = {};
    for (const a of match[2].matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
      attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? '';
    }
    tags.push({ name: match[1].toLowerCase(), attrs });
  }
  return tags;
}

// 1. Arquivos intocados iguais a main (árvore de trabalho e commits).
for (const file of UNTOUCHED) {
  try {
    const main = git('rev-parse', `main:${file}`);
    if (git('hash-object', file) !== main) fail('1', `${file} difere de main na pasta de trabalho`);
    if (git('rev-parse', `HEAD:${file}`) !== main) fail('1', `${file} difere de main nos commits`);
  } catch (error) {
    fail('1', `não consegui comparar ${file} com main: ${error.message.split('\n')[0]}`);
  }
}

// 2. Arquivos publicados pelo workflow.
function publishedFiles() {
  const yml = read('.github/workflows/pages.yml').replace(/\r/g, '');
  const step = yml.match(/- name: Collect site files\n\s*run: \|\n([\s\S]*?)(?=\n\s*- name: )/);
  if (!step) {
    fail('2', 'passo "Collect site files" não encontrado no workflow');
    return new Set();
  }
  const published = new Set();
  const addPath = (entry) => {
    const full = path.join(ROOT, entry);
    if (!existsSync(full)) return fail('2', `workflow cita ${entry}, que não existe`);
    if (statSync(full).isDirectory()) {
      for (const child of readdirSync(full)) addPath(path.posix.join(entry, child));
    } else {
      published.add(entry);
    }
  };
  const commands = step[1].replace(/\\\n/g, ' ').split('\n').map((l) => l.trim()).filter(Boolean);
  for (const command of commands) {
    const words = command.split(/\s+/);
    if (words[0] === 'mkdir') continue;
    if (words[0] !== 'cp') {
      fail('2', `comando não reconhecido no workflow: ${command}`);
      continue;
    }
    const sources = words.slice(1).filter((w) => !w.startsWith('-')).slice(0, -1);
    sources.forEach((s) => addPath(s.replace(/\/+$/, '')));
  }
  return published;
}
const published = publishedFiles();

// Endereço local -> caminho no repositório. "/" e pastas apontam para index.html.
function localTarget(url, fromFile) {
  const clean = url.split('#')[0].split('?')[0];
  if (!clean) return fromFile;
  let target = clean.startsWith('/') ? clean.slice(1) : path.posix.join(path.posix.dirname(fromFile), clean);
  if (target === '' || target === '.' || target.endsWith('/')) target = path.posix.join(target, 'index.html');
  return target;
}

function checkLocal(url, fromFile) {
  const target = localTarget(url, fromFile);
  if (!exists(target)) fail('2', `${fromFile}: "${url}" não existe no disco`);
  else if (!published.has(target)) fail('2', `${fromFile}: "${url}" não está na lista publicada`);
}

const isExternal = (url) => /^(https?:)?\/\//i.test(url);
const isLocal = (url) => url !== '' && !/^[a-z][a-z0-9+.-]*:/i.test(url) && !url.startsWith('//');
const allowedLink = (url) =>
  // Só o e-mail de suporte; o único parâmetro aceito é o assunto pronto.
  /^mailto:jonaspassarela@gmail\.com(\?subject=[^&]*)?$/.test(url) ||
  url === GITHUB_PRIVACY ||
  /^https:\/\/play\.google\.com(\/|$|\?)/.test(url) ||
  /^https:\/\/(www\.)?github\.com\/jonaspassarela(\/|$|\?|#)/.test(url) ||
  /^https:\/\/(www\.)?instagram\.com\/jppassarela(\/|$|\?|#)/.test(url);

const pageAssets = new Set(['index.html']);

for (const page of PAGES) {
  if (!exists(page)) {
    fail('2', `${page} não existe`);
    continue;
  }
  const html = read(page);
  const tags = tagsOf(html);
  const ids = new Set(tags.map((t) => t.attrs.id).filter(Boolean));

  for (const { name, attrs } of tags) {
    const refs = [];
    for (const key of ['href', 'src', 'poster', 'data', 'action']) if (attrs[key] !== undefined) refs.push([key, attrs[key]]);
    for (const key of ['srcset', 'imagesrcset']) {
      for (const part of (attrs[key] ?? '').split(',').map((p) => p.trim().split(/\s+/)[0]).filter(Boolean)) refs.push([key, part]);
    }
    // Metadados com o endereço do próprio site: não carregam recurso.
    if (name === 'link' && attrs.rel === 'canonical') {
      if (page !== 'index.html') fail('3', `${page}: não deve ter canonical`);
      else if (attrs.href !== SITE_URL) fail('3', `${page}: canonical deve ser ${SITE_URL}`);
      continue;
    }
    if (name === 'meta' && ['og:url', 'og:image', 'twitter:image'].includes(attrs.property ?? attrs.name)) {
      const value = attrs.content ?? '';
      if (!value.startsWith(SITE_URL)) fail('3', `${page}: ${attrs.property ?? attrs.name} fora de ${SITE_URL}`);
      else checkLocal(value.slice(SITE_URL.length - 1), page);
    }
    for (const [key, url] of refs) {
      const isNavigation = name === 'a' && key === 'href';
      if (isNavigation && (isExternal(url) || /^[a-z]+:/i.test(url))) {
        // 4. Links externos só para os destinos permitidos.
        if (!allowedLink(url)) fail('4', `${page}: link externo não permitido: ${url}`);
        else if (url.startsWith('http') && !/\bnoopener\b/.test(attrs.rel ?? '') ) fail('4', `${page}: link sem rel="noopener noreferrer": ${url}`);
        else if (url.startsWith('http') && !/\bnoreferrer\b/.test(attrs.rel ?? '')) fail('4', `${page}: link sem noreferrer: ${url}`);
        continue;
      }
      // 3. Nenhum recurso de fora.
      if (isExternal(url)) fail('3', `${page}: <${name} ${key}> aponta para fora: ${url}`);
      else if (url.startsWith('#')) {
        if (url.length > 1 && !ids.has(url.slice(1))) fail('2', `${page}: âncora ${url} sem id`);
      } else if (isLocal(url)) {
        checkLocal(url, page);
        if (page === 'index.html' && !isNavigation) pageAssets.add(localTarget(url, page));
        if (page === '404.html' && !url.startsWith('/')) fail('2', `404.html: use caminho absoluto em "${url}" (a página responde em qualquer endereço)`);
      }
    }
    // 5. Nada inline.
    if (attrs.style !== undefined) fail('5', `${page}: atributo style em <${name}>`);
    if (Object.keys(attrs).some((a) => /^on[a-z]+$/.test(a))) fail('5', `${page}: manipulador de evento inline em <${name}>`);
    if (name === 'style') fail('5', `${page}: bloco <style>`);
    if (name === 'script' && attrs.src === undefined && attrs.type !== 'application/ld+json') fail('5', `${page}: <script> inline`);
    if (['iframe', 'frame', 'embed', 'object', 'video', 'audio', 'form'].includes(name)) fail('3', `${page}: <${name}> não é permitido`);
    // 7. Imagens com alt, width e height.
    if (name === 'img') {
      for (const key of ['alt', 'width', 'height']) if (attrs[key] === undefined) fail('7', `${page}: <img src="${attrs.src}"> sem ${key}`);
    }
  }

  const csp = tags.find((t) => t.name === 'meta' && (t.attrs['http-equiv'] ?? '').toLowerCase() === 'content-security-policy');
  if (!csp) fail('5', `${page}: sem CSP`);
  else {
    if (csp.attrs.content.includes('unsafe-inline')) fail('5', `${page}: CSP com 'unsafe-inline'`);
    if (csp.attrs.content !== CSP) fail('5', `${page}: CSP diferente da fixada no contrato`);
  }
  if (/@import|url\(\s*["']?(https?:)?\/\//i.test(stripComments(html))) fail('3', `${page}: @import ou url() externo`);
  if (page === 'index.html' && !tags.some((t) => t.name === 'link' && t.attrs.rel === 'canonical')) fail('3', `${page}: sem canonical`);
  const h1 = tags.filter((t) => t.name === 'h1').length;
  if (h1 !== 1) fail('7', `${page}: ${h1} elementos h1 (precisa de um)`);
  if (!tags.some((t) => t.name === 'html' && t.attrs.lang === 'pt-BR')) fail('7', `${page}: sem lang="pt-BR"`);
}

// CSS publicado: sem url() ou @import externos; url() local precisa existir.
for (const file of [...published].filter((f) => f.endsWith('.css'))) {
  const css = stripComments(read(file));
  if (/@import/i.test(css)) fail('3', `${file}: @import`);
  for (const match of css.matchAll(/url\(\s*(["']?)([^"')]*)\1\s*\)/gi)) {
    const url = match[2];
    if (url.startsWith('data:') || url.startsWith('#')) continue;
    if (isExternal(url)) fail('3', `${file}: url() aponta para fora: ${url}`);
    else {
      checkLocal(url, file);
      pageAssets.add(localTarget(url, file));
    }
  }
}

// Scripts publicados: nada de eval, innerHTML ou pedidos de rede.
for (const file of [...published].filter((f) => f.endsWith('.js'))) {
  const js = stripComments(read(file)).replace(/^\s*\/\/.*$/gm, '');
  const bad = js.match(/\beval\s*\(|new Function\b|innerHTML|outerHTML|insertAdjacentHTML|document\.write|\bfetch\s*\(|XMLHttpRequest|sendBeacon|document\.cookie|https?:\/\//);
  if (bad) fail('3', `${file}: uso não permitido: ${bad[0]}`);
}

// 6. Pesos.
for (const file of published) {
  if (!IMAGE_EXT.test(file)) continue;
  const size = statSync(path.join(ROOT, file)).size;
  if (size > MAX_IMAGE) fail('6', `${file}: ${size} bytes (limite ${MAX_IMAGE})`);
}
let total = 0;
for (const file of pageAssets) if (exists(file)) total += statSync(path.join(ROOT, file)).size;
if (total > MAX_PAGE) fail('6', `página inicial com ${total} bytes (limite ${MAX_PAGE})`);

console.log(`Página inicial (HTML + CSS + JS + imagens e ícones): ${(total / 1024).toFixed(1)} KB em ${pageAssets.size} arquivos`);
console.log(`Arquivos publicados pelo workflow: ${published.size}`);
if (problems.length) {
  console.log(`\nFALHOU (${problems.length}):`);
  for (const p of problems) console.log(`- ${p}`);
  process.exit(1);
}
console.log('OK: arquivos intocados iguais a main, referências locais, nada de terceiros, links permitidos, CSP, pesos, h1 e imagens.');
