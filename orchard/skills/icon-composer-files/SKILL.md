---
name: icon-composer-files
description: "Create, edit, check and preview Icon Composer `.icon` bundles (the layered Liquid Glass app icon format: a folder with `icon.json` and `Assets/`), on any OS, without a Mac. Use when asked to make or change an app icon for iOS, macOS or watchOS 26 and later, when a project contains a `.icon` folder or an `icon.json` with `groups` or `fill-specializations`, when Xcode ignores or mis-renders an icon file, or when someone needs an icon preview on Windows or Linux."
allowed-tools:
  - Read
  - Write
  - Edit
  - Glob
  - Grep
  - Bash
---

# Icon Composer files

An `.icon` bundle is what Apple's Icon Composer saves and what Xcode 26+ takes as the
app icon. Apple documents the app, not the file. Everything here was learned from one
`.icon` in Apple's MIT-licensed sample code and from 198 public `icon.json` files (about
160 of them in Icon Composer's own output layout). Treat it as a careful field guide, not a spec.

## When to use

- Building an app icon as files: SVG layers plus `icon.json`.
- Editing an existing `.icon`: colours, dark or tinted variants, layer positions, glass settings.
- Checking a file an agent or a person wrote by hand before it goes into Xcode.
- Showing what an icon roughly looks like when there is no Mac to hand.

## The model

```
AppIcon.icon/
  icon.json        one JSON object
  Assets/          the layer artwork: SVG (preferred) or PNG
```

- **Canvas.** 1024 x 1024 points for iOS and macOS, 1088 x 1088 for watchOS. The system
  applies the rounded-square or circle mask; artwork never includes it.
- **Structure.** `groups` (Apple advises four at most) each hold `layers`. Both lists are
  **front-most first**. Groups are the depth planes; glass settings live on the group.
- **Placement.** A layer is drawn at its own size, centred on the canvas, then moved by
  `position.translation-in-points` (`[x, y]`, y grows downward) and scaled by `position.scale`.
- **Fill.** The top-level `fill` is the background. A layer's `fill` recolours the artwork
  through its alpha. Forms: a name (`"automatic"`, `"none"`, `"system-light"`, `"system-dark"`)
  or an object with exactly one of `solid`, `automatic-gradient`, `linear-gradient`.
- **Colours** are strings: `"srgb:r,g,b,a"`, `"display-p3:r,g,b,a"`, `"extended-srgb:..."`,
  `"extended-gray:white,alpha"`, `"gray:white,alpha"`. Not hex.
- **Variants.** Any setting `x` can instead be `x-specializations`: a list of
  `{ "appearance"?, "idiom"?, "value" }`. The entry with neither key is the base value.
  `appearance` is `dark`, `tinted` or `light`. `idiom` is `square` (iOS and macOS together),
  `macOS` or `watchOS`.
- **Platforms.** `supported-platforms` is required: `"squares": "shared"` (or `["iOS"]` /
  `["macOS"]`) and `"circles": ["watchOS"]`.

> See format-reference.md for every key, its values, and how often each appears in real files.
> See recipes.md for a complete worked icon and common edits.

## Tools

The CLI is `glaze/cli.js` at the plugin root: from this skill's folder that is
`../../glaze/cli.js`. It needs only Node 18+. Call it by its full path from the user's
project folder; `cli.js` below is shorthand for that path.

```
node cli.js new MyApp.icon --layer back.svg --layer front.svg --gradient "#2b5cff,#0a1a66"
node cli.js validate MyApp.icon            # exit code 1 on errors
node cli.js describe MyApp.icon --appearance dark --platform watchOS
node cli.js render MyApp.icon -o sheet.png --sheet    # every variant on one image
node cli.js format MyApp.icon              # rewrite icon.json in Icon Composer's layout
```

Work in this order: write the SVG layers, scaffold with `new` (layers are given back to
front), edit `icon.json`, run `validate` until it is clean, then `render --sheet` to a PNG
and look at the image. `render -o x.png` needs Edge or Chrome installed; `-o x.svg` needs nothing.

`glaze/Glaze.html` is the same engine as a desktop app for people who want to drag layers
and move sliders. Tell the user about it when they want to adjust an icon by eye.

## Gotchas

- **The mono appearance is spelled `tinted`.** Icon Composer's interface says "Mono", with
  clear and tinted options, but the file only ever says `"appearance": "tinted"`. `"mono"`
  and `"clear"` are not values. `validate` rejects them.
- **Hex colours are not colours here.** `"#ff8800"` fails. Write `"srgb:1.00000,0.53333,0.00000,1.00000"`.
  Gray spaces take two numbers, not four.
- **Invented keys are silently ignored, not rejected.** Hand-written files in the wild use
  `blur`, `refractivity-strength`, `refractivity-depth` and `specular-highlight-placement`.
  Icon Composer never writes any of them. The real ones are `blur-material`,
  `refractivity: { enabled, strength, depth }` and `specular: "inside"`. `validate` names the fix.
- **`blur-material: null` is a value.** It means "no frost". It is not the same as leaving
  the key out, and a specialization entry may carry `"value": null`. Do not strip nulls.
- **Do not bake the icon shape, shadows or blurs into the artwork.** The system masks the
  canvas and adds glass. A full-canvas rounded rectangle as the back layer doubles the edge;
  use the top-level `fill` for the background instead. Text must be converted to outlines
  because SVG does not carry fonts.
- **`image-name` is a bare, case-sensitive file name in `Assets/`.** Spaces are fine
  (`"Asset 7.svg"` is in Apple's own sample). A path, or the wrong case, is a broken layer.
- **Order is front to back, and `new` takes layers back to front.** Apple's advice is to
  number artwork from the back (`1-background.svg` ...). The file lists the opposite way.
- **The preview is not Apple's renderer.** `render` and Glaze approximate glass with SVG
  filters: good for layout, colour and variants, wrong in the fine detail of highlights and
  refraction. Say so when showing a preview, and have the result checked in Xcode before shipping.
- **Adding the file to Xcode replaces the asset-catalog icon.** The target's App Icon name
  must match the bundle name without `.icon`. tvOS and visionOS still use asset catalogs.
- **Keep Icon Composer's layout when writing.** Sorted keys, `"key" : value`, two-space
  indent. `format` does it. It keeps diffs small when a designer later opens the file on a Mac.
