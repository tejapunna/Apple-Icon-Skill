# Recipes

Run these from the project folder, so new files land in the project and not inside the
plugin. `cli.js` below stands for the full path to this plugin's `glaze/cli.js` (from this
skill's folder: `../../glaze/cli.js`). All values use keys and forms from format-reference.md.

## A complete icon from nothing

1. Write each layer as its own SVG at the size it should appear on a 1024 canvas. No
   background, no shadow, no rounded-square mask, text as outlines.

   ```xml
   <!-- 2-bolt.svg: a 420 x 560 mark -->
   <svg xmlns="http://www.w3.org/2000/svg" width="420" height="560" viewBox="0 0 420 560">
     <path fill="#ffffff" d="M250 0 20 320h150L130 560l270-340H240z"/>
   </svg>
   ```

2. Scaffold, listing layers back to front:

   ```
   node cli.js new Bolt.icon --layer 1-disc.svg --layer 2-bolt.svg --gradient "#ffb340,#ff5e3a"
   ```

   Up to four layers get one group each (each group is a depth plane). More than four go
   into a single group; regroup them by hand.

3. Check and look:

   ```
   node cli.js validate Bolt.icon
   node cli.js render Bolt.icon -o bolt.png --sheet
   ```

## Give the background a dark variant

Replace the plain `fill` with a specialization list. The base entry keeps the old value.

```json
"fill-specializations" : [
  { "value" : { "linear-gradient" : [ "srgb:1.00000,0.70196,0.25098,1.00000", "srgb:1.00000,0.36863,0.22745,1.00000" ] } },
  { "appearance" : "dark", "value" : { "linear-gradient" : [ "srgb:0.35000,0.16000,0.08000,1.00000", "srgb:0.12000,0.04000,0.03000,1.00000" ] } }
]
```

Remove the plain `"fill"` key when adding the list.

## Recolour one layer for tinted (mono) mode

Tinted variants are drawn from brightness, so a mid-tone mark can disappear. Give it an
explicit light gray:

```json
"fill-specializations" : [
  { "appearance" : "tinted", "value" : { "solid" : "extended-gray:1.00000,1.00000" } }
]
```

A list with no base entry is fine: other appearances fall through to the artwork's own colours.

## Shrink a layer on the watch

The circle crops the corners, so marks placed for the square often need pulling in.

```json
"position-specializations" : [
  { "value" : { "scale" : 1, "translation-in-points" : [ 150, 150 ] } },
  { "idiom" : "watchOS", "value" : { "scale" : 0.82, "translation-in-points" : [ 96, 96 ] } }
]
```

## Make a group read as frosted glass

On the group, not the layer:

```json
"blur-material" : 0.5,
"translucency" : { "enabled" : true, "value" : 0.5 },
"specular" : true,
"shadow" : { "kind" : "layer-color", "opacity" : 0.5 }
```

For one flat layer inside an otherwise glassy group, set `"glass" : false` on that layer.

## Hide a layer in one appearance

```json
"hidden-specializations" : [
  { "value" : false },
  { "appearance" : "dark", "value" : true }
]
```

The same shape on two layers (one shown only in light, one only in dark) is how real
icons swap artwork between appearances.

## After any hand edit

```
node cli.js format Bolt.icon && node cli.js validate Bolt.icon
```

`format` only changes layout (sorted keys, `"key" : value`). `validate` exits 1 on errors,
so it can gate a script.
