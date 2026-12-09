/*
 * Glaze core: read, check, describe, write and preview Icon Composer `.icon` documents.
 *
 * One file, no dependencies. Loads as a classic <script> in the app (file:// safe)
 * and as a CommonJS module in Node (CLI and tests).
 *
 * The file format knowledge here is empirical: it comes from an MIT-licensed `.icon`
 * in Apple's sample code and from 198 public icon.json files, not from Apple's tools.
 * The renderer is an independent approximation built from SVG filters. It is a preview,
 * not the system's Liquid Glass renderer. Xcode and real devices are authoritative.
 */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- vocabulary

  const APPEARANCES = ['light', 'dark', 'tinted'];
  const IDIOMS = ['square', 'iOS', 'macOS', 'watchOS'];
  const PLATFORMS = ['iOS', 'macOS', 'watchOS'];
  const BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'hard-light',
    'soft-light', 'plus-darker', 'plus-lighter'];
  const SHADOW_KINDS = ['neutral', 'layer-color', 'none'];
  const LIGHTING = ['individual', 'combined'];
  const COLOR_SPACES = { 'srgb': 4, 'extended-srgb': 4, 'display-p3': 4, 'linear-srgb': 4,
    'extended-linear-srgb': 4, 'gray': 2, 'extended-gray': 2 };
  const DOC_FILLS = ['automatic', 'system-light', 'system-dark'];
  const LAYER_FILLS = ['automatic', 'none'];

  // Keys Icon Composer itself writes, per level. `spec: true` means `<key>-specializations` is valid too.
  const SCHEMA = {
    doc: {
      'fill': { spec: true }, 'groups': {}, 'supported-platforms': {},
      'color-space-for-untagged-svg-colors': {}, 'features': {},
    },
    group: {
      'name': {}, 'layers': {}, 'hidden': { spec: true }, 'opacity': { spec: true },
      'blend-mode': { spec: true }, 'blur-material': { spec: true }, 'lighting': { spec: true },
      'shadow': { spec: true }, 'specular': { spec: true }, 'translucency': { spec: true },
      'refractivity': { spec: true }, 'position': { spec: true },
    },
    layer: {
      'name': {}, 'image-name': { spec: true }, 'hidden': { spec: true }, 'opacity': { spec: true },
      'blend-mode': { spec: true }, 'fill': { spec: true }, 'glass': { spec: true },
      'position': { spec: true },
    },
  };

  // Keys that show up in hand-written files but that Icon Composer never writes.
  const NOT_REAL = {
    'blur': 'use "blur-material" (a number from 0 to 1, or null)',
    'refractivity-strength': 'use "refractivity": { "enabled", "strength", "depth" }',
    'refractivity-depth': 'use "refractivity": { "enabled", "strength", "depth" }',
    'specular-highlight-placement': 'use "specular": "inside" (needs "features": ["specular-location"])',
  };

  // What this tool assumes when a key is absent. Chosen to match what Icon Composer
  // writes for a freshly imported layer; the real defaults are not documented.
  const DEFAULTS = {
    group: {
      'hidden': false, 'opacity': 1, 'blend-mode': 'normal', 'blur-material': null,
      'lighting': 'individual', 'shadow': { kind: 'neutral', opacity: 0.5 }, 'specular': true,
      'translucency': { enabled: false, value: 0.5 },
      'refractivity': { enabled: false, strength: 0, depth: 0 },
      'position': { 'scale': 1, 'translation-in-points': [0, 0] },
    },
    layer: {
      'hidden': false, 'opacity': 1, 'blend-mode': 'normal', 'fill': 'automatic', 'glass': true,
      'position': { 'scale': 1, 'translation-in-points': [0, 0] }, 'image-name': null,
    },
    doc: { 'fill': 'automatic' },
  };

  const CANVAS = { square: 1024, circle: 1088 };

  // ---------------------------------------------------------------- colour

  /** "display-p3:0.5,0.2,0.6,1" -> { space, values:[...], alpha } or null. */
  function parseColor(str) {
    if (typeof str !== 'string') return null;
    const i = str.indexOf(':');
    if (i < 0) return null;
    const space = str.slice(0, i);
    const n = COLOR_SPACES[space];
    if (!n) return null;
    const parts = str.slice(i + 1).split(',').map(Number);
    if (parts.length !== n || parts.some((v) => !Number.isFinite(v))) return null;
    const alpha = parts[n - 1];
    const values = n === 2 ? [parts[0], parts[0], parts[0]] : parts.slice(0, 3);
    return { space, values, alpha };
  }

  function formatColor(space, values, alpha) {
    const f = (v) => Number(v).toFixed(5);
    if (COLOR_SPACES[space] === 2) return `${space}:${f(values[0])},${f(alpha)}`;
    return `${space}:${values.slice(0, 3).map(f).join(',')},${f(alpha)}`;
  }

  const srgbToLinear = (v) => { const a = Math.abs(v); return Math.sign(v) * (a <= 0.04045 ? a / 12.92 : Math.pow((a + 0.055) / 1.055, 2.4)); };
  const linearToSrgb = (v) => { const a = Math.abs(v); return Math.sign(v) * (a <= 0.0031308 ? a * 12.92 : 1.055 * Math.pow(a, 1 / 2.4) - 0.055); };
  // Display P3 (D65) linear -> sRGB linear.
  const P3_TO_SRGB = [[1.2249401, -0.2249404, 0], [-0.0420569, 1.0420571, 0], [-0.0196376, -0.0786361, 1.0982735]];

  /** Any supported colour -> sRGB { r, g, b, a } with r/g/b clamped to 0..1 (wide gamut is clipped). */
  function toSrgb(color) {
    const c = typeof color === 'string' ? parseColor(color) : color;
    if (!c) return { r: 0, g: 0, b: 0, a: 1 };
    let [r, g, b] = c.values;
    if (c.space === 'display-p3') {
      const lin = [r, g, b].map(srgbToLinear); // P3 uses the sRGB transfer curve
      [r, g, b] = P3_TO_SRGB.map((row) => linearToSrgb(row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2]));
    } else if (c.space === 'linear-srgb' || c.space === 'extended-linear-srgb') {
      [r, g, b] = [r, g, b].map(linearToSrgb);
    }
    const clamp = (v) => Math.min(1, Math.max(0, v));
    return { r: clamp(r), g: clamp(g), b: clamp(b), a: clamp(c.alpha) };
  }

  const hex2 = (v) => Math.round(v * 255).toString(16).padStart(2, '0');
  function toHex(color) { const c = toSrgb(color); return `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`; }
  function toCss(color) {
    const c = toSrgb(color);
    const n = (v) => Math.round(v * 255);
    return c.a >= 1 ? toHex(color) : `rgba(${n(c.r)},${n(c.g)},${n(c.b)},${+c.a.toFixed(4)})`;
  }
  /** "#rrggbb" (+ alpha) -> "srgb:r,g,b,a" */
  function hexToColor(hex, alpha = 1) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex).trim());
    if (!m) return null;
    return formatColor('srgb', m.slice(1, 4).map((h) => parseInt(h, 16) / 255), alpha);
  }
  function mix(color, other, t) {
    const a = toSrgb(color); const b = toSrgb(other);
    return { space: 'srgb', values: [a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t], alpha: a.a };
  }

  // ---------------------------------------------------------------- specializations

  /** Normalise a preview context. platform: iOS | macOS | watchOS, appearance: light | dark | tinted. */
  function context(ctx) {
    const c = ctx || {};
    return { platform: PLATFORMS.includes(c.platform) ? c.platform : 'iOS',
      appearance: APPEARANCES.includes(c.appearance) ? c.appearance : 'light' };
  }

  function score(entry, ctx) {
    let s = 0;
    if (entry.appearance !== undefined) {
      if (entry.appearance !== ctx.appearance) return -1;
      s += 4;
    }
    if (entry.idiom !== undefined) {
      if (entry.idiom === ctx.platform) s += 2;
      else if (entry.idiom === 'square' && ctx.platform !== 'watchOS') s += 1;
      else return -1;
    }
    return s;
  }

  /**
   * Value of `key` on `obj` for a context: the best matching `<key>-specializations` entry,
   * else the plain key, else the tool default. Assumption: an entry with no appearance and
   * no idiom is the base value and wins over the plain key when both exist.
   */
  function resolve(obj, key, ctx, fallback) {
    const entry = pickEntry(obj, key, ctx);
    if (entry) return entry.value;
    if (obj && key in obj) return obj[key];
    return fallback;
  }

  /** The `<key>-specializations` entry that wins for a context, or null. */
  function pickEntry(obj, key, ctx) {
    const c = context(ctx);
    const list = obj && obj[key + '-specializations'];
    if (!Array.isArray(list)) return null;
    let best = null; let bestScore = -1;
    for (const e of list) {
      if (!e || typeof e !== 'object' || !('value' in e)) continue;
      const s = score(e, c);
      if (s > bestScore) { best = e; bestScore = s; }
    }
    return best;
  }

  const resolveGroup = (g, key, ctx) => resolve(g, key, ctx, DEFAULTS.group[key]);
  const resolveLayer = (l, key, ctx) => resolve(l, key, ctx, DEFAULTS.layer[key]);

  /** Does the document target this platform? */
  function supportsPlatform(doc, platform) {
    const sp = (doc && doc['supported-platforms']) || {};
    if (platform === 'watchOS') return Array.isArray(sp.circles) && sp.circles.includes('watchOS');
    if (sp.squares === 'shared') return true;
    return Array.isArray(sp.squares) && sp.squares.includes(platform);
  }

  // ---------------------------------------------------------------- validation

  function validate(doc, assetNames) {
    const out = [];
    const add = (level, path, message) => out.push({ level, path, message });
    const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
    if (!isObj(doc)) { add('error', '$', 'icon.json must be a JSON object'); return out; }

    const checkColor = (v, path) => {
      if (!parseColor(v)) add('error', path, `not a colour: ${JSON.stringify(v)}. Expected "<space>:r,g,b,a" (${Object.keys(COLOR_SPACES).join(', ')}); gray spaces take "white,alpha"`);
    };
    const unit = (v, path, what) => {
      if (typeof v !== 'number' || !Number.isFinite(v)) add('error', path, `${what} must be a number`);
      else if (v < 0 || v > 1) add('warning', path, `${what} is ${v}; Icon Composer writes values from 0 to 1`);
    };
    const checkFill = (v, path, level) => {
      const names = level === 'doc' ? DOC_FILLS : LAYER_FILLS;
      if (typeof v === 'string') {
        // "system-light" on a layer exists in one real file, so only warn.
        if (!names.includes(v)) add(DOC_FILLS.concat(LAYER_FILLS).includes(v) ? 'warning' : 'error', path, `fill ${JSON.stringify(v)} is not one of ${names.join(', ')}`);
        return;
      }
      if (!isObj(v)) { add('error', path, 'fill must be a string or an object'); return; }
      const kinds = ['solid', 'automatic-gradient', 'linear-gradient'].filter((k) => k in v);
      if (kinds.length !== 1) { add('error', path, 'fill object needs exactly one of "solid", "automatic-gradient", "linear-gradient"'); return; }
      if (kinds[0] === 'linear-gradient') {
        if (!Array.isArray(v['linear-gradient']) || v['linear-gradient'].length !== 2) add('error', path + '.linear-gradient', 'must be an array of exactly two colours (from, to)');
        else v['linear-gradient'].forEach((c, i) => checkColor(c, `${path}.linear-gradient[${i}]`));
        const o = v.orientation;
        if (o !== undefined) {
          for (const end of ['start', 'stop']) {
            if (!isObj(o) || !isObj(o[end]) || typeof o[end].x !== 'number' || typeof o[end].y !== 'number') add('error', `${path}.orientation.${end}`, 'must be { "x": number, "y": number } in unit coordinates');
          }
        }
      } else checkColor(v[kinds[0]], `${path}.${kinds[0]}`);
      for (const k of Object.keys(v)) if (!['solid', 'automatic-gradient', 'linear-gradient', 'orientation'].includes(k)) add('warning', `${path}.${k}`, 'unknown key in fill');
    };
    const checkPosition = (v, path) => {
      if (!isObj(v)) { add('error', path, 'position must be an object'); return; }
      if (typeof v.scale !== 'number' || !(v.scale > 0)) add('error', path + '.scale', 'scale must be a number greater than 0');
      const t = v['translation-in-points'];
      if (!Array.isArray(t) || t.length !== 2 || t.some((n) => typeof n !== 'number')) add('error', path + '.translation-in-points', 'must be [x, y] in points from the canvas centre (y grows downward)');
    };
    const oneOf = (list, what) => (v, path) => { if (!list.includes(v)) add('error', path, `${what} ${JSON.stringify(v)} is not one of ${list.join(', ')}`); };
    const bool = (what) => (v, path) => { if (typeof v !== 'boolean') add('error', path, `${what} must be true or false`); };

    const checkers = {
      'doc.fill': (v, p) => checkFill(v, p, 'doc'),
      'layer.fill': (v, p) => checkFill(v, p, 'layer'),
      'group.hidden': bool('hidden'), 'layer.hidden': bool('hidden'), 'layer.glass': bool('glass'),
      'group.opacity': (v, p) => unit(v, p, 'opacity'), 'layer.opacity': (v, p) => unit(v, p, 'opacity'),
      'group.blend-mode': oneOf(BLEND_MODES, 'blend-mode'), 'layer.blend-mode': oneOf(BLEND_MODES, 'blend-mode'),
      'group.lighting': oneOf(LIGHTING, 'lighting'),
      'group.blur-material': (v, p) => { if (v !== null) unit(v, p, 'blur-material'); },
      'group.specular': (v, p) => {
        if (typeof v === 'boolean') return;
        if (!['inside', 'outside'].includes(v)) add('error', p, 'specular must be true, false, "inside" or "outside"');
        else if (!(Array.isArray(doc.features) && doc.features.includes('specular-location'))) add('info', p, `specular ${JSON.stringify(v)}: most files that place the highlight also list "specular-location" in the top-level "features" array`);
      },
      'group.shadow': (v, p) => {
        if (!isObj(v)) { add('error', p, 'shadow must be { "kind", "opacity" }'); return; }
        oneOf(SHADOW_KINDS, 'shadow kind')(v.kind, p + '.kind'); unit(v.opacity, p + '.opacity', 'shadow opacity');
      },
      'group.translucency': (v, p) => {
        if (!isObj(v)) { add('error', p, 'translucency must be { "enabled", "value" }'); return; }
        bool('translucency.enabled')(v.enabled, p + '.enabled'); unit(v.value, p + '.value', 'translucency value');
      },
      'group.refractivity': (v, p) => {
        if (!isObj(v)) { add('error', p, 'refractivity must be { "enabled", "strength", "depth" }'); return; }
        bool('refractivity.enabled')(v.enabled, p + '.enabled');
        for (const k of ['strength', 'depth']) if (typeof v[k] !== 'number') add('error', `${p}.${k}`, `refractivity ${k} must be a number`);
      },
      'group.position': checkPosition, 'layer.position': checkPosition,
      'layer.image-name': (v, p) => {
        if (typeof v !== 'string' || !v) { add('error', p, 'image-name must be a file name inside Assets/'); return; }
        if (/[\\/]/.test(v)) add('error', p, 'image-name is a bare file name, not a path');
        const ext = (/\.([^.]+)$/.exec(v) || [])[1];
        if (!ext) add('warning', p, 'image-name has no file extension');
        else if (!['svg', 'png'].includes(ext.toLowerCase())) add('warning', p, `.${ext} layers are unusual; Apple recommends SVG, or PNG where SVG cannot express the artwork`);
        if (assetNames && !assetNames.includes(v)) add('error', p, `Assets/${v} does not exist${assetNames.some((a) => a.toLowerCase() === v.toLowerCase()) ? ' (file names are case sensitive)' : ''}`);
      },
    };

    const checkLevel = (obj, level, path) => {
      const schema = SCHEMA[level];
      for (const key of Object.keys(obj)) {
        const isSpec = key.endsWith('-specializations');
        const base = isSpec ? key.slice(0, -'-specializations'.length) : key;
        const known = schema[base];
        if (!known || (isSpec && !known.spec)) {
          add('warning', `${path}.${key}`, NOT_REAL[key] ? `"${key}" is not written by Icon Composer and is probably ignored; ${NOT_REAL[key]}` : `unknown key "${key}"; it will be kept as is, but may be ignored by Xcode`);
          continue;
        }
        const check = checkers[`${level}.${base}`];
        if (!isSpec) { if (check) check(obj[key], `${path}.${key}`); continue; }
        const list = obj[key];
        if (!Array.isArray(list)) { add('error', `${path}.${key}`, 'specializations must be an array of { appearance?, idiom?, value }'); continue; }
        const seen = new Set();
        list.forEach((e, i) => {
          const p = `${path}.${key}[${i}]`;
          if (!isObj(e) || !('value' in e)) { add('error', p, 'each specialization needs a "value"'); return; }
          if ('appearance' in e && !APPEARANCES.includes(e.appearance)) add('error', p + '.appearance', `appearance ${JSON.stringify(e.appearance)} is not one of ${APPEARANCES.join(', ')}`);
          if ('idiom' in e && !IDIOMS.includes(e.idiom)) add('error', p + '.idiom', `idiom ${JSON.stringify(e.idiom)} is not one of ${IDIOMS.join(', ')}`);
          const id = `${e.appearance || ''}|${e.idiom || ''}`;
          if (seen.has(id)) add('warning', p, 'duplicate specialization for the same appearance and idiom; only the first is used');
          seen.add(id);
          for (const k of Object.keys(e)) if (!['appearance', 'idiom', 'value'].includes(k)) add('warning', `${p}.${k}`, 'unknown key in specialization');
          if (check) check(e.value, p + '.value');
        });
        if (base in obj) add('warning', `${path}.${key}`, `both "${base}" and "${key}" are present; Icon Composer writes one or the other`);
      }
    };

    checkLevel(doc, 'doc', '$');

    const sp = doc['supported-platforms'];
    if (!isObj(sp)) add('error', '$.supported-platforms', 'required: { "squares": "shared" | ["iOS", "macOS"], "circles": ["watchOS"] }');
    else {
      if ('squares' in sp && sp.squares !== 'shared' && !(Array.isArray(sp.squares) && sp.squares.length && sp.squares.every((s) => ['iOS', 'macOS'].includes(s)))) add('error', '$.supported-platforms.squares', 'must be "shared" or a list drawn from "iOS", "macOS"');
      if ('circles' in sp && !(Array.isArray(sp.circles) && sp.circles.every((s) => s === 'watchOS'))) add('error', '$.supported-platforms.circles', 'must be ["watchOS"]');
      if (!('squares' in sp) && !('circles' in sp)) add('error', '$.supported-platforms', 'lists no platform');
    }
    if ('features' in doc && !(Array.isArray(doc.features) && doc.features.every((f) => typeof f === 'string'))) add('error', '$.features', 'must be an array of strings');

    if (!Array.isArray(doc.groups)) { add('error', '$.groups', 'required: an array of groups, front-most first'); return out; }
    if (doc.groups.length === 0) add('warning', '$.groups', 'the icon has no groups, so only the background fill will show');
    if (doc.groups.length > 4) add('warning', '$.groups', `${doc.groups.length} groups; Apple's guidance is a maximum of four`);
    const used = new Set();
    doc.groups.forEach((g, gi) => {
      const gp = `$.groups[${gi}]`;
      if (!isObj(g)) { add('error', gp, 'group must be an object'); return; }
      checkLevel(g, 'group', gp);
      if (!Array.isArray(g.layers)) { add('error', gp + '.layers', 'required: an array of layers, front-most first'); return; }
      if (g.layers.length === 0) add('warning', gp + '.layers', 'group has no layers');
      g.layers.forEach((l, li) => {
        const lp = `${gp}.layers[${li}]`;
        if (!isObj(l)) { add('error', lp, 'layer must be an object'); return; }
        checkLevel(l, 'layer', lp);
        if (typeof l.name !== 'string' || !l.name) add('warning', lp + '.name', 'layer has no name');
        if (!('image-name' in l) && !('image-name-specializations' in l)) add('warning', lp, 'layer has no image-name, so it draws nothing');
        if (typeof l['image-name'] === 'string') used.add(l['image-name']);
        for (const e of (Array.isArray(l['image-name-specializations']) ? l['image-name-specializations'] : [])) if (e && typeof e.value === 'string') used.add(e.value);
      });
    });
    if (assetNames) for (const a of assetNames) if (!used.has(a)) add('info', '$', `Assets/${a} is not used by any layer`);
    return out;
  }

  /** Warnings about the artwork itself. `text` is the SVG source of one layer. */
  function lintSvg(name, text) {
    const out = [];
    const add = (message) => out.push({ level: 'warning', path: `Assets/${name}`, message });
    if (/<text[\s>]/i.test(text)) add('contains <text>; SVG does not carry fonts, convert text to outlines');
    if (/<image[\s>]/i.test(text)) add('embeds a raster image, so this layer will not scale cleanly');
    if (/<filter[\s>]/i.test(text)) add('uses an SVG filter; remove blurs and shadows from artwork and add them as Liquid Glass settings instead');
    if (/<(mask|foreignObject|script|animate\w*)[\s>]/i.test(text)) add('uses SVG features (mask / foreignObject / script / animation) that icon tooling may not support; export this layer as PNG if it renders wrongly');
    if (!/viewBox\s*=|<svg[^>]*\swidth\s*=/i.test(text)) add('has no viewBox or width/height, so its size is undefined');
    return out;
  }

  // ---------------------------------------------------------------- image sizes

  /** Intrinsic size in points of an SVG source, or null. */
  function svgSize(text) {
    const tag = /<svg\b[^>]*>/i.exec(text);
    if (!tag) return null;
    const attr = (n) => { const m = new RegExp(`\\s${n}\\s*=\\s*["']([^"']+)["']`, 'i').exec(tag[0]); return m ? m[1] : null; };
    const len = (v) => { const m = /^\s*([0-9.eE+-]+)\s*(px|pt)?\s*$/.exec(v || ''); return m ? parseFloat(m[1]) : NaN; };
    let w = len(attr('width')); let h = len(attr('height'));
    const vb = (attr('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (vb.length === 4 && vb.every(Number.isFinite)) {
      if (!Number.isFinite(w)) w = vb[2];
      if (!Number.isFinite(h)) h = vb[3];
    }
    return Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 ? { width: w, height: h } : null;
  }

  /** Pixel size of a PNG or JPEG from its bytes (Uint8Array / Buffer), or null. */
  function rasterSize(bytes) {
    const b = bytes;
    if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
      const u32 = (o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
      return { width: u32(16), height: u32(20) };
    }
    if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
      let o = 2;
      while (o + 9 < b.length) {
        if (b[o] !== 0xff) { o++; continue; }
        const marker = b[o + 1];
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: (b[o + 7] << 8) | b[o + 8], height: (b[o + 5] << 8) | b[o + 6] };
        o += 2 + ((b[o + 2] << 8) | b[o + 3]);
      }
    }
    return null;
  }

  const MIME = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
  function mimeFor(name) { return MIME[((/\.([^.]+)$/.exec(name) || [])[1] || '').toLowerCase()] || null; }

  // ---------------------------------------------------------------- describe

  /** The document flattened for one platform + appearance: what will actually be drawn. */
  function describe(doc, ctx) {
    const c = context(ctx);
    return {
      platform: c.platform, appearance: c.appearance, supported: supportsPlatform(doc, c.platform),
      canvas: c.platform === 'watchOS' ? CANVAS.circle : CANVAS.square,
      fill: resolve(doc, 'fill', c, DEFAULTS.doc.fill),
      groups: (doc.groups || []).map((g, i) => {
        const o = { name: g.name || `Group ${i + 1}` };
        for (const k of Object.keys(DEFAULTS.group)) o[k] = resolveGroup(g, k, c);
        o.layers = (g.layers || []).map((l, j) => {
          const lo = { name: l.name || `Layer ${j + 1}` };
          for (const k of Object.keys(DEFAULTS.layer)) lo[k] = resolveLayer(l, k, c);
          return lo;
        });
        return o;
      }),
    };
  }

  // ---------------------------------------------------------------- write

  // Icon Composer prints tiny numbers the C way (1.1e-05); JavaScript would print 0.000011.
  function formatNumber(v) {
    if (!Number.isFinite(v)) return 'null';
    if (v !== 0 && Math.abs(v) < 1e-4) return v.toExponential().replace(/e([+-])(\d)$/, 'e$10$2');
    return JSON.stringify(v);
  }

  /** JSON in the layout Icon Composer writes: sorted keys, `"key" : value`, two-space indent. */
  function serialize(value) {
    const out = (v, ind) => {
      if (typeof v === 'number') return formatNumber(v);
      if (v === null || typeof v !== 'object') return JSON.stringify(v);
      const next = ind + '  ';
      if (Array.isArray(v)) return v.length ? `[\n${v.map((x) => next + out(x, next)).join(',\n')}\n${ind}]` : '[\n\n' + ind + ']';
      const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
      return keys.length ? `{\n${keys.map((k) => `${next}${JSON.stringify(k)} : ${out(v[k], next)}`).join(',\n')}\n${ind}}` : '{\n\n' + ind + '}';
    };
    return out(value, '');
  }

  function newDocument() {
    return {
      'fill': { 'automatic-gradient': 'extended-srgb:0.00000,0.47843,1.00000,1.00000' },
      'groups': [],
      'supported-platforms': { 'circles': ['watchOS'], 'squares': 'shared' },
    };
  }
  function newGroup(name) {
    const g = { 'layers': [], 'shadow': { 'kind': 'neutral', 'opacity': 0.5 }, 'translucency': { 'enabled': true, 'value': 0.5 } };
    if (name) g.name = name;
    return g;
  }
  function newLayer(imageName) {
    return { 'image-name': imageName, 'name': imageName.replace(/\.[^.]+$/, '') };
  }

  /**
   * Set `key` for one variant without disturbing the others.
   * scope: {} = every variant, or { appearance } / { idiom } / both.
   */
  function setValue(obj, key, value, scope) {
    const s = scope || {};
    const specKey = key + '-specializations';
    const scoped = s.appearance !== undefined || s.idiom !== undefined;
    if (!scoped && !Array.isArray(obj[specKey])) { obj[key] = value; return; }
    let list = obj[specKey];
    if (!Array.isArray(list)) list = obj[specKey] = [];
    // One form only: a plain key next to a list becomes the list's base entry.
    if (key in obj) {
      if (!list.some((e) => e && e.appearance === undefined && e.idiom === undefined)) list.unshift({ value: obj[key] });
      delete obj[key];
    }
    const match = (e) => e.appearance === s.appearance && e.idiom === s.idiom;
    const hit = list.find(match);
    if (hit) hit.value = value;
    else {
      const e = {};
      if (s.appearance !== undefined) e.appearance = s.appearance;
      if (s.idiom !== undefined) e.idiom = s.idiom;
      e.value = value;
      list.push(e);
    }
  }

  /** Remove a variant override. Collapses back to the plain key when only the base entry is left. */
  function clearValue(obj, key, scope) {
    const s = scope || {};
    const specKey = key + '-specializations';
    if (!Array.isArray(obj[specKey])) return;
    obj[specKey] = obj[specKey].filter((e) => !(e.appearance === s.appearance && e.idiom === s.idiom));
    const list = obj[specKey];
    if (list.length === 0) delete obj[specKey];
    else if (list.length === 1 && list[0].appearance === undefined && list[0].idiom === undefined) { obj[key] = list[0].value; delete obj[specKey]; }
  }

  // ---------------------------------------------------------------- render

  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const num = (v) => +(+v).toFixed(3);

  /** Superellipse outline, the rounded-square icon silhouette. */
  function squirclePath(size, inset) {
    const r = size / 2 - (inset || 0); const c = size / 2; const n = 5; const steps = 180; const pts = [];
    for (let i = 0; i < steps; i++) {
      const t = (i / steps) * Math.PI * 2; const ct = Math.cos(t); const st = Math.sin(t);
      pts.push(`${num(c + r * Math.sign(ct) * Math.pow(Math.abs(ct), 2 / n))},${num(c + r * Math.sign(st) * Math.pow(Math.abs(st), 2 / n))}`);
    }
    return `M${pts.join('L')}Z`;
  }

  // plus-darker / plus-lighter are close to these in CSS; the rest map one to one.
  const CSS_BLEND = { 'plus-darker': 'darken', 'plus-lighter': 'plus-lighter' };
  // Only known modes reach the markup: the value comes from a file and lands in a style attribute.
  const blendStyle = (mode) => (BLEND_MODES.includes(mode) && mode !== 'normal' ? `mix-blend-mode:${CSS_BLEND[mode] || mode};` : '');

  const MONO_MODES = ['clear-light', 'clear-dark', 'tinted-light', 'tinted-dark'];

  // Like Object.assign, but an option passed as undefined keeps its default.
  function withDefaults(defaults, opts) {
    const o = Object.assign({}, defaults);
    for (const k of Object.keys(opts || {})) if (opts[k] !== undefined) o[k] = opts[k];
    return o;
  }

  /**
   * Draw the icon as a standalone SVG string.
   *
   * assets: { "<file name>": { href, width, height } } with href a data: URL and the
   *         size in points (SVG user units, or pixels for rasters).
   * opts:   platform (iOS|macOS|watchOS), appearance (light|dark|tinted),
   *         mono (clear-light|clear-dark|tinted-light|tinted-dark, used when appearance is tinted),
   *         tint ("#rrggbb"), size (output px), effects (false = flat artwork), grid, id (prefix),
   *         backdrop (CSS colour drawn behind the shape; default none).
   */
  function render(doc, assets, opts) {
    const o = withDefaults({ size: 1024, effects: true, grid: false, id: 'g', tint: '#ff9f0a' }, opts);
    const ctx = context(o);
    const circle = ctx.platform === 'watchOS';
    const S = circle ? CANVAS.circle : CANVAS.square;
    const u = S / 1024; // effect sizes scale with the canvas
    const mono = ctx.appearance === 'tinted' ? (MONO_MODES.includes(o.mono) ? o.mono : 'tinted-dark') : null;
    const dark = ctx.appearance === 'dark' || mono === 'clear-dark' || mono === 'tinted-dark';
    const id = (s) => `${o.id}-${s}`;
    const defs = [];
    let uid = 0;

    defs.push(`<clipPath id="${id('shape')}">${circle ? `<circle cx="${S / 2}" cy="${S / 2}" r="${S / 2}"/>` : `<path d="${squirclePath(S)}"/>`}</clipPath>`);

    const gradient = (from, to, orient, units) => {
      const gid = id('grad' + uid++);
      const a = (orient && orient.start) || { x: 0.5, y: 0 }; const b = (orient && orient.stop) || { x: 0.5, y: 1 };
      const stop = (c, off) => { const s = toSrgb(c); return `<stop offset="${off}" stop-color="${toHex(c)}"${s.a < 1 ? ` stop-opacity="${num(s.a)}"` : ''}/>`; };
      defs.push(`<linearGradient id="${gid}" gradientUnits="${units || 'objectBoundingBox'}" x1="${num(a.x)}" y1="${num(a.y)}" x2="${num(b.x)}" y2="${num(b.y)}">${stop(from, 0)}${stop(to, 1)}</linearGradient>`);
      return `url(#${gid})`;
    };

    /** paint for a fill value, or null for automatic / none */
    const paint = (fill) => {
      if (!fill || typeof fill !== 'object') return null;
      if (fill.solid) return { fill: toHex(fill.solid), opacity: toSrgb(fill.solid).a };
      if (fill['automatic-gradient']) {
        const c = fill['automatic-gradient'];
        return { fill: gradient(mix(c, 'srgb:1,1,1,1', 0.28), mix(c, 'srgb:0,0,0,1', 0.12)), opacity: 1 };
      }
      if (Array.isArray(fill['linear-gradient']) && fill['linear-gradient'].length === 2) return { fill: gradient(fill['linear-gradient'][0], fill['linear-gradient'][1], fill.orientation), opacity: 1 };
      return null;
    };

    // ---- background
    const docFill = resolve(doc, 'fill', ctx, DEFAULTS.doc.fill);
    const SYSTEM = {
      'system-light': { 'linear-gradient': ['srgb:1,1,1,1', 'srgb:0.89,0.90,0.92,1'] },
      'system-dark': { 'linear-gradient': ['srgb:0.20,0.21,0.23,1', 'srgb:0.07,0.07,0.08,1'] },
    };
    let bgFill = typeof docFill === 'string' ? SYSTEM[docFill] || SYSTEM[dark ? 'system-dark' : 'system-light'] : docFill;
    let bgOpacity = 1;
    if (mono === 'clear-light') { bgFill = { solid: 'srgb:1,1,1,1' }; bgOpacity = 0.22; }
    if (mono === 'clear-dark') { bgFill = { solid: 'srgb:0.05,0.05,0.07,1' }; bgOpacity = 0.42; }
    if (mono === 'tinted-dark') bgFill = SYSTEM['system-dark'];
    if (mono === 'tinted-light') bgFill = { 'linear-gradient': [toHexColor(mix(hexToColor(o.tint), 'srgb:1,1,1,1', 0.72)), toHexColor(mix(hexToColor(o.tint), 'srgb:1,1,1,1', 0.5))] };
    const bg = paint(bgFill) || { fill: '#888', opacity: 1 };
    let body = `<rect width="${S}" height="${S}" fill="${bg.fill}" opacity="${num(bg.opacity * bgOpacity)}"/>`;

    // ---- one layer -> svg
    const layerSvg = (layer, group) => {
      const name = resolveLayer(layer, 'image-name', ctx);
      const asset = name && assets && assets[name];
      if (!asset) return { svg: '', glass: false };
      const pos = resolveLayer(layer, 'position', ctx) || DEFAULTS.layer.position;
      const t = pos['translation-in-points'] || [0, 0]; const sc = pos.scale || 1;
      const w = asset.width * sc; const h = asset.height * sc;
      const x = S / 2 + t[0] - w / 2; const y = S / 2 + t[1] - h / 2;
      const box = `x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}"`;
      const image = `<image ${box} href="${esc(asset.href)}" preserveAspectRatio="none"/>`;
      const fill = resolveLayer(layer, 'fill', ctx);
      const p = paint(fill);
      let svg = image;
      if (p || fill === 'none') {
        // Recolour through the artwork's alpha: the image becomes a mask over a painted rect.
        const mid = id('m' + uid++);
        defs.push(`<mask id="${mid}" maskUnits="userSpaceOnUse" x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" style="mask-type:alpha">${image}</mask>`);
        svg = fill === 'none'
          ? `<rect ${box} fill="#fff" opacity="0.1" mask="url(#${mid})"/>`
          : `<rect ${box} fill="${p.fill}" opacity="${num(p.opacity)}" mask="url(#${mid})"/>`;
      }
      const op = resolveLayer(layer, 'opacity', ctx);
      const style = blendStyle(resolveLayer(layer, 'blend-mode', ctx));
      if (op !== 1 || style) svg = `<g${op !== 1 ? ` opacity="${num(op)}"` : ''}${style ? ` style="${style}"` : ''}>${svg}</g>`;
      return { svg, glass: !!resolveLayer(layer, 'glass', ctx) };
    };

    // ---- glass: shadow under, rim light and sheen over
    const glassFilter = (g) => {
      const fid = id('f' + uid++);
      const shadow = g.shadow || DEFAULTS.group.shadow;
      const spec = g.specular;
      const prim = [];
      let under = '';
      if (o.effects && shadow.kind !== 'none' && shadow.opacity > 0) {
        if (shadow.kind === 'layer-color') {
          prim.push(`<feGaussianBlur in="SourceGraphic" stdDeviation="${num(16 * u)}" result="sb"/>`,
            `<feOffset in="sb" dy="${num(12 * u)}" result="so"/>`,
            `<feComponentTransfer in="so" result="shadow"><feFuncA type="linear" slope="${num(shadow.opacity * 0.9)}"/></feComponentTransfer>`);
        } else {
          prim.push(`<feGaussianBlur in="SourceAlpha" stdDeviation="${num(14 * u)}" result="sb"/>`,
            `<feOffset in="sb" dy="${num(10 * u)}" result="so"/>`,
            `<feFlood flood-color="#000" flood-opacity="${num(shadow.opacity * (dark ? 0.6 : 0.38))}"/>`,
            `<feComposite in2="so" operator="in" result="shadow"/>`);
        }
        under = '<feMergeNode in="shadow"/>';
      }
      let over = '';
      if (o.effects && spec) {
        const d = num(3 * u);
        const k = dark ? 0.75 : 1;
        // "outside" puts the rim just beyond the edge; everything else keeps it inside the shape.
        const src = spec === 'outside' ? 'grown' : 'SourceAlpha';
        if (spec === 'outside') prim.push(`<feMorphology in="SourceAlpha" operator="dilate" radius="${num(2.5 * u)}" result="grown"/>`);
        prim.push(
          // bright edge facing the light (top-left) ...
          `<feOffset in="${src}" dx="${d}" dy="${d}" result="o1"/>`,
          `<feComposite in="${src}" in2="o1" operator="out" result="e1"/>`,
          `<feGaussianBlur in="e1" stdDeviation="${num(1.1 * u)}" result="e1b"/>`,
          `<feFlood flood-color="#fff" flood-opacity="${num(0.62 * k)}"/><feComposite in2="e1b" operator="in" result="rim1"/>`,
          // ... and the softer bounce light on the opposite edge
          `<feOffset in="${src}" dx="-${d}" dy="-${d}" result="o2"/>`,
          `<feComposite in="${src}" in2="o2" operator="out" result="e2"/>`,
          `<feGaussianBlur in="e2" stdDeviation="${num(1.4 * u)}" result="e2b"/>`,
          `<feFlood flood-color="#fff" flood-opacity="${num(0.26 * k)}"/><feComposite in2="e2b" operator="in" result="rim2"/>`);
        over = '<feMergeNode in="rim2"/><feMergeNode in="rim1"/>';
      }
      if (!under && !over) return '';
      defs.push(`<filter id="${fid}" x="-25%" y="-25%" width="150%" height="150%" color-interpolation-filters="sRGB">${prim.join('')}<feMerge>${under}<feMergeNode in="SourceGraphic"/>${over}</feMerge></filter>`);
      return ` filter="url(#${fid})"`;
    };

    // Mono appearances draw the artwork as light (or tinted) glass keyed on its brightness.
    let monoFilter = '';
    if (mono) {
      const fid = id('mono');
      const t = toSrgb(hexToColor(o.tint) || 'srgb:1,1,1,1');
      const tinted = mono.startsWith('tinted');
      const [r, g, b] = !tinted ? [1, 1, 1] : mono === 'tinted-dark' ? [t.r, t.g, t.b] : [t.r * 0.45, t.g * 0.45, t.b * 0.45];
      defs.push(`<filter id="${fid}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 ${num(r)}  0 0 0 0 ${num(g)}  0 0 0 0 ${num(b)}  0.14 0.47 0.05 0.4 0"/></filter>`);
      monoFilter = ` filter="url(#${fid})"`;
    }

    // ---- groups, back to front (the file lists them front to back)
    const groups = (doc.groups || []).map((g, i) => ({ g, i })).reverse();
    for (const { g, i } of groups) {
      if (resolveGroup(g, 'hidden', ctx)) continue;
      const res = {};
      for (const k of Object.keys(DEFAULTS.group)) res[k] = resolveGroup(g, k, ctx);
      const layers = (g.layers || []).filter((l) => !resolveLayer(l, 'hidden', ctx)).map((l) => layerSvg(l, g)).filter((l) => l.svg).reverse();
      if (!layers.length) continue;

      const tr = res.translucency || DEFAULTS.group.translucency;
      const frost = o.effects && (tr.enabled || res['blur-material'] != null);
      const bodyAlpha = o.effects && tr.enabled ? 1 - 0.55 * tr.value : 1;

      let inner;
      if (res.lighting === 'combined') {
        // one piece of glass: light the union of the glass layers, flat layers ride on top
        const glass = layers.filter((l) => l.glass).map((l) => l.svg).join('');
        const flat = layers.filter((l) => !l.glass).map((l) => l.svg).join('');
        inner = (glass ? `<g${glassFilter(res)}${bodyAlpha !== 1 ? ` opacity="${num(bodyAlpha)}"` : ''}>${glass}</g>` : '') + flat;
      } else {
        inner = layers.map((l) => (l.glass ? `<g${glassFilter(res)}${bodyAlpha !== 1 ? ` opacity="${num(bodyAlpha)}"` : ''}>${l.svg}</g>` : l.svg)).join('');
      }

      const pos = res.position || DEFAULTS.group.position;
      const t = pos['translation-in-points'] || [0, 0]; const sc = pos.scale || 1;
      const xf = t[0] || t[1] || sc !== 1 ? ` transform="translate(${num(S / 2 + t[0])} ${num(S / 2 + t[1])}) scale(${num(sc)}) translate(${-S / 2} ${-S / 2})"` : '';

      if (frost) {
        // Frosted backdrop: everything drawn so far, blurred, shown only where this group's glass is.
        const below = id('below' + i); const mask = id('gm' + i); const blur = id('gb' + i);
        const amount = res['blur-material'] != null ? res['blur-material'] : 0.5;
        const refr = res.refractivity && res.refractivity.enabled ? Math.abs(res.refractivity.strength) : 0;
        defs.push(`<mask id="${mask}" maskUnits="userSpaceOnUse" x="0" y="0" width="${S}" height="${S}" style="mask-type:alpha"><g${xf}>${layers.filter((l) => l.glass).map((l) => l.svg).join('')}</g></mask>`,
          `<filter id="${blur}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${num((6 + 26 * amount) * u)}"/><feColorMatrix type="saturate" values="${num(1.25 + refr)}"/></filter>`);
        body = `<g id="${below}">${body}</g><g mask="url(#${mask})"><use href="#${below}" filter="url(#${blur})"/></g>`;
      }

      const style = blendStyle(res['blend-mode']);
      body += `<g${xf}${res.opacity !== 1 ? ` opacity="${num(res.opacity)}"` : ''}${style ? ` style="${style}"` : ''}${monoFilter}>${inner}</g>`;
    }

    // ---- the icon's own glass edge
    let edge = '';
    if (o.effects) {
      const gid = id('edge');
      defs.push(`<linearGradient id="${gid}" x1="0.15" y1="0" x2="0.85" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="${dark ? 0.32 : 0.6}"/><stop offset="0.45" stop-color="#fff" stop-opacity="0"/><stop offset="0.6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="${dark ? 0.14 : 0.3}"/></linearGradient>`);
      const sw = num(7 * u);
      edge = circle
        ? `<circle cx="${S / 2}" cy="${S / 2}" r="${S / 2}" fill="none" stroke="url(#${gid})" stroke-width="${sw}"/>`
        : `<path d="${squirclePath(S)}" fill="none" stroke="url(#${gid})" stroke-width="${sw}"/>`;
    }

    let grid = '';
    if (o.grid) {
      const c = o.grid === 'dark' ? '#000' : '#fff'; const m = S / 2; const line = (a) => `<path d="${a}" stroke="${c}" stroke-opacity="0.5" stroke-width="${num(1.5 * u)}" fill="none"/>`;
      grid = line(`M${m} 0V${S}M0 ${m}H${S}M0 0L${S} ${S}M${S} 0L0 ${S}`) + [0.5, 0.385, 0.25, 0.168].map((r) => `<circle cx="${m}" cy="${m}" r="${num(S * r * 0.94)}" stroke="${c}" stroke-opacity="0.5" stroke-width="${num(1.5 * u)}" fill="none"/>`).join('');
    }

    const backdrop = o.backdrop ? `<rect width="${S}" height="${S}" fill="${esc(o.backdrop)}"/>` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${o.size}" height="${o.size}" viewBox="0 0 ${S} ${S}"><defs>${defs.join('')}</defs>${backdrop}<g clip-path="url(#${id('shape')})">${body}${edge}${grid}</g></svg>`;
  }

  function toHexColor(c) { return formatColor('srgb', c.values, c.alpha); }

  /** Every variant on one sheet: platforms down, appearances across. */
  function renderSheet(doc, assets, opts) {
    const o = withDefaults({ cell: 256, tint: '#ff9f0a' }, opts);
    const cols = [
      { label: 'Default', appearance: 'light' }, { label: 'Dark', appearance: 'dark' },
      { label: 'Clear light', appearance: 'tinted', mono: 'clear-light' }, { label: 'Clear dark', appearance: 'tinted', mono: 'clear-dark' },
      { label: 'Tinted light', appearance: 'tinted', mono: 'tinted-light' }, { label: 'Tinted dark', appearance: 'tinted', mono: 'tinted-dark' },
    ];
    const rows = PLATFORMS.filter((p) => supportsPlatform(doc, p));
    const pad = 28; const head = 44; const side = 92; const c = o.cell;
    const W = side + cols.length * (c + pad) + pad; const H = head + rows.length * (c + pad) + pad;
    const walls = { 'clear-light': ['#ffd9a0', '#7fb7ff'], 'clear-dark': ['#3a2a6b', '#0b3d4f'] };
    let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Segoe UI, system-ui, sans-serif" font-size="14">`;
    out += `<defs>${Object.entries(walls).map(([k, v]) => `<linearGradient id="wall-${k}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${v[0]}"/><stop offset="1" stop-color="${v[1]}"/></linearGradient>`).join('')}</defs>`;
    out += `<rect width="${W}" height="${H}" fill="#f2f2f5"/>`;
    cols.forEach((col, ci) => {
      const x = side + pad + ci * (c + pad);
      const darkCol = col.appearance === 'dark' || /dark/.test(col.mono || '');
      out += `<rect x="${x - pad / 2}" y="${head - 6}" width="${c + pad}" height="${H - head - pad / 2 + 6}" rx="18" fill="${walls[col.mono] ? `url(#wall-${col.mono})` : darkCol ? '#1c1c1e' : '#ffffff'}"/>`;
      out += `<text x="${x + c / 2}" y="26" text-anchor="middle" fill="#3a3a3c">${col.label}</text>`;
    });
    rows.forEach((p, ri) => {
      const y = head + pad / 2 + ri * (c + pad);
      out += `<text x="${side / 2 + 8}" y="${y + c / 2 + 5}" text-anchor="middle" fill="#3a3a3c">${p}</text>`;
      cols.forEach((col, ci) => {
        const x = side + pad + ci * (c + pad);
        const svg = render(doc, assets, { platform: p, appearance: col.appearance, mono: col.mono, tint: o.tint, size: c, effects: o.effects !== false, id: `s${ri}${ci}` });
        out += svg.replace('<svg ', `<svg x="${x}" y="${y}" `);
      });
    });
    return out + '</svg>';
  }

  const api = {
    APPEARANCES, IDIOMS, PLATFORMS, BLEND_MODES, SHADOW_KINDS, LIGHTING, COLOR_SPACES, MONO_MODES, DEFAULTS, CANVAS, SCHEMA,
    parseColor, formatColor, toSrgb, toHex, toCss, hexToColor,
    context, resolve, pickEntry, resolveGroup, resolveLayer, supportsPlatform,
    validate, lintSvg, svgSize, rasterSize, mimeFor, describe,
    serialize, newDocument, newGroup, newLayer, setValue, clearValue,
    render, renderSheet, squirclePath,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GlazeCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
