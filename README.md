# Apple Icon Skill

**Glaze** is a desktop app and command-line tool that opens, edits, checks and previews
Icon Composer `.icon` app icons on Windows, Linux or macOS. Apple's Icon Composer runs
only on a Mac.

**Orchard** is the Claude Code plugin around it: six skills that give a coding agent what
it does not know from training about building on Apple platforms.

![Glaze editing the sample icon](orchard/docs/glaze-app.png)

## Setup

Pick the part you need. They are independent.

### Glaze, the app

Requires Microsoft Edge or Google Chrome. Nothing is installed and nothing leaves your computer.

1. Download `glaze-0.1.0.zip` from the [latest release](https://github.com/tejapunna/Apple-Icon-Skill/releases/latest)
   and unzip it, or clone this repository.
2. **Windows:** double-click `Glaze.cmd` (in `orchard/glaze/` if you cloned).
   **macOS or Linux:** open `Glaze.html` in Chrome or Edge.

It starts with a sample icon loaded. Use **Open** to pick your own `.icon` folder, or
**New** and add SVG or PNG layers.

### The skills, in Claude Code

```
/plugin marketplace add tejapunna/Apple-Icon-Skill
/plugin install orchard@apple-icon-skill
```

Then ask for something a skill covers, for example "build an app icon for a weather app
as an .icon file and show me a preview" or "make my calendar app's events available to Siri".

### Glaze, the command line

Requires Node.js 18 or later. No packages to install. PNG output also needs Edge or Chrome;
SVG output does not.

```
git clone https://github.com/tejapunna/Apple-Icon-Skill.git
cd Apple-Icon-Skill/orchard/glaze

node cli.js validate samples/Glaze.icon
node cli.js render samples/Glaze.icon -o sheet.png --sheet
```

## Using Glaze

![Every variant of the sample icon](orchard/docs/glaze-variants.png)

The app:

- Opens an `.icon` folder (Open, or drop the folder on the preview) and saves it back.
- Shows the icon for iOS, macOS and watchOS in Default, Dark and the four mono variants,
  with a live strip of all six appearances.
- Edits the background fill, groups and layers: order, visibility, opacity, blend mode,
  glass, highlights, frost, translucency, shadow, position and scale.
- Stores a change for one variant only when you tick "Change only this variant", using the
  same per-appearance and per-platform overrides Icon Composer writes.
- Moves the selected layer when you drag on the preview; arrow keys nudge.
- Lists what Xcode is likely to reject, using the same checks as the command line.
- Exports a PNG of the variant on screen, or one sheet with all of them.

The command line:

| Command | What it does |
|---|---|
| `node cli.js new MyApp.icon --layer back.svg --layer front.svg --gradient "#2b5cff,#0a1a66"` | Creates a bundle from artwork, listed back to front |
| `node cli.js validate MyApp.icon` | Checks `icon.json` and `Assets/`; exit code 1 on errors |
| `node cli.js describe MyApp.icon --appearance dark --platform watchOS` | Prints what one variant resolves to |
| `node cli.js render MyApp.icon -o out.png` | Renders a preview (`.svg` or `.png`); add `--sheet` for every variant |
| `node cli.js format MyApp.icon` | Rewrites `icon.json` in Icon Composer's layout without changing values |

To use the result, add the `.icon` folder to your Xcode project and set the target's App
Icon name to the folder's name without `.icon`.

## Skills

| Skill | Use it for | Built from |
|---|---|---|
| `icon-composer-files` | Writing, editing, validating and previewing `.icon` bundles | An `.icon` in Apple's sample code, Apple's documentation, and 198 public `icon.json` files |
| `siri-intent-schemas` | Making app content and actions available to Siri and Apple Intelligence with the App Intents schema macros | Apple's calendar and messaging samples (WWDC26 sessions 344 and 240) |
| `pencilkit-handwriting` | Recognising handwriting from PencilKit strokes, finding a word in a drawing, converting paths to strokes | WWDC26 session 203 sample |
| `swiftui-graphics-effects` | A Metal shader as a SwiftUI `layerEffect` driven by a timeline, and the layout techniques around it | WWDC26 session 322 sample |
| `realitykit-model-manipulation` | Manipulating and clipping detailed 3D models on visionOS | "Manipulating models with RealityKit" sample and article |
| `apple-oss-map` | Picking the right first-party repository in [github.com/apple](https://github.com/orgs/apple/repositories) for a task, and avoiding archived or moved ones | Metadata and READMEs of all 194 repositories, snapshot of 9 December 2026 |

Every API name in the four sample-based skills was checked by script against Apple's
source files.

## What is and is not verified

Checked on Windows 11 with Node 24 and Edge:

- 159 real `icon.json` files in Icon Composer's own layout pass through Glaze's
  read-then-write byte for byte. All 198 collected files keep every value.
- The validator reports no errors on those 198 files and rejects broken ones
  (missing artwork, hex colours, `"appearance": "mono"`).
- The app was driven in a browser: editing, per-variant overrides, undo, dragging, adding
  artwork, PNG and zip export, and writing then re-reading a bundle through folder handles.

Not checked, because no Mac or Swift toolchain was available:

- **No file written by Glaze has been opened in Xcode or Icon Composer.** The byte-for-byte
  round trip is strong evidence, not proof. Open your first real icon in Xcode before relying on it.
- **The preview is an approximation.** It is original code using SVG filters. Layout,
  colours and variants are faithful; the fine detail of highlights is not, refraction is
  not drawn, and the mono variants are a rough guide.
- **No Swift in the skills was compiled.** The code is quoted from Apple's samples; each
  skill states the deployment targets its sample sets.
- **Saving straight into a folder, and dropping a folder on the preview,** go through the
  browser's own permission prompts, which an automated test cannot click. The code behind
  them was tested with folder handles; Open and "Download .zip" do not depend on those prompts.

## Development

```
cd orchard/glaze
node --test test.js
```

Set `GLAZE_CORPUS` to a folder of `icon.json` files to also run the round-trip check on them.

```
.claude-plugin/marketplace.json   lets Claude Code install the plugin from this repository
orchard/
  .claude-plugin/plugin.json
  skills/<six skills>/SKILL.md    plus supporting files
  glaze/
    Glaze.cmd      launcher (Windows)
    Glaze.html     the app
    core.js        format and preview engine, shared by the app and the CLI
    cli.js         command line
    test.js        tests
    samples/Glaze.icon   an original sample icon
```

## Where the format knowledge comes from

Apple does not publish a specification for `.icon` files. The notes here come from reading
files, with counts in [`format-reference.md`](orchard/skills/icon-composer-files/format-reference.md)
so you can judge how well supported each claim is. Icon Composer's licence forbids reverse
engineering, so its binaries were not examined.

## Licence

[MIT](LICENSE). The skills quote Apple sample code under Apple's MIT licence; see
[`THIRD-PARTY-NOTICES.md`](orchard/THIRD-PARTY-NOTICES.md).

This project is independent and is not affiliated with or endorsed by Apple. Apple, Xcode,
Icon Composer, Liquid Glass, Siri and the platform names are trademarks of Apple Inc.
