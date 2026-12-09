---
name: swiftui-graphics-effects
description: "Composing SwiftUI graphics effects as in WWDC26 session 322: a Metal [[stitchable]] shader applied with layerEffect via ShaderLibrary (float2 size, image texture and time arguments, TimelineView-driven), .ultraThinMaterial over an animated background, safeAreaBar, scrollEdgeEffectStyle, alignmentGuide floating badges, blur/opacity emphasis, and visionOS #if conditionals. Use when writing or debugging a layerEffect / ShaderLibrary shader, passing a texture, size or time value from SwiftUI to a .metal function, animating a shader with TimelineView, fixing a shader animation that jumps when its speed changes, or building a transcript or lyrics style screen with pinned bars over a material and a highlighted current line."
allowed-tools:
  - Read
  - Grep
  - Glob
---

# SwiftUI graphics effects (layerEffect shader + materials + bars)

Grounded in one source: Apple's sample "Composing advanced graphics effects with SwiftUI"
(project "Advanced Layouts and Graphics Example", WWDC26 session 322). The article has no
API prose; the sample code is the ground truth. Anything not listed here was not in the
sample: check the documentation instead of guessing.

## When to use

- A view needs a custom Metal shader that samples the view's own rendered layer.
- A shader needs a second texture, the view size, or an animated time value.
- Content should scroll over a live background behind a material, with bars pinned top and
  bottom and one row emphasised.

## Requirements stated by the project

- `IPHONEOS_DEPLOYMENT_TARGET = 26.0`, `MACOSX_DEPLOYMENT_TARGET = 26.0`.
- `SUPPORTED_PLATFORMS = "iphoneos iphonesimulator macosx xros xrsimulator"`,
  `TARGETED_DEVICE_FAMILY = "1,2,7"`. No visionOS deployment target is set in the project.
- `SWIFT_DEFAULT_ACTOR_ISOLATION = MainActor`; `MTL_FAST_MATH = YES`.

## Mental model

Three layers in a `ZStack`, back to front:

1. Background: `Image` -> `.blur(radius: 30)` -> `.layerEffect(shader)`, redrawn every
   frame by `TimelineView(.animation)`. The shader recolours each pixel by sampling the
   blurred layer at a position taken from a scrolling noise texture.
2. `.background(.ultraThinMaterial)` on the scrolling container, so text sits on a
   material and the animation shows through.
3. Content: a `LazyVStack` of lines plus two `safeAreaBar`s.

## Shader contract

```metal
[[stitchable]] half4 backgroundWarp(
    float2 position,
    SwiftUI::Layer layer,
    float2 size,
    texture2d<half> noiseTex,
    float time
)
```

| Shader parameter | Comes from |
|---|---|
| `float2 position` | SwiftUI; not passed from Swift |
| `SwiftUI::Layer layer` | SwiftUI; the view `.layerEffect` is attached to (here the already blurred image) |
| `float2 size` | 1st Swift argument: `.float2(proxy.size)` |
| `texture2d<half> noiseTex` | 2nd Swift argument: `.image(Image("NoiseTexture"))` |
| `float time` | 3rd Swift argument: `.float(shaderTime)` |

Swift side: `ShaderLibrary.backgroundWarp(...)` (member name equals the Metal function
name) passed to `.layerEffect(_, maxSampleOffset: .zero)`. Matching is by position only.

Sampling choices in the shader:

- Noise: `constexpr sampler s(address::repeat, filter::linear)`, sampled with normalised
  `uv = position / size` scaled by `0.05` and offset by `time`. `repeat` is what lets the
  time offset scroll the lookup indefinitely.
- Layer: `layer.sample(samplePos)` with `samplePos` in the same units as `position`
  (`0...size`), clamped with `clamp(samplePos, float2(0), size)`.
- `maxSampleOffset: .zero` sits alongside that clamp: the shader never reads outside the
  layer. The sample does not comment on the parameter; before changing it, read the
  `layerEffect` documentation (the API predates this sample).

## Time

`shaderTime` is `@State`, advanced each frame by `deltaTime * speed`, where `speed` eases
toward a target that depends on playback (`0.5` playing, `0.16` paused). The timeline date
is only used to measure `deltaTime`. Reason: multiplying an absolute time by a speed that
changes makes the whole pattern jump at the moment of change; integrating keeps the phase
continuous, and easing `speed` turns play/pause into a ramp instead of a step.

## Layout and material techniques (modifier names as written)

| Technique | In the sample |
|---|---|
| Material over the animation | `.background(.ultraThinMaterial)` on the `ScrollViewReader` |
| Pinned header and controls | `.safeAreaBar(edge: .top) { ... }`, `.safeAreaBar(edge: .bottom) { ... }` |
| Scroll edge treatment | `.scrollEdgeEffectStyle(.hard, for: .top)` and `.scrollEdgeEffectStyle(.hard, for: .bottom)` inside `#if !os(visionOS)` |
| Floating timestamp badge | `.overlay(alignment: .bottomLeading) { badge.alignmentGuide(.bottom) { $0[.top] } }` |
| Badge colours | `.background(.primary, in: .capsule)` with `.foregroundStyle(.background)`; on visionOS `.foregroundStyle(.bar)` |
| Current-line emphasis | `.opacity(isCurrent ? 1 : 0.4)`, `.blur(radius: isCurrent ? 0 : 2)`, `.animation(.easeInOut, value: isCurrent)` |
| Follow the current line | `scrollProxy.scrollTo(playback.currentLineIndex, anchor: .center)` in `withAnimation(.easeInOut(duration: 0.3))` |
| Window chrome | `.toolbarBackgroundVisibility(.hidden, for: .automatic)`, `.toolbar(removing: .title)`, scene `.defaultSize(width: 400, height: 700)` |
| Plain icon buttons | `.contentShape(.interaction, .rect)` on the padded label, `.buttonStyle(.plain)` on the row |

## Gotchas

- **Swift arguments start at the shader's third parameter.** `position` and `layer` are never passed; `.float2`, `.image`, `.float` line up with `size`, `noiseTex`, `time` purely by order. Reorder one list and not the other and nothing in the Swift call tells you.
- **State advances in `.onChange(of: timeline.date, initial: true)`, not in the `TimelineView` closure.** The closure only computes `now` and `deltaTime` with `let`; the three `@State` writes (`speed`, `shaderTime`, `lastUpdate`) happen in `onChange`.
- **`blur` comes before `layerEffect`.** The shader's `layer` is the blurred image. Swap the order and the shader samples sharp pixels and the result is blurred afterwards, which is a different effect.
- **`size` must be the size of the view the effect is on.** The shader uses it twice: to normalise `position` and to turn a noise value into a layer coordinate (`r * size`). The sample passes the same `proxy.size` it gives to `.frame`.
- **Two textures, two coordinate conventions.** The noise texture takes normalised coordinates through a sampler; `layer.sample` takes a position in layer units and no sampler. Passing `uv` to `layer.sample` reads only the top-left corner.
- **The bars have no background of their own.** Header and controls are plain content with `.padding()` inside `safeAreaBar`; the material is applied once, to the scroll container, before the bars in the modifier chain.
- **Only `scrollEdgeEffectStyle` is compiled out on visionOS.** `safeAreaBar`, the material and the shader are shared. The other conditional swaps a single modifier in the middle of a chain (`#if os(visionOS) ... #else ... #endif`).
- **The alignment guide is on the badge, not the text.** Redefining the badge's `.bottom` as its own `.top` inside a `.bottomLeading` overlay hangs it below the line without taking layout space; it is hidden with `.opacity(isCurrent ? 1 : 0)`, so every line carries one.
- **`scrollTo` is given an index, and it works only because `TranscriptLine.id` equals the array index.** `currentLineIndex` comes from `lastIndex`; with non-index IDs pass the ID instead.

## Supporting files

> See code-patterns.md for the full shader and Swift call site, the time accumulator with
> the tempting wrong version, an "adapting this shader" section, the transcript container,
> the badge and emphasis code, and the asset catalog declarations.
