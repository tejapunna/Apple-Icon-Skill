> Code excerpts are from Apple sample code, Copyright (c) 2026 Apple Inc., MIT License.

# SwiftUI graphics effects: code patterns

All excerpts come from "Advanced Layouts and Graphics Example" (WWDC26 session 322). Trims
are marked `// ...`. Blocks marked `// WRONG` are not from the sample.

## 1. The shader

`Shaders.metal`, complete apart from the header comment:

```metal
#include <metal_stdlib>
#include <SwiftUI/SwiftUI.h>
using namespace metal;

// MARK: - Noise

[[stitchable]] half4 backgroundWarp(
    float2 position,
    SwiftUI::Layer layer,
    float2 size,
    texture2d<half> noiseTex,
    float time
) {
    constexpr sampler s(address::repeat, filter::linear);
    float2 uv = position / size;
    float noiseScale = 0.05;

    half4 n1 = noiseTex.sample(s, uv * noiseScale + float2(time * 0.05, time * 0.03));
    float2 q = float2(n1.r, n1.g);

    half4 n2 = noiseTex.sample(s, uv * noiseScale * 2.0 + q * 2.0 + float2(time * 0.02, 0.0));
    float2 r = float2(n2.r, n2.g);

    r = (r - float2(0.5)) * 1.2 + float2(0.5);

    float2 samplePos = r * size;
    samplePos = clamp(samplePos, float2(0), size);
    return layer.sample(samplePos);
}
```

What each step does:

1. `uv = position / size` normalises the pixel position using the `size` argument.
2. First noise lookup at `uv * noiseScale`, drifting with `time`. Only the red and green
   channels are used, as a 2D vector `q`.
3. Second lookup at twice the scale, displaced by `q * 2.0` and a slower drift. This is the
   domain warp: noise indexed by noise.
4. `r` is pushed away from 0.5 by a factor of `1.2`.
5. `r * size` turns the noise value into a position inside the layer; it is clamped to
   `0...size` and the layer colour at that position is returned.

So the output colour at a pixel does not come from near that pixel. `position` only decides
where the noise is read; the noise decides where the blurred image is read.

## 2. The Swift call site

`BackgroundVisualView.swift`:

```swift
struct BackgroundVisualView: View {
    @Environment(PlaybackState.self) var playback

    @State var shaderTime: Double = 0
    @State var lastUpdate: Date = .now
    @State var speed: Double = 0.2

    private var targetSpeed: Double {
        playback.isPlaying ? 0.5 : 0.16
    }

    var body: some View {
        GeometryReader { proxy in
            TimelineView(.animation) { timeline in
                let now = timeline.date
                let deltaTime = now.timeIntervalSince(lastUpdate)

                Image("CoverArt")
                    .resizable(resizingMode: .stretch)
                    .frame(
                        width: proxy.size.width,
                        height: proxy.size.height
                    )
                    .blur(radius: 30)
                    .layerEffect(
                        ShaderLibrary.backgroundWarp(
                            .float2(proxy.size),
                            .image(Image("NoiseTexture")),
                            .float(shaderTime)
                        ),
                        maxSampleOffset: .zero
                    )
                    .onChange(of: timeline.date, initial: true) {
                        let lerpFactor = min(deltaTime * 3.0, 1.0)
                        speed += (targetSpeed - speed) * lerpFactor
                        shaderTime += deltaTime * speed
                        lastUpdate = now
                    }
            }
        }
        .ignoresSafeArea()
    }
}
```

Argument mapping (by position, after the two parameters SwiftUI supplies):

| Swift | Swift value type in the sample | Metal parameter |
|---|---|---|
| (implicit) | | `float2 position` |
| (implicit) the modified view | | `SwiftUI::Layer layer` |
| `.float2(proxy.size)` | `CGSize` | `float2 size` |
| `.image(Image("NoiseTexture"))` | `Image` | `texture2d<half> noiseTex` |
| `.float(shaderTime)` | `Double` | `float time` |

Order of the view modifiers matters: stretch to the full size, blur, then the shader. The
`GeometryReader` is what provides the size, and `.ignoresSafeArea()` is applied to it, so
`proxy.size` is the full-bleed size.

## 3. Time: accumulate, do not derive

The sample's update, isolated:

```swift
let lerpFactor = min(deltaTime * 3.0, 1.0)
speed += (targetSpeed - speed) * lerpFactor
shaderTime += deltaTime * speed
lastUpdate = now
```

- `speed` moves a fraction of the way to `targetSpeed` each frame. The fraction scales
  with frame time (`deltaTime * 3.0`) and is capped at `1.0`, so a long frame cannot
  overshoot the target.
- `shaderTime` grows by `deltaTime * speed`. It is a running total, so a change in `speed`
  changes only how fast it grows from now on.
- `initial: true` runs the update on the first frame as well.
- `deltaTime` itself is not capped; only the lerp factor is.

The tempting version:

```swift
// WRONG: absolute elapsed time multiplied by a speed that changes.
// When isPlaying flips, the product jumps and the whole pattern teleports.
TimelineView(.animation) { timeline in
    let elapsed = timeline.date.timeIntervalSince(startDate)
    let time = elapsed * (playback.isPlaying ? 0.5 : 0.16)
    background.layerEffect(
        ShaderLibrary.backgroundWarp(
            .float2(size),
            .image(Image("NoiseTexture")),
            .float(time)
        ),
        maxSampleOffset: .zero
    )
}
```

Using the timeline date directly is fine only when the speed never changes.

## 4. Adapting this shader

Limited to what the sample demonstrates.

- **Rename.** The Metal function name and the `ShaderLibrary` member are the same
  identifier (`backgroundWarp`). Change both.
- **Look.** In the shader: `noiseScale` (`0.05`), the two drift vectors
  (`float2(time * 0.05, time * 0.03)` and `float2(time * 0.02, 0.0)`), the second-pass
  multipliers (`* 2.0`), and the contrast factor (`1.2`). In Swift: `.blur(radius: 30)`.
- **Motion.** `targetSpeed` (`0.5` / `0.16`), the initial `speed` (`0.2`), and the easing
  rate (`3.0`). Drive `targetSpeed` from any state; the accumulator keeps it smooth.
- **Different art.** Replace `Image("CoverArt")` and `Image("NoiseTexture")`. Keep
  `address::repeat` on the noise sampler while the lookup is offset by a growing `time`.
- **Another parameter.** Append it to the Metal parameter list and to the Swift argument
  list at the same position. The sample demonstrates three kinds: `.float(...)` to `float`,
  `.float2(...)` to `float2`, `.image(...)` to `texture2d<half>`. Other argument kinds,
  and more than one `.image`, are not shown in the sample: check the documentation.
- **Different sampling.** If the shader stops clamping to `0...size`, or samples relative
  to `position`, revisit `maxSampleOffset: .zero`. The sample only shows the clamped,
  zero-offset case.

## 5. Composition root

`ContentView.swift` and `App.swift`:

```swift
struct ContentView: View {
    @State var playback = PlaybackState()

    var body: some View {
        ZStack {
            BackgroundVisualView()
            TranscriptView()
        }
        .environment(playback)
    }
}

@main
struct PodcastApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
                .toolbarBackgroundVisibility(.hidden, for: .automatic)
                .toolbar(removing: .title)
        }
        .defaultSize(width: 400, height: 700)
    }
}
```

## 6. Transcript container: material, scroll edges, bars

`TranscriptView.swift`:

```swift
struct TranscriptView: View {
    @Environment(PlaybackState.self) var playback

    var body: some View {
        ScrollViewReader { scrollProxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    ForEach(sampleTranscript) { line in
                        TranscriptLineView(
                            line: line,
                            isCurrent: line.id == playback.currentLineIndex
                        )
                    }
                }
                .padding(.horizontal)
            }
            .onChange(of: playback.currentLineIndex) {
                withAnimation(.easeInOut(duration: 0.3)) {
                    scrollProxy.scrollTo(
                        playback.currentLineIndex,
                        anchor: .center
                    )
                }
            }
        }
        .background(.ultraThinMaterial)
        #if !os(visionOS)
        .scrollEdgeEffectStyle(.hard, for: .top)
        .scrollEdgeEffectStyle(.hard, for: .bottom)
        #endif
        .safeAreaBar(edge: .top) {
            HStack(spacing: 12) {
                Image("CoverArt")
                    .resizable()
                    .aspectRatio(contentMode: .fill)
                    .frame(width: 80, height: 45)
                    .clipShape(
                        RoundedRectangle(cornerRadius: 8)
                    )

                VStack(alignment: .leading, spacing: 2) {
                    Text(podcastTitle)
                        .font(.headline)
                    Text(podcastSubtitle)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }

                Spacer()
            }
            .padding()
        }
        .safeAreaBar(edge: .bottom) {
            PlaybackControlsView()
        }
    }
}
```

Things to copy exactly: the modifier order (material, then edge styles, then bars), the
modifiers sitting on the `ScrollViewReader` rather than inside the `ScrollView`, one
`scrollEdgeEffectStyle` call per edge, and the bars carrying only padding.

The line index the scroll follows (`TranscriptData.swift`):

```swift
var currentLineIndex: Int {
    sampleTranscript.lastIndex { $0.timestamp <= currentTime } ?? 0
}
```

## 7. One line: floating badge and emphasis

`TranscriptLineView.swift`:

```swift
struct TranscriptLineView: View {
    let line: TranscriptLine
    let isCurrent: Bool

    var body: some View {
        Text(line.text)
            .font(.title)
            .fontWeight(.heavy)
            .overlay(alignment: .bottomLeading) {
                Text(line.formattedTimestampRange)
                    .font(.caption.monospacedDigit())
                #if os(visionOS)
                    .foregroundStyle(.bar)
                #else
                    .foregroundStyle(.background)
                #endif
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(.primary, in: .capsule)
                    .alignmentGuide(.bottom) { $0[.top] }
                    .opacity(isCurrent ? 1 : 0)
                    .animation(.easeInOut, value: isCurrent)
            }
            .opacity(isCurrent ? 1 : 0.4)
            .blur(radius: isCurrent ? 0 : 2)
            .animation(.easeInOut, value: isCurrent)
    }
}
```

How the badge placement works: the overlay aligns the badge's bottom-leading to the text's
bottom-leading. `.alignmentGuide(.bottom) { $0[.top] }` reports the badge's top edge as its
bottom, so the top of the badge lands on the bottom of the text and the badge hangs
underneath, outside the text's frame. An overlay does not affect layout, so line spacing
stays `12` whether or not a badge is visible.

```swift
// WRONG: puts the badge in the layout, so every line grows and the list jumps
// when the current line changes.
VStack(alignment: .leading) {
    Text(line.text)
    if isCurrent { badge }
}
```

The badge has its own opacity and animation inside the overlay; the line's opacity, blur
and animation are applied after the overlay, so they affect text and badge together.

## 8. Controls: plain buttons with a full hit area

`PlaybackControlsView.swift` (one of three buttons shown):

```swift
HStack(spacing: 40) {
    // ...
    Button(action: {
        playback.togglePlayPause()
    }) {
        Image(systemName: playback.isPlaying ? "pause.fill" : "play.fill")
            .font(.title)
            .padding()
            .contentShape(.interaction, .rect)
    }
    // ...
}
.buttonStyle(.plain)
```

The time labels use `.font(.caption.monospacedDigit())` and `.foregroundStyle(.secondary)`;
the `Slider` uses `.tint(.primary)`.

## 9. Asset catalog declarations

Both images are ordinary image sets with a single universal entry and no per-scale
variants, loaded by name with `Image("...")`.

`Assets.xcassets/NoiseTexture.imageset/Contents.json`:

```json
{
  "images": [
    {
      "filename": "noise2048_16bit.png",
      "idiom": "universal"
    }
  ],
  "info": {
    "author": "xcode",
    "version": 1
  }
}
```

`Assets.xcassets/CoverArt.imageset/Contents.json` has the same shape with
`"filename" : "CoverArt.jpg"`.

The noise file is a PNG of roughly 19.8 MB. The shader reads only its red and green
channels.
