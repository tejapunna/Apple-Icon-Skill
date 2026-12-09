// node --test test.js
// Set GLAZE_CORPUS to a folder of real icon.json files to also run the round-trip check on them.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const core = require('./core.js');
const { loadIcon, main } = require('./cli.js');

const SAMPLE = path.join(__dirname, 'samples', 'Glaze.icon');
const sample = () => loadIcon(SAMPLE);
const clone = (v) => JSON.parse(JSON.stringify(v));
const errors = (doc, assets) => core.validate(doc, assets).filter((i) => i.level === 'error');

test('colours parse, format and convert', () => {
  assert.deepEqual(core.parseColor('srgb:1,0.5,0,0.25'), { space: 'srgb', values: [1, 0.5, 0], alpha: 0.25 });
  assert.deepEqual(core.parseColor('extended-gray:0.2,1'), { space: 'extended-gray', values: [0.2, 0.2, 0.2], alpha: 1 });
  assert.equal(core.parseColor('srgb:1,0.5,0'), null, 'rgb spaces need four numbers');
  assert.equal(core.parseColor('#ff0000'), null);
  assert.equal(core.toHex('srgb:1,0,0,1'), '#ff0000');
  assert.equal(core.toHex('display-p3:1,1,1,1'), '#ffffff');
  assert.equal(core.toHex('display-p3:1,0,0,1'), '#ff0000', 'out-of-gamut P3 red clips to sRGB red');
  assert.equal(core.toHex('extended-srgb:1.4,-0.2,0.5,1'), '#ff0080', 'extended values clamp');
  assert.equal(core.hexToColor('#ff8000'), 'srgb:1.00000,0.50196,0.00000,1.00000');
  assert.equal(core.toCss('srgb:0,0,0,0.5'), 'rgba(0,0,0,0.5)');
});

test('specializations resolve by appearance and idiom', () => {
  const obj = { 'opacity-specializations': [{ value: 1 }, { appearance: 'dark', value: 0.5 }, { idiom: 'watchOS', value: 0.8 }, { appearance: 'dark', idiom: 'watchOS', value: 0.2 }, { idiom: 'square', value: 0.9 }] };
  const r = (platform, appearance) => core.resolve(obj, 'opacity', { platform, appearance }, 7);
  assert.equal(r('iOS', 'light'), 0.9, 'square covers iOS');
  assert.equal(r('macOS', 'light'), 0.9, 'square covers macOS');
  assert.equal(r('watchOS', 'light'), 0.8);
  assert.equal(r('iOS', 'dark'), 0.5, 'appearance outranks idiom');
  assert.equal(r('watchOS', 'dark'), 0.2, 'both is most specific');
  assert.equal(r('iOS', 'tinted'), 0.9, 'tinted falls back to the base values, not to dark');
  assert.equal(core.resolve({ opacity: 0.3 }, 'opacity', {}, 7), 0.3);
  assert.equal(core.resolve({}, 'opacity', {}, 7), 7);
  assert.equal(core.resolve({ 'blur-material-specializations': [{ value: null }] }, 'blur-material', {}, 1), null, 'an explicit null is a value');
});

test('the bundled sample is valid', () => {
  const icon = sample();
  assert.deepEqual(core.validate(icon.doc, icon.assetNames).concat(icon.lint), []);
});

test('validate catches broken files', () => {
  const { doc, assetNames } = sample();
  const broken = (edit) => { const d = clone(doc); edit(d); return errors(d, assetNames).map((e) => e.path); };

  assert.deepEqual(broken((d) => { d.groups[0].layers[0]['image-name'] = 'missing.svg'; }), ['$.groups[0].layers[0].image-name']);
  assert.deepEqual(broken((d) => { d['fill-specializations'][0].value['linear-gradient'][0] = '#ffffff'; }), ['$.fill-specializations[0].value.linear-gradient[0]']);
  assert.deepEqual(broken((d) => { d['fill-specializations'][1].appearance = 'mono'; }), ['$.fill-specializations[1].appearance']);
  assert.deepEqual(broken((d) => { d.groups[1].shadow.kind = 'chromatic'; }), ['$.groups[1].shadow.kind']);
  assert.deepEqual(broken((d) => { delete d['supported-platforms']; }), ['$.supported-platforms']);
  assert.deepEqual(broken((d) => { d.groups[0].layers[0].position.scale = 0; }), ['$.groups[0].layers[0].position.scale']);
  assert.deepEqual(broken((d) => { d.groups[0].layers[0]['image-name'] = '4-Spark.svg'; }), ['$.groups[0].layers[0].image-name']);

  const d = clone(doc);
  d.groups[0].blur = 0.2;
  d.groups[0].specular = 'inside';
  const warnings = core.validate(d, assetNames).filter((i) => i.level === 'warning');
  assert.match(warnings.find((w) => w.path === '$.groups[0].blur').message, /blur-material/, 'invented keys get a pointer to the real one');
  assert.equal(errors(d, assetNames).length, 0, 'unknown keys are kept, not rejected');
});

test('serialize writes Icon Composer layout and is stable', () => {
  const icon = sample();
  assert.equal(core.serialize(icon.doc), icon.raw.replace(/\r\n/g, '\n').trimEnd(), 'the sample file is already in canonical layout');
  assert.equal(core.serialize({ b: [1, { z: null, a: -0.0001999999999497959 }], a: 'x' }),
    '{\n  "a" : "x",\n  "b" : [\n    1,\n    {\n      "a" : -0.0001999999999497959,\n      "z" : null\n    }\n  ]\n}');
  assert.equal(core.serialize([1.1008400065293245e-05, -4.5e-12, 0, 0.0001]), '[\n  1.1008400065293245e-05,\n  -4.5e-12,\n  0,\n  0.0001\n]',
    'tiny numbers use the exponent form Icon Composer writes');
});

test('real files round-trip byte for byte', { skip: !process.env.GLAZE_CORPUS && 'set GLAZE_CORPUS to run' }, () => {
  const dir = process.env.GLAZE_CORPUS;
  let canonical = 0; let stable = 0; const bad = [];
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    const raw = fs.readFileSync(path.join(dir, f), 'utf8');
    let doc; try { doc = JSON.parse(raw); } catch { continue; }
    if (!doc || typeof doc !== 'object' || !Array.isArray(doc.groups)) continue;
    assert.deepEqual(JSON.parse(core.serialize(doc)), doc, `${f}: values survive`);
    stable++;
    // Only files in Icon Composer's own layout can be byte-identical: `"key" : value`,
    // one item per line, keys sorted. Hand-written files are covered by the value check above.
    const sorted = (v) => !v || typeof v !== 'object' || (Array.isArray(v) ? v.every(sorted) : Object.keys(v).join() === Object.keys(v).sort().join() && Object.values(v).every(sorted));
    if (!raw.includes('" : ') || /: [[{] \S/.test(raw) || !sorted(doc)) continue;
    canonical++;
    if (core.serialize(doc) !== raw.replace(/\r\n/g, '\n').trimEnd()) bad.push(f);
  }
  console.log(`corpus: ${stable} files keep their values, ${canonical - bad.length}/${canonical} canonical files are byte-identical`);
  assert.ok(stable > 0, 'corpus folder has icon.json files');
  assert.deepEqual(bad, []);
});

test('setValue changes one variant and nothing else', () => {
  const g = { opacity: 0.8, name: 'G' };
  core.setValue(g, 'opacity', 0.5);
  assert.deepEqual(g, { opacity: 0.5, name: 'G' }, 'unscoped edit keeps the plain key');
  core.setValue(g, 'opacity', 0.2, { appearance: 'dark' });
  assert.deepEqual(g, { name: 'G', 'opacity-specializations': [{ value: 0.5 }, { appearance: 'dark', value: 0.2 }] }, 'the old value becomes the base entry');
  core.setValue(g, 'opacity', 0.6);
  assert.equal(g['opacity-specializations'][0].value, 0.6);
  assert.equal(core.resolve(g, 'opacity', { appearance: 'dark' }), 0.2);
  core.clearValue(g, 'opacity', { appearance: 'dark' });
  assert.deepEqual(g, { name: 'G', opacity: 0.6 }, 'collapses back to the plain key');

  // a hand-written file with both forms ends up with one
  const both = { opacity: 0.9, 'opacity-specializations': [{ appearance: 'dark', value: 0.3 }] };
  core.setValue(both, 'opacity', 0.7);
  assert.deepEqual(both, { 'opacity-specializations': [{ value: 0.7 }, { appearance: 'dark', value: 0.3 }] });
  const shadowed = { opacity: 0.9, 'opacity-specializations': [{ value: 0.5 }] };
  core.setValue(shadowed, 'opacity', 0.2, { appearance: 'dark' });
  assert.deepEqual(shadowed, { 'opacity-specializations': [{ value: 0.5 }, { appearance: 'dark', value: 0.2 }] }, 'the base entry already outranked the plain key');
});

// Every opened tag closes, in order. Enough to catch template mistakes without an XML parser.
function assertBalanced(svg) {
  const stack = [];
  for (const m of svg.matchAll(/<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|[^>"])*?)(\/?)>/g)) {
    if (m[1]) assert.equal(stack.pop(), m[2], `unexpected </${m[2]}>`);
    else if (!m[4]) stack.push(m[2]);
  }
  assert.deepEqual(stack, []);
}

test('render draws the layers it should', () => {
  const { doc, assets } = sample();
  const svg = core.render(doc, assets, { size: 512 });
  assertBalanced(svg);
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="512" height="512" viewBox="0 0 1024 1024">/);
  assert.ok(svg.includes('<filter'), 'glass effects are on by default');

  const flat = core.render(doc, assets, { effects: false });
  assertBalanced(flat);
  assert.ok(!flat.includes('<filter') && !flat.includes('<use'), 'effects off means plain artwork');
  assert.equal((flat.match(/<image /g) || []).length, 4, 'one image per layer');

  const hidden = clone(doc);
  hidden.groups[0].hidden = true;
  hidden.groups[1].layers[0]['hidden-specializations'] = [{ appearance: 'dark', value: true }];
  assert.equal((core.render(hidden, assets, { effects: false }).match(/<image /g) || []).length, 3);
  assert.equal((core.render(hidden, assets, { effects: false, appearance: 'dark' }).match(/<image /g) || []).length, 2);

  const watch = core.render(doc, assets, { platform: 'watchOS' });
  assertBalanced(watch);
  assert.ok(watch.includes('viewBox="0 0 1088 1088"') && watch.includes('<circle cx="544" cy="544" r="544"/>'));

  // 440pt tile moved +150,+150 on a 1024 canvas: top-left corner at 512 + 150 - 220
  assert.ok(flat.includes('<image x="442" y="442" width="440" height="440"'));
  assert.ok(flat.includes('#f5f2ff'), 'light background gradient');
  assert.ok(core.render(doc, assets, { effects: false, appearance: 'dark' }).includes('#262956'), 'dark background gradient');

  assert.equal(core.render(doc, assets, { effects: undefined, size: undefined }), core.render(doc, assets), 'undefined options keep their defaults');
  const moved = clone(doc);
  moved.groups[1].position = { scale: 0.5, 'translation-in-points': [40, -60] };
  assert.match(core.render(moved, assets), /<mask id="g-gm1"[^>]*><g transform="translate\(552 452\) scale\(0.5\) translate\(-512 -512\)">/, 'frost follows a moved group');
  for (const mono of core.MONO_MODES) assertBalanced(core.render(doc, assets, { appearance: 'tinted', mono }));
  assertBalanced(core.renderSheet(doc, assets));
});

test('a layer fill recolours the artwork through its alpha', () => {
  const { doc, assets } = sample();
  const d = clone(doc);
  d.groups[0].layers[0].fill = { solid: 'srgb:1,0,0,1' };
  const svg = core.render(d, assets, { effects: false });
  assert.match(svg, /<mask id="g-m\d+"[^>]*style="mask-type:alpha">/);
  assert.match(svg, /<rect [^>]*fill="#ff0000"[^>]*mask="url\(#g-m\d+\)"/);
});

test('hostile values in a file cannot inject markup into the preview', () => {
  const { doc, assets } = sample();
  const d = clone(doc);
  const evil = '"><script>alert(1)</script><g x="';
  d.groups[0]['blend-mode'] = evil; d.groups[0].layers[0]['blend-mode'] = evil;
  d.groups[0].opacity = evil; d.groups[0].name = evil; d.groups[0].layers[0].name = evil;
  d.groups[0].layers[0].position = { scale: evil, 'translation-in-points': [evil, evil] };
  d.groups[1].shadow = { kind: evil, opacity: evil }; d.groups[1].specular = evil; d.groups[1]['blur-material'] = evil;
  d.groups[1].translucency = { enabled: true, value: evil };
  d['fill-specializations'] = [{ value: { 'linear-gradient': [evil, evil], orientation: { start: { x: evil, y: evil }, stop: { x: evil, y: evil } } } }];
  d.groups[2].layers[0].fill = { solid: evil };
  for (const opts of [{}, { appearance: 'tinted', mono: evil, tint: evil }, { platform: evil, appearance: evil }]) {
    const svg = core.render(d, assets, opts);
    assert.ok(!svg.includes('<script') && !svg.includes('alert(1)'), 'no injected markup');
    assertBalanced(svg);
  }
  assert.ok(errors(d, Object.keys(assets)).length > 5, 'and the validator flags the bad values');
});

test('image sizes', () => {
  assert.deepEqual(core.svgSize('<svg xmlns="x" viewBox="0 0 284.99 262.67">'), { width: 284.99, height: 262.67 });
  assert.deepEqual(core.svgSize('<?xml version="1.0"?><svg width="335px" height="96px" viewBox="0 0 335 96">'), { width: 335, height: 96 });
  assert.equal(core.svgSize('<svg>'), null);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  assert.deepEqual(core.rasterSize(png), { width: 1, height: 1 });
});

test('cli: new, validate, render, format', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'glaze test '));
  const quiet = (argv) => { const log = console.log; const err = console.error; console.log = console.error = () => {}; try { return main(argv); } finally { console.log = log; console.error = err; } };
  try {
    const out = path.join(tmp, 'My App.icon');
    const art = (n) => path.join(SAMPLE, 'Assets', n);
    assert.equal(quiet(['new', out, '--layer', art('1-tile-back.svg'), '--layer', art('4-spark.svg'), '--gradient', '#112233,#000000']), 0);
    const made = loadIcon(out);
    assert.deepEqual(made.doc.groups.map((g) => g.layers[0]['image-name']), ['4-spark.svg', '1-tile-back.svg'], 'last --layer is front-most, so first in the file');
    assert.equal(quiet(['validate', out]), 0);
    assert.equal(quiet(['render', out, '-o', path.join(tmp, 'p.svg'), '--appearance', 'dark']), 0);
    assert.ok(fs.readFileSync(path.join(tmp, 'p.svg'), 'utf8').startsWith('<svg '));
    assert.equal(quiet(['format', out]), 0);
    // switches may come before values and paths
    assert.equal(quiet(['render', out, '--sheet', '-o', path.join(tmp, 's.svg')]), 0);
    assert.equal(quiet(['render', '--grid', out, '--json', '-o', path.join(tmp, 'g.svg')]), 0);
    assert.ok(fs.readFileSync(path.join(tmp, 's.svg'), 'utf8').includes('Tinted dark'));
    // a byte-order mark, as Windows PowerShell writes, is not an error
    const jsonPath = path.join(out, 'icon.json');
    fs.writeFileSync(jsonPath, '﻿' + fs.readFileSync(jsonPath, 'utf8'));
    assert.equal(quiet(['validate', out]), 0);
    fs.writeFileSync(path.join(out, 'icon.json'), JSON.stringify(Object.assign(made.doc, { groups: [{ layers: [{ 'image-name': 'nope.svg', name: 'x' }] }] })));
    assert.equal(quiet(['validate', out]), 1, 'errors give a non-zero exit code');
    assert.equal(quiet(['new', out, '--layer', art('4-spark.svg')]), 2, 'refuses to overwrite');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
