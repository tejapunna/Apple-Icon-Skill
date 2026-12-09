---
name: pencilkit-handwriting
description: "PencilKit handwriting recognition from WWDC26 session 203: PKStrokeRecognizer (recognizedText, search) over a PKDrawing, recognition languages as Locale.Language, PKStrokePath(bezierPath:creationDate:) path conversion, and PKStroke.substroke(range:) stroke replay. Use when recognising handwritten text from a PKCanvasView or PKDrawing, checking handwriting against an expected word, finding where a word was written, turning a CGPath or UIBezierPath into PKStrokes, replaying or animating strokes, or when about to render a drawing to an image for Vision text recognition (VNRecognizeTextRequest)."
allowed-tools:
  - Read
  - Grep
  - Glob
---

# PencilKit handwriting recognition

Grounded in one source: Apple's sample "Building a handwriting recognition experience with
PencilKit" (app `HandwritingRecognitionTutor`, WWDC26 session 203). The published article
has no API prose, so the sample code is all the ground truth there is. If a name is not in
this skill it was not in the sample: do not guess it, check the documentation.

## When to use

- Reading text out of a `PKDrawing` / `PKCanvasView`.
- Deciding whether the user wrote an expected word, and where on the canvas.
- Converting vector paths into `PKStroke`s (stamps, templates).
- Animating a drawing stroke by stroke.

## Requirements stated by the sample

- `IPHONEOS_DEPLOYMENT_TARGET = 27.0`, `TARGETED_DEVICE_FAMILY = "1,2"` (iPhone and iPad).
- README: "This sample code project must be run on a physical device with Apple Pencil."
  Treat Simulator behaviour as unverified. The canvas is still configured with
  `drawingPolicy = .anyInput`; the README requirement stands regardless.
- Built with `SWIFT_DEFAULT_ACTOR_ISOLATION = MainActor`; the model that owns the recognizer
  is `@Observable @MainActor`.

## Mental model

Recognition runs on strokes, not pixels. Keep one `PKStrokeRecognizer`, created with the
languages to recognise. It is not attached to the canvas. Each time you need an answer:

1. `await recognizer.updateDrawing(drawing)` with the canvas's current `PKDrawing`.
2. Ask one question: "what does it say?" (`recognizedText()`) or "is this text in there,
   and where?" (`search`).

All three calls are awaited and none is marked `try` in the sample.

## API surface (exactly as the sample uses it)

| Call | Sample usage | Result as the sample consumes it |
|---|---|---|
| `PKStrokeRecognizer(preferredLanguages:)` | `PKStrokeRecognizer(preferredLanguages: [writingLanguage.recognizerLanguage])` | array of `Locale.Language` |
| `updateDrawing` | `await recognizer.updateDrawing(drawing)` | nothing used |
| `recognizedText()` | `return await recognizer.recognizedText()` | returned from a function typed `async -> String?`; `nil` is treated as failure |
| `search` | `await recognizer.search(searchQuery, fullWordsOnly: false, caseMatchingOnly: false)` | `results.map(\.bounds)` gives `[CGRect]`; empty means no match |
| `PKStrokePath(bezierPath:creationDate:)` + trailing closure | `PKStrokePath(bezierPath: subpath, creationDate: now) { converted in PKStrokePoint(...) }` | closure value exposes `.location` and `.index`; you return a `PKStrokePoint` |
| `substroke(range:)` on `PKStroke` | `stroke.substroke(range: 0...time)` | a `PKStroke` covering that parametric range |

Not shown in the sample (check the documentation, do not invent): the type name of a search
result and any member other than `bounds`; confidence scores or alternative candidates;
listing supported languages; changing languages on an existing recognizer; what `true`
does for `fullWordsOnly` / `caseMatchingOnly`; the type name of the closure's `converted`.

Older PencilKit used alongside, unchanged: `PKCanvasView`, `PKCanvasViewDelegate`
(`canvasViewDrawingDidChange`), `PKToolPicker`, `PKInkingTool`, `PKInk(.crayon, color: .red)`,
`PKStroke(ink:path:)`, `PKStrokePoint(location:timeOffset:size:opacity:force:azimuth:altitude:)`,
`stroke.path.parametricValue(0, offsetBy: .time(...))`, `path.count`, `path.creationDate`.

## Languages

Languages are `Locale.Language` values built from a language code plus a script, not locale
identifier strings:

```swift
case .english: Locale.Language(languageCode: .english, script: .latin)
case .chinese: Locale.Language(languageCode: .chinese, script: .hanSimplified)
```

The sample passes a one-element array and, when the user switches language, replaces the
whole recognizer in a `didSet` rather than mutating it.

## How the sample checks an answer

It never compares strings. For a flashcard it calls `search` with the expected word (the
card's name in the writing language; the card itself displays the other language) and
treats a non-empty result as correct. The returned `bounds` are stroked as rounded
rectangles in a SwiftUI `Canvas` overlay on top of the canvas. Only the free-input card
calls `recognizedText()` and shows the string.

## Hosting and stroke work, in brief

- `PKCanvasView` lives in a private `UIViewRepresentable`; `makeUIView` hands the view to
  the model (`model.canvasView = canvasView`) and `updateUIView` is empty. The model reads
  `canvasView?.drawing` on demand; no drawing binding.
- Path conversion: split a `CGPath` into subpaths, build one `PKStrokePath` per subpath,
  wrap each in `PKStroke(ink:path:)`, append to `canvasView.drawing.strokes`.
- Replay: sort strokes by `path.creationDate`, then per frame assign
  `canvasView.drawing.strokes = completed + [stroke.substroke(range: 0...time)]`.

## Gotchas

- **The recognizer does not watch the canvas.** Both `check()` and `recognize()` call `updateDrawing` immediately before querying. Skip it and you query whatever drawing was last handed over.
- **Recognition is not run from `canvasViewDrawingDidChange`.** The delegate only flips a `hasStrokes` flag (guarded so it writes only on change); recognition starts from a button inside a cancellable `Task`. Replay and stamping assign `drawing.strokes` too, so recognise-on-change is the wrong default.
- **`bezierPath:` is given a `CGPath`, one stroke per subpath.** The sample passes elements of its own `CGPath.subpaths` helper. `subpaths`, `CGPath.load(named:)` and `CGPath.unarchived(from:)` are sample extensions, not system API; copy them from code-patterns.md if you need them.
- **Converted points need a rising `timeOffset`.** The closure sets `timeOffset: TimeInterval(converted.index) * 0.01`. Replay advances with `.time(...)` offsets, so stamped strokes only replay sensibly because of that synthetic timing.
- **Substroke ranges are parametric, not 0...1.** The upper bound is `CGFloat(stroke.path.count - 1)`; the sample clamps with `min(..., maxParam)` and special-cases `maxParam > 0` being false (single-point strokes).
- **Search bounds are drawn unconverted.** The overlay uses the rects as-is, and the drop `location` is used as-is for stamping. That lines up because the sample never scrolls or zooms the canvas; a conversion for a scrolled or zoomed canvas is not shown.
- **A cancelled replay returns mid-animation.** `if Task.isCancelled { return }` leaves the truncated strokes on the canvas. The sample cancels only on a card change (which clears the canvas first) or when the view disappears; restore the full stroke array yourself if you cancel anywhere else.
- **`PKToolPicker` and the lazy recognizer need explicit storage care.** The tool picker is stored on the coordinator to keep it alive; `canvasView` and the `lazy var recognizer` are both marked `@ObservationIgnored` inside the `@Observable` model.

## Supporting files

> See code-patterns.md for the recognizer setup, check/recognise functions, the wrong
> approaches to avoid, the `UIViewRepresentable` host, path stamping, replay, and the
> geometry helpers, all quoted from the sample.
