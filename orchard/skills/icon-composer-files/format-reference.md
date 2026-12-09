# `icon.json` reference

Derived from files, not from a specification. "Seen" counts are out of 198 public
`icon.json` files (332 groups, 469 layers) collected in December 2026, plus the `.icon`
in Apple's sample "Integrating your calendar app with Apple Intelligence". A key that
Icon Composer writes rarely may still be missing here; `validate` keeps unknown keys and
only warns about them.

Every key marked **varies** may be replaced by `<key>-specializations` (see the end).

## Top level

| Key | Value | Seen | Notes |
|---|---|---|---|
| `groups` | array of groups, front-most first | 198 | Required. Apple advises at most four. |
| `supported-platforms` | `{ "squares": "shared" \| ["iOS"] \| ["macOS"], "circles": ["watchOS"] }` | 198 | Required. `"shared"` is the usual value (167). Omit `circles` for no watchOS icon. |
| `fill` (**varies**) | fill value (below); names allowed here: `automatic`, `system-light`, `system-dark` | 134 plain, 68 specialized | The background. |
| `color-space-for-untagged-svg-colors` | `"display-p3"` | 20 | How colours inside the SVG files are read. No other value seen. |
| `features` | array of `"refractivity"`, `"specular-location"` | 6 | Written by newer Icon Composer versions when a group uses those settings. |

## Group

| Key | Value | Seen | Notes |
|---|---|---|---|
| `layers` | array of layers, front-most first | 332 | Required. |
| `name` | string | 82 | Optional; Icon Composer shows "Group" without it. |
| `shadow` (**varies**) | `{ "kind": "neutral" \| "layer-color" \| "none", "opacity": number }` | 297 | `opacity` is normally 0 to 1; a few real files go above 1. |
| `translucency` (**varies**) | `{ "enabled": bool, "value": 0..1 }` | 285 | Both keys are always written, even when disabled. |
| `specular` (**varies**) | `true`, `false`, or `"inside"` | 128 | Edge highlights. The string form places them and goes with `"features": ["specular-location"]`. Apple's documentation also offers Outside; no file with `"outside"` was seen. |
| `blur-material` (**varies**) | `null` or number 0..1 | 96 | `null` (62) means no frost. |
| `lighting` (**varies**) | `"individual"` or `"combined"` | 84 | Whether glass is applied to each layer or to the group as one shape. |
| `hidden` (**varies**) | bool | 43 | |
| `opacity` (**varies**) | 0..1 | 31 | |
| `blend-mode` (**varies**) | see blend modes | 31 | |
| `position` (**varies**) | position value (below) | 48 | Moves the whole group. |
| `refractivity` (**varies**) | `{ "enabled": bool, "strength": number, "depth": number }` | 14 | Newer versions. `strength` can be negative. |

## Layer

| Key | Value | Seen | Notes |
|---|---|---|---|
| `image-name` (**varies**) | file name in `Assets/` | 459 | `.svg` 282, `.png` 173. Case sensitive, no path. |
| `name` | string | 469 | Always present. |
| `position` (**varies**) | position value | 303 | Omitted when the layer is centred at scale 1. |
| `glass` (**varies**) | bool | 280 | `false` draws the layer flat, without glass. |
| `fill` (**varies**) | fill value; names allowed here: `automatic`, `none` | 61 plain, 204 specialized | Recolours the artwork. Most often used for dark and tinted variants. |
| `hidden` (**varies**) | bool | 148 | |
| `opacity` (**varies**) | 0..1 | 65 | |
| `blend-mode` (**varies**) | see blend modes | 69 | |

## Values

**Fill.** One of:

```json
"automatic"
{ "solid" : "srgb:0.04314,0.20784,0.32157,1.00000" }
{ "automatic-gradient" : "extended-srgb:0.00000,0.47843,1.00000,1.00000" }
{ "linear-gradient" : [ "display-p3:0.51797,0.28425,0.60455,1.00000",
                        "display-p3:0.04420,0.17085,0.47592,1.00000" ],
  "orientation" : { "start" : { "x" : 0.5, "y" : 0 }, "stop" : { "x" : 0.5, "y" : 0.7 } } }
```

`automatic-gradient` takes one colour and lets the system build the gradient.
`linear-gradient` is exactly two colours, from and to. `orientation` is in unit
coordinates of the thing being filled, and may be absent.

**Colour.** `"<space>:<components>"` with five decimals as Icon Composer writes them.

| Space | Components | Seen |
|---|---|---|
| `display-p3` | r,g,b,a | most common |
| `srgb` | r,g,b,a | common |
| `extended-srgb` | r,g,b,a (may leave 0..1) | common |
| `extended-gray` | white,alpha | common for tinted variants |
| `gray` | white,alpha | rare |

**Position.** `{ "scale" : 1, "translation-in-points" : [ x, y ] }`. Points on the
1024 canvas (1088 for watchOS), measured from the centre, y downward. Both keys are
always written together.

**Blend modes seen.** `normal`, `multiply`, `screen`, `overlay`, `darken`, `lighten`,
`hard-light`, `soft-light`, `plus-darker`, `plus-lighter`.

## Specializations

```json
"fill-specializations" : [
  { "value" : { "solid" : "srgb:1.00000,1.00000,1.00000,1.00000" } },
  { "appearance" : "dark",   "value" : { "solid" : "srgb:0.05000,0.05500,0.08000,1.00000" } },
  { "appearance" : "tinted", "value" : "automatic" }
]
```

- The entry with no `appearance` and no `idiom` is the base value. Icon Composer writes
  either the plain key or the `-specializations` list, not both.
- `appearance`: `dark` (most common), `tinted`, `light`.
- `idiom`: `square` (iOS and macOS), `macOS`, `watchOS`. Used almost only for `position`,
  `hidden`, `glass` and `image-name`, that is, for geometry that differs by platform.
  `validate` also lets `iOS` through, by analogy with `macOS`; no collected file uses it.
- One entry may carry both keys.

How this toolkit resolves a value (`describe` shows the result): the entry matching both
appearance and idiom, else appearance only, else idiom only, else the base entry, else the
plain key, else a default. Tinted falls back to the base value, not to dark. This order is
an assumption that matches every file examined; Apple does not document it.

## Not real

These appear in hand-written files and are not written by Icon Composer:

| Wrong | Use |
|---|---|
| `blur` | `blur-material` |
| `refractivity-strength`, `refractivity-depth` | `refractivity : { enabled, strength, depth }` |
| `specular-highlight-placement` | `specular : "inside"` |
| `"appearance" : "mono"` or `"clear"` | `"appearance" : "tinted"` |
| `"#rrggbb"` colours | `"srgb:r,g,b,a"` |
