> Code excerpts are from Apple sample code, Copyright (c) 2026 Apple Inc., MIT License.

# PencilKit handwriting: code patterns

All excerpts come from `HandwritingRecognitionTutor` (WWDC26 session 203). Trims are marked
`// ...`. Blocks marked `// WRONG` are not from the sample.

## 1. Recognizer and languages

`TutorModel.swift`:

```swift
@Observable
@MainActor
final class TutorModel {
    // ...
    var writingLanguage: DisplayLanguage = .english {
        didSet {
            guard oldValue != writingLanguage else { return }
            recognizer = PKStrokeRecognizer(preferredLanguages: [writingLanguage.recognizerLanguage])
        }
    }

    private(set) var hasStrokes = false

    @ObservationIgnored var canvasView: PKCanvasView?
    @ObservationIgnored private lazy var recognizer =
        PKStrokeRecognizer(preferredLanguages: [writingLanguage.recognizerLanguage])
    // ...
}
```

`Flashcard.swift`:

```swift
enum DisplayLanguage: String, CaseIterable, Identifiable {
    case english = "English"
    case chinese = "中文"
    // ...
    var recognizerLanguage: Locale.Language {
        switch self {
        case .english: Locale.Language(languageCode: .english, script: .latin)
        case .chinese: Locale.Language(languageCode: .chinese, script: .hanSimplified)
        }
    }
}
```

Points to keep: one recognizer for the model's lifetime, rebuilt (not mutated) on language
change; the array holds a single language in every call the sample makes.

## 2. Recognise text, or search for expected text

`TutorModel.swift`:

```swift
var searchQuery: String {
    switch currentCard {
    case .flashcard(let flashcard): flashcard.name(in: writingLanguage)
    case .freeInput, nil: ""
    }
}

func check() async -> [CGRect] {
    guard let drawing = canvasView?.drawing else { return [] }
    await recognizer.updateDrawing(drawing)
    let results = await recognizer.search(searchQuery, fullWordsOnly: false, caseMatchingOnly: false)
    return results.map(\.bounds)
}

func recognize() async -> String? {
    guard let drawing = canvasView?.drawing else { return nil }
    await recognizer.updateDrawing(drawing)
    return await recognizer.recognizedText()
}
```

How the two results become one outcome (`Flashcard.swift`):

```swift
enum Outcome: Equatable {
    case matched(bounds: [CGRect])
    case recognized(String?)

    var isFailure: Bool {
        switch self {
        case .matched(let bounds): bounds.isEmpty
        case .recognized(let text): text == nil
        }
    }
}

@MainActor
func perform(using model: TutorModel) async -> Outcome {
    switch self {
    case .flashcard:
        let bounds = await model.check()
        return .matched(bounds: bounds)
    case .freeInput:
        return .recognized(await model.recognize())
    }
}
```

"Correct" is defined as "search returned at least one result", not as string equality.

What not to write:

```swift
// WRONG: rasterise and OCR. The sample never renders the drawing to an image;
// recognition takes the PKDrawing itself.
let image = drawing.image(from: drawing.bounds, scale: 2)
let request = VNRecognizeTextRequest { request, _ in /* ... */ }

// WRONG: invented API. None of this appears in the sample.
let text = try await drawing.recognizeText(locale: Locale(identifier: "en_US"))
let recognizer = PKHandwritingRecognizer(languages: ["zh-Hans"])
recognizer.preferredLanguages = [.chinese]
let hit = results.first?.confidence ?? 0 > 0.8

// WRONG: querying without handing over the current drawing first.
let results = await recognizer.search(expected, fullWordsOnly: false, caseMatchingOnly: false)
```

## 3. Starting recognition from the UI

`FlashcardView.swift` (`ActionRow`). One task at a time, cancellation checked after every
suspension, buttons disabled while a task exists:

```swift
Button(checkLabel.title, systemImage: checkLabel.image) {
    startTask {
        model.outcome = nil
        let result = await model.currentCard?.perform(using: model)
        guard !Task.isCancelled else { return }
        if case .matched(let bounds) = result, !bounds.isEmpty {
            successTrigger += 1
            withAnimation { model.outcome = result }
            try? await Task.sleep(for: .seconds(1.8))
            guard !Task.isCancelled else { return }
            withAnimation { model.outcome = nil }
        } else {
            withAnimation { model.outcome = result }
        }
    }
}
// ...
.disabled(!model.hasStrokes || isBusy)
// ...

private func startTask(_ work: @escaping @MainActor () async -> Void) {
    runningTask?.cancel()
    runningTask = Task {
        await work()
        guard !Task.isCancelled else { return }
        runningTask = nil
    }
}
```

Changing card cancels the task and clears the canvas (`FlashcardCarouselView`):

```swift
.onChange(of: model.currentCardID) {
    if model.hasStrokes {
        model.clearCanvas()
    }
    runningTask?.cancel()
    model.outcome = nil
    failureTrigger = false
}
```

## 4. Showing where the match is

`CanvasView.swift`. The rects from `search` are drawn directly over the canvas:

```swift
struct CanvasView: View {
    var model: TutorModel

    var body: some View {
        CanvasWrapperView(model: model)
            .overlay {
                if case .matched(let bounds) = model.outcome, !bounds.isEmpty {
                    MatchBoundsOverlay(bounds: bounds)
                        .transition(.opacity)
                }
            }
            // ... dropDestination, see section 6
    }
}

private struct MatchBoundsOverlay: View {
    let bounds: [CGRect]

    var body: some View {
        Canvas { ctx, _ in
            for rect in bounds {
                ctx.stroke(
                    Path(roundedRect: rect, cornerRadius: 6),
                    with: .color(.mint),
                    lineWidth: 2
                )
            }
        }
        .allowsHitTesting(false)
    }
}
```

## 5. Hosting `PKCanvasView` in SwiftUI

`CanvasView.swift`:

```swift
private struct CanvasWrapperView: UIViewRepresentable {
    var model: TutorModel

    func makeUIView(context: Context) -> PKCanvasView {
        let canvasView = PKCanvasView()
        canvasView.drawingPolicy = .anyInput
        canvasView.delegate = context.coordinator
        canvasView.backgroundColor = .systemGray6

        let toolPicker = PKToolPicker()
        toolPicker.setVisible(true, forFirstResponder: canvasView)
        toolPicker.addObserver(canvasView)
        canvasView.becomeFirstResponder()
        context.coordinator.toolPicker = toolPicker

        model.canvasView = canvasView
        return canvasView
    }

    func updateUIView(_ canvasView: PKCanvasView, context: Context) {}

    func makeCoordinator() -> Coordinator {
        Coordinator(model: model)
    }

    @MainActor
    final class Coordinator: NSObject, PKCanvasViewDelegate {
        let model: TutorModel
        var toolPicker: PKToolPicker?
        // ...
        func canvasViewDrawingDidChange(_ canvasView: PKCanvasView) {
            self.model.handleDrawingChange()
        }
    }
}
```

The delegate does only this (`TutorModel.swift`):

```swift
func clearCanvas() {
    canvasView?.drawing = PKDrawing()
    hasStrokes = false
}

func handleDrawingChange() {
    let newValue = !(canvasView?.drawing.strokes.isEmpty ?? true)
    if hasStrokes != newValue { hasStrokes = newValue }
}
```

In `ContentView` the canvas fills the remaining space under the card carousel:
`CanvasView(model: model).frame(maxWidth: .infinity, maxHeight: .infinity).layoutPriority(1)`
inside a `VStack(spacing: 0)` with `.ignoresSafeArea(edges: .bottom)`.

## 6. Path conversion: `CGPath` to `PKStroke`s

The flashcard symbol is dragged as its UUID string and dropped on the canvas:

```swift
// FlashcardView.swift
CGPathShape(cgPath: flashcard.symbol)
    // ...
    .contentShape(Rectangle())
    .draggable(flashcard.id.uuidString)

// CanvasView.swift
.dropDestination(for: String.self) { items, location in
    guard let uuidString = items.first,
          let uuid = UUID(uuidString: uuidString),
          case .flashcard(let flashcard) = model.cards.first(where: { $0.id == uuid })
    else { return false }
    model.stamp(path: flashcard.symbol, at: location)
    return true
}
```

`TutorModel.swift`:

```swift
/// Stamps a `CGPath` onto the canvas as one or more `PKStrokes` (one per subpath)
func stamp(path: CGPath, at dropPoint: CGPoint) {
    guard let canvasView, !path.isEmpty else { return }

    let box = path.boundingBoxOfPath
    let target = min(canvasView.bounds.width, canvasView.bounds.height) * 0.2
    let scale = target / max(box.width, box.height)

    var transform = CGAffineTransform.identity
        .translatedBy(x: dropPoint.x, y: dropPoint.y)
        .scaledBy(x: scale, y: scale)
        .translatedBy(x: -box.midX, y: -box.midY)
    guard let transformed = path.copy(using: &transform) else { return }

    let ink = (canvasView.tool as? PKInkingTool)?.ink ?? PKInk(.crayon, color: .red)
    let now = Date()
    let strokes = transformed.subpaths.map { subpath in
        let strokePath = PKStrokePath(bezierPath: subpath, creationDate: now) { converted in
            PKStrokePoint(
                location: converted.location,
                timeOffset: TimeInterval(converted.index) * 0.01,
                size: CGSize(width: 4, height: 4),
                opacity: 1,
                force: 1,
                azimuth: 0,
                altitude: .pi / 2
            )
        }
        return PKStroke(ink: ink, path: strokePath)
    }

    canvasView.drawing.strokes.append(contentsOf: strokes)
}
```

What to check when adapting: transform the path into canvas coordinates before conversion
(the sample scales to 20% of the canvas's shorter side, centred on the drop point); use the
current inking tool's ink with a fallback; give every converted point a `timeOffset` that
grows with `converted.index`; `transformed.subpaths` is the sample's own helper (section 8).

## 7. Replay with substrokes

`TutorModel.swift`:

```swift
/// Animates the canvas by redrawing each stroke at 75% of its original drawing speed
func replay() async {
    guard let canvasView else { return }
    let sorted = canvasView.drawing.strokes.sorted {
        $0.path.creationDate < $1.path.creationDate
    }

    let clock = ContinuousClock()
    let frameInterval: Duration = .seconds(1) / 60
    let speed = 0.75
    var completed: [PKStroke] = []

    for stroke in sorted {
        let maxParam = CGFloat(stroke.path.count - 1)
        guard maxParam > 0 else {
            completed.append(stroke)
            canvasView.drawing.strokes = completed
            continue
        }

        let strokeStart = clock.now
        var nextFrame = strokeStart + frameInterval
        while true {
            let elapsed = (clock.now - strokeStart) / .seconds(1)
            let time = min(stroke.path.parametricValue(0, offsetBy: .time(elapsed * speed)), maxParam)
            canvasView.drawing.strokes = completed + [stroke.substroke(range: 0...time)]
            guard time < maxParam else { break }

            try? await Task.sleep(until: nextFrame, clock: clock)
            if Task.isCancelled { return }
            nextFrame = nextFrame.advanced(by: frameInterval)
        }
        completed.append(stroke)
    }

    guard !Task.isCancelled else { return }
    canvasView.drawing.strokes = sorted
}
```

Reading it:

- Elapsed wall-clock time is turned into a parametric position with
  `parametricValue(0, offsetBy: .time(...))`, so the replay follows the stroke's recorded
  timing; `speed` scales it.
- The partial stroke is always `substroke(range: 0...time)`: from the start of the path to
  the current parametric value, clamped to `count - 1`.
- The live drawing is the animation surface. Each frame replaces `drawing.strokes`; at the
  end the full sorted array is written back.
- Early return on cancellation skips that final write.

## 8. Geometry helpers (sample code, not system API)

`GeometryHelpers.swift`, complete apart from the header comment:

```swift
import Foundation
import CoreGraphics
import UIKit

extension CGPath {
    var subpaths: [CGPath] {
        var results: [CGMutablePath] = []
        self.applyWithBlock { elementPtr in
            let element = elementPtr.pointee
            switch element.type {
            case .moveToPoint:
                let new = CGMutablePath()
                new.move(to: element.points[0])
                results.append(new)
            case .addLineToPoint:
                results.last?.addLine(to: element.points[0])
            case .addQuadCurveToPoint:
                results.last?.addQuadCurve(to: element.points[1], control: element.points[0])
            case .addCurveToPoint:
                results.last?.addCurve(to: element.points[2], control1: element.points[0], control2: element.points[1])
            case .closeSubpath:
                results.last?.closeSubpath()
            @unknown default:
                break
            }
        }
        return results
    }
}

extension CGPath {
    /// Loads an archived `UIBezierPath` data set named `name` from the app's
    /// asset catalog and returns its `CGPath`.
    static func load(named name: String) -> CGPath? {
        guard let data = NSDataAsset(name: name)?.data else { return nil }
        return try? CGPath.unarchived(from: data)
    }

    static func unarchived(from data: Data) throws -> CGPath {
        guard let bezier = try NSKeyedUnarchiver.unarchivedObject(
            ofClass: UIBezierPath.self,
            from: data
        ) else { throw CocoaError(.coderReadCorrupt) }
        return bezier.cgPath
    }
}
```

`subpaths` starts a new `CGMutablePath` at every `.moveToPoint`, which is what makes "one
`PKStroke` per subpath" work for multi-contour symbols.

Where the paths come from: the app loads no JSON. Each symbol is a data set in the asset
catalog (`Assets.xcassets/Flashcard Paths/heart.dataset`, `star`, `cloud`, `drop`) holding
a keyed archive of a `UIBezierPath`. The data set's `Contents.json`:

```json
{
  "data" : [
    {
      "filename" : "heart.data",
      "idiom" : "universal",
      "universal-type-identifier" : "dyn.ah62d4rv4ge80k2pyqe"
    }
  ],
  "info" : {
    "author" : "xcode",
    "version" : 1
  }
}
```

Loaded once per card, with an empty path as fallback (`Flashcard.swift`):

```swift
self.symbol = CGPath.load(named: symbolName) ?? CGMutablePath()
```

The same `CGPath` is drawn on the card by a small `Shape` that fits it to a rect, preserving
aspect ratio (`FlashcardView.swift`):

```swift
private struct CGPathShape: Shape {
    let cgPath: CGPath

    func path(in rect: CGRect) -> Path {
        let box = cgPath.boundingBoxOfPath
        guard !box.isEmpty else { return Path() }

        // Preserve aspect ratio.
        let scale = min(rect.width / box.width, rect.height / box.height)

        // Translate to origin, then scale, and then center in rect.
        var transform = CGAffineTransform.identity
            .translatedBy(x: rect.midX, y: rect.midY)
            .scaledBy(x: scale, y: scale)
            .translatedBy(x: -box.midX, y: -box.midY)

        return Path(cgPath.copy(using: &transform) ?? cgPath)
    }
}
```
