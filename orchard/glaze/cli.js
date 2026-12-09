#!/usr/bin/env node
/*
 * glaze: command-line companion for Icon Composer `.icon` bundles.
 * Zero dependencies. Node 18+.
 *
 *   node cli.js validate <icon>            check icon.json and Assets/
 *   node cli.js describe <icon>            what one platform + appearance resolves to
 *   node cli.js render   <icon> -o out.svg approximate preview (SVG, or PNG via Edge/Chrome)
 *   node cli.js new      <out.icon> ...    scaffold a bundle from artwork files
 *   node cli.js format   <icon>            rewrite icon.json in Icon Composer's layout
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const core = require('./core.js');

// ------------------------------------------------------------------ bundle io

/** Read a `.icon` folder. Layer images become data: URLs with their size in points. */
function loadIcon(dir) {
  const jsonPath = path.join(dir, 'icon.json');
  if (!fs.existsSync(jsonPath)) throw new Error(`${dir} is not an .icon bundle (no icon.json)`);
  const raw = fs.readFileSync(jsonPath, 'utf8').replace(/^\uFEFF/, ''); // Windows tools often add a BOM
  const doc = JSON.parse(raw);
  const assetsDir = path.join(dir, 'Assets');
  const assetNames = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir).filter((n) => !n.startsWith('.')) : [];
  const assets = {};
  const lint = [];
  for (const name of assetNames) {
    const mime = core.mimeFor(name);
    if (!mime) continue; // unknown type: validate() reports it, render skips it
    const bytes = fs.readFileSync(path.join(assetsDir, name));
    let size;
    if (mime === 'image/svg+xml') {
      const text = bytes.toString('utf8');
      size = core.svgSize(text);
      lint.push(...core.lintSvg(name, text));
    } else size = core.rasterSize(bytes);
    if (!size) { lint.push({ level: 'warning', path: `Assets/${name}`, message: 'could not read the image size; assuming 1024 x 1024' }); size = { width: 1024, height: 1024 }; }
    assets[name] = { href: `data:${mime};base64,${bytes.toString('base64')}`, width: size.width, height: size.height };
  }
  return { dir, raw, doc, assets, assetNames, lint };
}

function findBrowser() {
  const env = process.env.GLAZE_BROWSER;
  if (env && fs.existsSync(env)) return env;
  const pf = [process.env['PROGRAMFILES(X86)'], process.env.PROGRAMFILES, process.env.LOCALAPPDATA].filter(Boolean);
  const candidates = [
    ...pf.flatMap((p) => [path.join(p, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(p, 'Google', 'Chrome', 'Application', 'chrome.exe')]),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
  ];
  return candidates.find((c) => fs.existsSync(c)) || null;
}

/** Rasterise an SVG string with a headless Chromium-family browser. */
function svgToPng(svg, outFile, width, height) {
  const browser = findBrowser();
  if (!browser) throw new Error('PNG output needs Edge or Chrome. Set GLAZE_BROWSER to the executable, or write .svg instead.');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'glaze-'));
  const page = path.join(tmp, 'page.html');
  fs.writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}svg{display:block}</style>${svg}`);
  fs.rmSync(outFile, { force: true }); // a stale file must not pass for a fresh render
  try {
    execFileSync(browser, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--default-background-color=00000000',
      `--user-data-dir=${path.join(tmp, 'profile')}`, `--window-size=${width},${height}`, `--screenshot=${path.resolve(outFile)}`,
      pathToFileURL(page).href], { stdio: 'ignore', timeout: 60000 });
  } finally {
    // the browser's helper processes can hold the profile folder for a moment after it exits
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* left for the OS temp cleanup */ }
  }
  if (!fs.existsSync(outFile)) throw new Error('the browser did not produce a screenshot');
}

// ------------------------------------------------------------------ commands

const SWITCHES = new Set(['json', 'sheet']);
function parseArgs(argv) {
  const out = { _: [], layer: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o') out.out = argv[++i];
    else if (a === '--layer') out.layer.push(argv[++i]);
    else if (a.startsWith('--no-')) out[a.slice(5)] = false;
    else if (a.startsWith('--')) {
      const k = a.slice(2); const next = argv[i + 1];
      // switches never take a value; --grid takes one only if it is a grid colour
      const takesValue = !SWITCHES.has(k) && next !== undefined && !next.startsWith('-') && (k !== 'grid' || next === 'light' || next === 'dark');
      out[k] = takesValue ? argv[++i] : true;
    }
    else out._.push(a);
  }
  return out;
}

function cmdValidate(args) {
  const icon = loadIcon(need(args._[0], 'path to an .icon bundle'));
  const issues = core.validate(icon.doc, icon.assetNames).concat(icon.lint);
  const errors = issues.filter((i) => i.level === 'error').length;
  if (args.json) console.log(JSON.stringify({ ok: errors === 0, issues }, null, 2));
  else {
    for (const i of issues) console.log(`${i.level.toUpperCase().padEnd(7)} ${i.path}  ${i.message}`);
    const warnings = issues.filter((i) => i.level === 'warning').length;
    console.log(errors ? `\n${errors} error(s), ${warnings} warning(s)` : `\nOK: ${icon.doc.groups.length} group(s), ${icon.doc.groups.reduce((n, g) => n + g.layers.length, 0)} layer(s), ${warnings} warning(s)`);
  }
  return errors ? 1 : 0;
}

function cmdDescribe(args) {
  const icon = loadIcon(need(args._[0], 'path to an .icon bundle'));
  console.log(JSON.stringify(core.describe(icon.doc, { platform: args.platform, appearance: args.appearance }), null, 2));
  return 0;
}

function cmdRender(args) {
  const icon = loadIcon(need(args._[0], 'path to an .icon bundle'));
  const out = need(args.out, '-o <file.svg|file.png>');
  const png = /\.png$/i.test(out);
  let svg; let w; let h;
  if (args.sheet) {
    svg = core.renderSheet(icon.doc, icon.assets, { cell: +args.size || 256, tint: args.tint, effects: args.effects });
    [, w, h] = /width="(\d+)" height="(\d+)"/.exec(svg).map(Number);
  } else {
    w = h = +args.size || 1024;
    svg = core.render(icon.doc, icon.assets, { platform: args.platform, appearance: args.appearance, mono: args.mono, tint: args.tint,
      size: w, effects: args.effects, grid: args.grid === true ? 'light' : args.grid, backdrop: args.backdrop });
  }
  if (png) svgToPng(svg, out, w, h); else fs.writeFileSync(out, svg);
  console.log(`wrote ${out} (${w} x ${h}). This is an approximation of the system rendering; check the real result in Xcode.`);
  return 0;
}

function cmdNew(args) {
  const out = need(args._[0], 'output path ending in .icon');
  if (!/\.icon$/i.test(out)) throw new Error('the output folder name must end in .icon');
  if (fs.existsSync(out)) throw new Error(`${out} already exists`);
  if (!args.layer.length) throw new Error('give at least one --layer <file>, listed back to front');
  const doc = core.newDocument();
  if (args.fill) {
    const c = core.hexToColor(args.fill);
    if (!c) throw new Error('--fill takes #rrggbb');
    doc.fill = { solid: c };
  } else if (args.gradient) {
    const [a, b] = String(args.gradient).split(',').map((h) => core.hexToColor(h));
    if (!a || !b) throw new Error('--gradient takes #rrggbb,#rrggbb (top, bottom)');
    doc.fill = { 'linear-gradient': [a, b], 'orientation': { start: { x: 0.5, y: 0 }, stop: { x: 0.5, y: 1 } } };
  }
  const names = new Set();
  const layers = args.layer.map((file) => {
    if (!fs.existsSync(file)) throw new Error(`no such file: ${file}`);
    const name = path.basename(file);
    if (!core.mimeFor(name)) throw new Error(`${name}: use SVG or PNG artwork`);
    if (names.has(name)) throw new Error(`two layers are both called ${name}`);
    names.add(name);
    return { file, name };
  });
  // Up to four layers: one group each, so each gets its own depth. More: one shared group.
  const front = layers.slice().reverse();
  doc.groups = layers.length <= 4
    ? front.map((l) => Object.assign(core.newGroup(), { layers: [core.newLayer(l.name)] }))
    : [Object.assign(core.newGroup(), { layers: front.map((l) => core.newLayer(l.name)) })];
  fs.mkdirSync(path.join(out, 'Assets'), { recursive: true });
  for (const l of layers) fs.copyFileSync(l.file, path.join(out, 'Assets', l.name));
  fs.writeFileSync(path.join(out, 'icon.json'), core.serialize(doc));
  console.log(`created ${out} with ${layers.length} layer(s) in ${doc.groups.length} group(s)`);
  return 0;
}

function cmdFormat(args) {
  const icon = loadIcon(need(args._[0], 'path to an .icon bundle'));
  const text = core.serialize(icon.doc);
  if (text === icon.raw) { console.log('already in Icon Composer layout'); return 0; }
  fs.writeFileSync(path.join(icon.dir, 'icon.json'), text);
  console.log('rewrote icon.json (sorted keys, "key" : value). Values are unchanged.');
  return 0;
}

function need(v, what) { if (!v || v === true) throw new Error(`missing ${what}`); return v; }

const HELP = `glaze: work with Icon Composer .icon bundles

  validate <icon> [--json]
  describe <icon> [--platform iOS|macOS|watchOS] [--appearance light|dark|tinted]
  render   <icon> -o out.svg|out.png [--platform ..] [--appearance ..]
                  [--mono clear-light|clear-dark|tinted-light|tinted-dark] [--tint #rrggbb]
                  [--size 1024] [--no-effects] [--grid] [--backdrop <css colour>] [--sheet]
  new      <out.icon> --layer back.svg --layer front.svg [--fill #rrggbb | --gradient #top,#bottom]
  format   <icon>

Previews approximate the system rendering. PNG output uses Edge or Chrome (GLAZE_BROWSER overrides).`;

function main(argv) {
  const [cmd, ...rest] = argv;
  const commands = { validate: cmdValidate, describe: cmdDescribe, render: cmdRender, new: cmdNew, format: cmdFormat };
  if (!cmd || cmd === 'help' || cmd === '--help' || !commands[cmd]) { console.log(HELP); return cmd && !['help', '--help'].includes(cmd) ? 2 : 0; }
  try { return commands[cmd](parseArgs(rest)); } catch (e) { console.error(`glaze ${cmd}: ${e.message}`); return 2; }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { loadIcon, svgToPng, findBrowser, main };
