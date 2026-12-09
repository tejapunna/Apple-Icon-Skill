> Code excerpts are from Apple sample code, Copyright (c) 2026 Apple Inc., MIT License.

# Sample-defined helpers versus framework API

The sample reads as if RealityKit had properties such as `entity.manipulationComponent` and
methods such as `entity.openAssembly()`. It does not. Everything in the three files below is
**defined by the sample, copy it** into your project (or inline the equivalent) before using it.

The sample's project builds with `SWIFT_DEFAULT_ACTOR_ISOLATION = MainActor` and
`SWIFT_UPCOMING_FEATURE_MEMBER_IMPORT_VISIBILITY = YES`. The second setting is why each file
imports `os.log`, `simd` or `Observation` explicitly; keep those imports when copying.

## Inventory

### `Entity+ModelManipulator.swift` - all sample-defined

| Member | Kind | What it does |
|---|---|---|
| `clippingBoundsCacheComponent`, `clippingComponent`, `clippingTransformSyncComponent`, `collisionComponent`, `gestureComponent`, `hoverEffectComponent`, `inputTargetComponent`, `manipulationComponent`, `viewAttachmentComponent` | get/set properties | Sugar for `components[T.self]`. Assigning `nil` removes the component. Because they have setters, `entity.clippingComponent?.bounds = b` writes back. |
| `assemblyParent` | property | Descends through single-child wrapper nodes to the first entity with more than one child. `nil` when there is no such entity. |
| `assemblyChildren` | property | Direct children of `assemblyParent`: the parts a person manipulates when unlocked. |
| `attachLeafCollisionShapes()` | `async` method | Convex `CollisionComponent` on every entity in the subtree that has a `ModelComponent`. |
| `openAssembly()`, `closeAssembly()` | methods | Move `ManipulationComponent` + `InputTargetComponent` from root to parts and back. |
| `childrenOrNil` | property | Children sorted by name, `nil` when empty; the shape `OutlineGroup` wants. |
| `clippingState` | get/set property | Reads/writes the cache component's state and adds/removes `ClippingComponent`. |
| `currentClippingBounds` | property | `clippingComponent?.bounds`. |
| `updateActiveClippingBounds(_:)` | method | Sets `ClippingComponent.bounds` only. Use during a drag. |
| `updateClippingBounds(_:)` | method | Sets `ClippingComponent.bounds` and the cache. Use at drag end. |
| `expandAlongPrimaryAxis(offset:)` | method | Exploded view: picks an axis, lays children out along it, animates. |
| `locallyUpdateIsClipped`, `animateChild`, `calculateVolumeWeightedPositionVariance`, `findOptimalAxisForExpansion`, `layoutChildren`, `localOffsetForAxis` | `private` | Implementation of the two features above. |

### `BoundingBox+ModelManipulator.swift` - both members sample-defined

| Member | What it does |
|---|---|
| `init(lower:upper:)` | Builds a box, swapping per-axis values so `min <= max` even if a face was dragged past the opposite face. Calls the framework's `init(min:max:)`. |
| `constrain(_:)` | Clamps a point into the box. Uses the framework's `contains(_:)`, `min`, `max`. |

### `Axis+ModelManipulator.swift` - sample-defined type

Despite the file name this is not an extension. It declares a new `enum Axis3D` with cases
`xAxis`, `yAxis`, `zAxis` and two methods, `value(for:)` and `set(value:for:)`. It imports only `simd`.

### Other sample-defined names

`ClippingBoundsCacheComponent` (and its nested `ClippingState`), `ClippingTransformSyncComponent`,
`ClippingTransformSyncSystem`, `ClippingControlEntity` (and its nested `ClippingControlError`),
`ClippingPlaneControlEntity`, `ClippingPlane`, `ClippingController`, `AppModel` (and nested
`ImmersiveSpaceState`, `ViewState`), `ContentWindow`, `ImmersiveScene`, `ToggleLabel`,
`loadingIndicatorOverlay(appModel:)`, `Logger.logger`.

### Framework API the sample's helpers and entity classes call (all appear verbatim in the sample)

`components[T.self]`, `children`, `name`, `id`, `parent`, `transform`, `isEnabled`,
`addChild(_:)`, `removeFromParent()`, `visualBounds(recursive:relativeTo:)`,
`position(relativeTo:)`, `setPosition(_:relativeTo:)`, `transformMatrix(relativeTo:)`,
`convert(position:to:)`, `convert(position:from:)`, `convert(direction:to:)`,
`convert(direction:from:)`, `move(to:relativeTo:duration:)`, `playAnimation(_:)`,
`Transform(matrix:)`, `ModelComponent` (`.mesh`), `MeshResource`,
`ShapeResource.generateConvex(from:)`, `CollisionComponent(shapes:mode:)`,
`InputTargetComponent()`, `ManipulationComponent()`, `ClippingComponent(bounds:)`,
`FromToByAction(to:mode:timing:isAdditive:)`,
`AnimationResource.makeActionAnimation(for:bindTarget:)`, `BoundingBox()`,
`BoundingBox(min:max:)`, `.min`, `.max`, `.center`, `.extents`, `contains(_:)`.

## Source: `Entity+ModelManipulator.swift`

Doc comments are trimmed (`// ...`); code is unchanged.

```swift
import os.log
import RealityKit
import simd
import SwiftUI

/// Convenience accessors for custom Entity Component System (ECS) components used by the model manipulator.
extension Entity {
    var clippingBoundsCacheComponent: ClippingBoundsCacheComponent? {
        get { components[ClippingBoundsCacheComponent.self] }
        set { components[ClippingBoundsCacheComponent.self] = newValue }
    }

    var clippingComponent: ClippingComponent? {
        get { components[ClippingComponent.self] }
        set { components[ClippingComponent.self] = newValue }
    }

    var clippingTransformSyncComponent: ClippingTransformSyncComponent? {
        get { components[ClippingTransformSyncComponent.self] }
        set { components[ClippingTransformSyncComponent.self] = newValue }
    }

    var collisionComponent: CollisionComponent? {
        get { components[CollisionComponent.self] }
        set { components[CollisionComponent.self] = newValue }
    }

    var gestureComponent: GestureComponent? {
        get { components[GestureComponent.self] }
        set { components[GestureComponent.self] = newValue }
    }

    var hoverEffectComponent: HoverEffectComponent? {
        get { components[HoverEffectComponent.self] }
        set { components[HoverEffectComponent.self] = newValue }
    }

    var inputTargetComponent: InputTargetComponent? {
        get { components[InputTargetComponent.self] }
        set { components[InputTargetComponent.self] = newValue }
    }

    var manipulationComponent: ManipulationComponent? {
        get { components[ManipulationComponent.self] }
        set { components[ManipulationComponent.self] = newValue }
    }

    var viewAttachmentComponent: ViewAttachmentComponent? {
        get { components[ViewAttachmentComponent.self] }
        set { components[ViewAttachmentComponent.self] = newValue }
    }
}

// MARK: - Assembly support

extension Entity {
    /// Returns the direct children of the assembly parent, representing individual parts.
    var assemblyChildren: [Entity] {
        assemblyParent?.children.compactMap { $0 } ?? []
    }

    /// Finds the nearest ancestor that contains multiple children, serving as the assembly root.
    var assemblyParent: Entity? {
        if children.count > 1 {
            return self
        }
        // Recurse through single-child nodes because USDZ files often have wrapper/transform nodes.
        return children.first?.assemblyParent
    }

    // ...
    func attachLeafCollisionShapes() async {
        // Collect every (entity, mesh) pair up front to distribute the work.
        var targets: [(entity: Entity, mesh: MeshResource, name: String)] = []
        var stack: [Entity] = [self]
        while let entity = stack.popLast() {
            if let mesh = entity.components[ModelComponent.self]?.mesh {
                targets.append((entity, mesh, entity.name))
            }
            stack.append(contentsOf: entity.children)
        }

        await withTaskGroup(of: (Int, ShapeResource?, String?).self) { group in
            for (index, target) in targets.enumerated() {
                let mesh = target.mesh
                group.addTask {
                    do {
                        let shape = try await ShapeResource.generateConvex(from: mesh)
                        return (index, shape, nil)
                    } catch {
                        return (index, nil, "\(error)")
                    }
                }
            }

            for await (index, shape, errorDescription) in group {
                if let shape {
                    targets[index].entity.collisionComponent =
                        CollisionComponent(shapes: [shape], mode: .trigger)
                } else if let errorDescription {
                    Logger.logger.error(
                        "Failed to build collision shape for \(targets[index].name): \(errorDescription)"
                    )
                }
            }
        }
    }

    /// Opens the assembly by enabling individual manipulation of each child part.
    func openAssembly() {
        // Remove manipulation from the root so gestures pass through to individual children.
        manipulationComponent = nil
        inputTargetComponent = nil

        for child in assemblyChildren {
            child.inputTargetComponent = InputTargetComponent()

            var manipulation = ManipulationComponent()
            manipulation.releaseBehavior = .stay
            child.manipulationComponent = manipulation
        }
    }

    /// Closes the assembly by removing individual part manipulation and restoring whole-model interaction.
    func closeAssembly() {
        // Remove per-child gesture handling so children no longer intercept input.
        for child in assemblyChildren {
            child.manipulationComponent = nil
            child.inputTargetComponent = nil
        }

        // Re-enable root-level gesture handling to manipulate the model as a whole.
        inputTargetComponent = InputTargetComponent()
        var manipulation = ManipulationComponent()
        manipulation.releaseBehavior = .stay
        manipulationComponent = manipulation
    }
}

// MARK: - Hierarchy traversal

extension Entity {
    /// Returns the entity's children sorted by name, or `nil` when there are none.
    ///
    /// The optional result is the shape `OutlineGroup` expects to identify leaf nodes.
    var childrenOrNil: [Entity]? {
        let sorted = children.sorted { $0.name < $1.name }
        return sorted.isEmpty ? nil : sorted
    }
}

// MARK: - Clipping support

extension Entity {
    /// The current clipping state, controlling whether the entity is actively clipped.
    var clippingState: ClippingBoundsCacheComponent.ClippingState {
        get {
            clippingBoundsCacheComponent?.clippingState ?? .off
        }
        set {
            if newValue == clippingState { return }
            clippingBoundsCacheComponent?.clippingState = newValue
            let shouldClip = (newValue == .active || newValue == .editing)
            locallyUpdateIsClipped(shouldClip)
        }
    }

    /// The bounding box currently applied to the clipping primitive, if any.
    var currentClippingBounds: BoundingBox? {
        return clippingComponent?.bounds
    }

    /// Updates the active clipping bounds without persisting the change to the cache.
    func updateActiveClippingBounds(_ bounds: BoundingBox) {
        clippingComponent?.bounds = bounds
    }

    /// Updates both the active clipping bounds and the persisted cache.
    func updateClippingBounds(_ bounds: BoundingBox) {
        clippingComponent?.bounds = bounds
        clippingBoundsCacheComponent?.storedClippingBounds = bounds
    }

    // MARK: - Private behavior

    private func locallyUpdateIsClipped(_ newValue: Bool) {
        if newValue {
            if clippingComponent == nil {
                let bounds = clippingBoundsCacheComponent?.storedClippingBounds ?? BoundingBox()
                clippingComponent = ClippingComponent(bounds: bounds)
            } else if let bounds = clippingBoundsCacheComponent?.storedClippingBounds {
                clippingComponent?.bounds = bounds
            }
            clippingComponent?.shouldClipChildren = true
        } else {
            // Cache current bounds before removing the component so they persist for the next activation.
            if let bounds = clippingComponent?.bounds {
                clippingBoundsCacheComponent?.storedClippingBounds = bounds
            }
            clippingComponent = nil
        }
    }
}

// MARK: - Expansion support

extension Entity {
    // ...
    func expandAlongPrimaryAxis(offset: Float) {
        let axis = findOptimalAxisForExpansion()
        layoutChildren(along: axis, additionalOffset: offset)
    }

    // MARK: - Private behavior

    private func animateChild(_ child: Entity, along axis: Axis3D, delta: Float) {
        let childPos = child.position(relativeTo: self)
        let newLocalPos = axis.set(value: axis.value(for: childPos) + delta, for: childPos)
        let newWorldPos = convert(position: newLocalPos, to: nil)

        // Use a world-space (scene mode) transform so the animation remains correct even if
        // the parent entity is moving or the person rotates the model midanimation.
        var transform = Transform(matrix: child.transformMatrix(relativeTo: nil))
        transform.translation = newWorldPos

        let action = FromToByAction(to: transform,
                                    mode: .scene,
                                    timing: .easeInOut,
                                    isAdditive: false)
        if let animation = try? AnimationResource.makeActionAnimation(
            for: action, bindTarget: .transform
        ) {
            child.playAnimation(animation)
        }
    }

    private func calculateVolumeWeightedPositionVariance() -> SIMD3<Float> {
        guard children.count > 1 else { return .zero }

        // `visualBounds(recursive: true)` is expensive. The app caches bounds in entity-local
        // space at load time and reuses them here rather than recomputing the full hierarchy.
        let centerAndVolume = children.compactMap { child -> (SIMD3<Float>, Float)? in
            let bounds = child.visualBounds(recursive: true, relativeTo: self)
            let extents = bounds.extents
            let volume = extents.x * extents.y * extents.z
            return (bounds.center, volume)
        }

        guard !centerAndVolume.isEmpty else { return .zero }

        let positions = centerAndVolume.map(\.0)
        let volumes = centerAndVolume.map(\.1)
        let totalVolume = volumes.reduce(0, +)
        guard totalVolume > 0 else { return .zero }

        let mean = zip(positions, volumes)
            .map { $0 * $1 }
            .reduce(.zero, +) / totalVolume

        return zip(positions, volumes)
            .map { position, volume in
                let diff = position - mean
                return SIMD3<Float>(
                    diff.x * diff.x * volume,
                    diff.y * diff.y * volume,
                    diff.z * diff.z * volume
                )
            }
            .reduce(.zero, +) / totalVolume
    }

    private func findOptimalAxisForExpansion() -> Axis3D {
        let variances = calculateVolumeWeightedPositionVariance()
        let axis: Axis3D
        if variances.z > variances.x && variances.z > variances.y {
            axis = .zAxis
        } else if variances.y > variances.z && variances.y > variances.x {
            axis = .yAxis
        } else {
            axis = .xAxis
        }
        return axis
    }

    private func layoutChildren(along axis: Axis3D, additionalOffset: Float) {
        guard children.count > 1 else { return }

        let localOffset = localOffsetForAxis(axis, additionalOffset: additionalOffset)

        let sorted = children.sorted { lhs, rhs in
            let lhsBounds = lhs.visualBounds(recursive: true, relativeTo: self)
            let rhsBounds = rhs.visualBounds(recursive: true, relativeTo: self)
            return axis.value(for: lhsBounds.center) < axis.value(for: rhsBounds.center)
        }

        guard let first = sorted.first else { return }
        var previousMax = first.visualBounds(recursive: true, relativeTo: self).max

        for child in sorted.dropFirst() {
            let childBounds = child.visualBounds(recursive: true, relativeTo: self)
            let delta = axis.value(for: previousMax) -
                        axis.value(for: childBounds.min) + localOffset

            animateChild(child, along: axis, delta: delta)

            previousMax = axis.set(
                value: axis.value(for: childBounds.max) + delta,
                for: childBounds.max
            )
        }
    }

    private func localOffsetForAxis(_ axis: Axis3D, additionalOffset: Float) -> Float {
        // Convert the world-space offset into local space by dividing the entity's accumulated
        // scale along the expansion axis, so the visual gap remains consistent at any scale.
        let matrix = transformMatrix(relativeTo: nil)
        let worldScaleAlongAxis: Float
        switch axis {
        case .xAxis: worldScaleAlongAxis = simd_length(SIMD3<Float>(matrix.columns.0.x, matrix.columns.0.y, matrix.columns.0.z))
        case .yAxis: worldScaleAlongAxis = simd_length(SIMD3<Float>(matrix.columns.1.x, matrix.columns.1.y, matrix.columns.1.z))
        case .zAxis: worldScaleAlongAxis = simd_length(SIMD3<Float>(matrix.columns.2.x, matrix.columns.2.y, matrix.columns.2.z))
        }
        return worldScaleAlongAxis > 0 ? additionalOffset / worldScaleAlongAxis : additionalOffset
    }
}
```

Notes on reading this file:

- The doc comment on `assemblyParent` says "nearest ancestor", but the code walks **down**:
  it returns `self` if it has more than one child, otherwise recurses into its only child.
  The article describes it as descending to the first entity with more than one part.
- The comment inside `calculateVolumeWeightedPositionVariance()` says bounds are cached and reused,
  but the code calls `visualBounds(recursive: true, relativeTo: self)` for each child. The only
  cached bounds in the sample are the root's clipping bounds. Follow the code, not the comment.
- `attachLeafCollisionShapes()` uses `mode: .trigger` for part colliders. The sources do not
  explain that choice.
- `.compactMap { $0 }` in `assemblyChildren` only converts the children collection to `[Entity]`.

## Source: `BoundingBox+ModelManipulator.swift`

```swift
import RealityKit

extension BoundingBox {
    /// Creates a bounding box that automatically corrects swapped lower and upper bounds.
    init(lower: SIMD3<Float>, upper: SIMD3<Float>) {
        self.init(
            min: SIMD3<Float>(Swift.min(lower.x, upper.x), Swift.min(lower.y, upper.y), Swift.min(lower.z, upper.z)),
            max: SIMD3<Float>(Swift.max(lower.x, upper.x), Swift.max(lower.y, upper.y), Swift.max(lower.z, upper.z))
        )
    }

    /// Clamps a point to lie within the bounding box.
    func constrain(_ point: SIMD3<Float>) -> SIMD3<Float> {
        if contains(point) {
            return point
        }
        var newPoint = point
        newPoint.clamp(lowerBound: min, upperBound: max)
        return newPoint
    }
}
```

`Swift.min` / `Swift.max` are qualified because inside the extension the bare names resolve to
the box's own `min` and `max` properties.

## Source: `Axis+ModelManipulator.swift`

```swift
import simd

enum Axis3D {
    case xAxis
    case yAxis
    case zAxis

    /// Returns the component of the vector that corresponds to this axis.
    func value(for vector: SIMD3<Float>) -> Float {
        switch self {
        case .xAxis: return vector.x
        case .yAxis: return vector.y
        case .zAxis: return vector.z
        }
    }

    /// Returns a new vector with the component for this axis replaced by the given value.
    func set(value: Float, for vector: SIMD3<Float>) -> SIMD3<Float> {
        var result = vector
        switch self {
        case .xAxis: result.x = value
        case .yAxis: result.y = value
        case .zAxis: result.z = value
        }
        return result
    }
}
```

## Source: `Logger+ModelManipulator.swift`

The other files call `Logger.logger`; it is this static, not framework API.

```swift
import os.log

extension Logger {
    /// The app-wide logger used for diagnostic messages.
    static let logger = Logger(subsystem: "com.example.ModelManipulator", category: "ModelManipulator")
}
```
