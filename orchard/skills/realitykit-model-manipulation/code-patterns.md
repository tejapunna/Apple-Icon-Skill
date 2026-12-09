> Code excerpts are from Apple sample code, Copyright (c) 2026 Apple Inc., MIT License.

# Manipulation and clipping patterns

Source: Apple's `ModelManipulator` sample (visionOS 27.0 deployment target) and its article.
Accessors such as `entity.manipulationComponent` and helpers such as `attachLeafCollisionShapes()`
are **defined by the sample, copy it** - their source is in sample-helpers.md.

In the excerpts, code lines are unchanged; some doc comments and `// MARK:` lines are left out, and
`// ...` marks omitted code. Blocks marked `// WRONG` are counter-examples and may contain API
that does not exist.

Contents: 1. Make a model manipulable - 2. Lock and unlock - 3. What the sample does not show -
4. Clipping: the framework part - 5. Cache component and state machine - 6. `ClippingPlane` -
7. One handle - 8. The control entity and drag math - 9. Sync component and system -
10. Coordinating from the app model - 11. Checks before you ship

---

## 1. Make a model manipulable

`ImmersiveView.makeModelEntity(from:)` does all configuration in one place:

```swift
private func makeModelEntity(from url: URL) async throws -> Entity {
    // Load with `Entity`, not `ModelEntity`, to preserve the part hierarchy that assembly
    // expansion, the outline view, and per-leaf collision shapes depend on.
    let entity = try await Entity(contentsOf: url)

    // Attach a convex-hull `CollisionComponent` to every leaf entity that owns a
    // `ModelComponent`. The shapes are built once from each mesh, so opening or
    // closing the assembly later doesn't have to rebuild collision from visual bounds.
    await entity.attachLeafCollisionShapes()

    let bounds = entity.visualBounds(recursive: true, relativeTo: entity)

    // Configure the manipulation component.
    var manipulation = ManipulationComponent()
    // The model stays wherever the person leaves it, rather than snapping back to its origin.
    manipulation.releaseBehavior = .stay
    entity.manipulationComponent = manipulation

    // Configure clipping bounds cache using the model's visual bounds.
    let clippingBoundsCache = ClippingBoundsCacheComponent(storedClippingBounds: bounds)
    entity.clippingBoundsCacheComponent = clippingBoundsCache

    // `InputTargetComponent` turns on gesture recognition.
    // `HoverEffectComponent` provides visual feedback when the person looks at the model.
    entity.inputTargetComponent = InputTargetComponent()
    entity.hoverEffectComponent = HoverEffectComponent()

    // Position and scale the entity to fit comfortably in the view.
    let maxExtent = max(bounds.extents.x, bounds.extents.y, bounds.extents.z)
    let scale = Self.targetModelSize / maxExtent
    entity.scale = [scale, scale, scale]
    entity.position = Self.modelPosition - (bounds.center * scale)

    return entity
}
```

What ends up where:

| Component | Placed on | Notes |
|---|---|---|
| `CollisionComponent(shapes: [shape], mode: .trigger)` | every descendant with a `ModelComponent` | shape from `ShapeResource.generateConvex(from: mesh)`, built concurrently in a task group, once |
| `ManipulationComponent` with `releaseBehavior = .stay` | root | moved to the parts when unlocked |
| `InputTargetComponent()` | root | moved together with the manipulation component |
| `HoverEffectComponent()` | root | stays on the root in both modes |
| `ClippingBoundsCacheComponent` (sample type) | root | model-local visual bounds, taken before scaling |

The article's reason for the colliders: a `ManipulationComponent` performs gestures only where an
entity has a `CollisionComponent`, so every part gets one up front "so gestures can find them".
The root receives a collider of its own only if it happens to have a `ModelComponent`.

The same setup without the sample's accessors (adapted from the accessor bodies, not verbatim):

```swift
var manipulation = ManipulationComponent()
manipulation.releaseBehavior = .stay
entity.components[ManipulationComponent.self] = manipulation
entity.components[InputTargetComponent.self] = InputTargetComponent()
entity.components[HoverEffectComponent.self] = HoverEffectComponent()
```

Tempting but wrong:

```swift
// WRONG: hand-rolled transform gestures. With ManipulationComponent none of this is needed,
// and it will not match system behaviour.
RealityView { content in /* ... */ }
    .gesture(DragGesture().targetedToAnyEntity().onChanged { value in
        value.entity.position = /* convert value.location3D ... */
    })
    .gesture(RotateGesture3D().targetedToAnyEntity().onChanged { _ in /* ... */ })
    .gesture(MagnifyGesture().targetedToAnyEntity().onChanged { _ in /* ... */ })
```

```swift
// WRONG: flattens or loses the part hierarchy the lock, expand and outline features need.
let model = try await ModelEntity(contentsOf: url)

// WRONG: one coarse collider on the root. Parts can no longer be hit individually after
// unlocking, and the sample's rule "colliders never change" is broken.
entity.collisionComponent = CollisionComponent(shapes: [.generateBox(size: bounds.extents)])
```

## 2. Lock and unlock (whole model versus parts)

The model starts locked: the root carries manipulation, so the assembly moves as one.
`AppModel.toggleModelLock()` flips a flag and calls one of two sample helpers:

```swift
func toggleModelLock() {
    guard let entity = modelEntity else { return }
    isModelLocked.toggle()
    if isModelLocked {
        entity.closeAssembly()
    } else {
        entity.openAssembly()
    }
}
```

- `openAssembly()` sets the root's `manipulationComponent` and `inputTargetComponent` to `nil`
  ("so gestures pass through to individual children"), then gives every entity in
  `assemblyChildren` an `InputTargetComponent()` and a `ManipulationComponent` with
  `releaseBehavior = .stay`.
- `closeAssembly()` removes both components from each part and puts fresh ones on the root.
- Neither touches colliders, transforms or hover effects.
- The parts are the direct children of `assemblyParent`, the first entity (going down from the
  root) with more than one child. If the model has no such entity, `assemblyParent` is `nil` and
  `openAssembly()` would strip the root's components and give them to nothing. The sample prevents
  that by disabling the Lock and Expand buttons when `isModelExpandable` is `false`; keep that guard.

Bodies of both helpers: sample-helpers.md.

## 3. What the sample does not show

- **Manipulation events.** The sample subscribes to none. It never needs to know when a
  manipulation begins or ends, because `releaseBehavior = .stay` leaves the entity in place and
  the sync system reads the transform every frame.
- **Other `ManipulationComponent` configuration.** Only `releaseBehavior` is set, only to `.stay`.
  The article describes the effect: the model stays where a person puts it "instead of snapping
  the model back to its origin".
- **Solid collisions during manipulation.** The article points to a separate document,
  "manipulating-entities-with-solid-collisions".

For any of these: not shown in the sample - check the documentation. Do not guess event or
property names.

What the sample does observe is component state, through `Observations` (section 10).

---

## 4. Clipping: the framework part

The whole framework surface the sample uses for clipping is three members:

```swift
clippingComponent = ClippingComponent(bounds: bounds)   // bounds: BoundingBox
clippingComponent?.bounds = bounds
clippingComponent?.shouldClipChildren = true
```

(`clippingComponent` is the sample accessor for `components[ClippingComponent.self]`.)

- Geometry outside `bounds` is discarded. The box is in the clipped entity's own space: the sample
  always computes it with `visualBounds(recursive: true, relativeTo: entity)` and converts drag
  deltas into the entity's space before changing it.
- `shouldClipChildren = true` is what makes the cut reach nested parts. The sample sets it every
  time it enables clipping.
- Turning clipping off means removing the component (`clippingComponent = nil`).
- The component sits on the model root, the same entity that carries the cache component.

```swift
// WRONG: invented. The sample and article show no plane-based or shape-based clipping API.
entity.components.set(ClippingPlaneComponent(normal: [1, 0, 0], distance: 0.2))
entity.clippingComponent = ClippingComponent(planes: [plusX, minusY])
entity.clippingComponent?.isEnabled = false          // WRONG: the sample removes the component instead
```

## 5. Cache component and state machine (sample-defined)

```swift
struct ClippingBoundsCacheComponent: Component {
    /// The current clipping state for this entity.
    var clippingState: ClippingState = .off
    /// The cached bounding box used for clipping calculations.
    var storedClippingBounds: BoundingBox
}

extension ClippingBoundsCacheComponent {
    /// Represents whether clipping is off, actively applied, or being edited.
    enum ClippingState: Codable {
        case editing
        case off
        case active

        /// A Boolean value that indicates whether clipping is active.
        var isClipping: Bool { self != .off }
        /// A Boolean value that indicates whether the person is editing the clip.
        var isEditing: Bool { self == .editing }
    }
}
```

| State | `ClippingComponent` on model | Handle entity in scene |
|---|---|---|
| `.off` | removed | removed, controller discarded |
| `.active` | present | removed from parent, controller kept |
| `.editing` | present | added as sibling of the model |

`entity.clippingState` (sample accessor, source in sample-helpers.md) is the single switch. Its
setter ignores a repeated value, stores the state in the cache component, and calls the private
`locallyUpdateIsClipped(_:)`, which:

- when enabling: creates `ClippingComponent(bounds:)` from `storedClippingBounds` (or resets the
  existing component's `bounds` to it) and sets `shouldClipChildren = true`;
- when disabling: copies `clippingComponent?.bounds` into `storedClippingBounds`, then sets
  `clippingComponent = nil`.

Initial value of the cache: `ClippingBoundsCacheComponent(storedClippingBounds: bounds)` with the
model's full visual bounds, so the first activation clips nothing.

Two writers, used at different moments:

```swift
/// Updates the active clipping bounds without persisting the change to the cache.
func updateActiveClippingBounds(_ bounds: BoundingBox) {
    clippingComponent?.bounds = bounds
}

/// Updates both the active clipping bounds and the persisted cache.
func updateClippingBounds(_ bounds: BoundingBox) {
    clippingComponent?.bounds = bounds
    clippingBoundsCacheComponent?.storedClippingBounds = bounds
}
```

## 6. `ClippingPlane`: per-face geometry (sample-defined)

One case per face of the box. Everything per-axis is a `switch` here.

```swift
enum ClippingPlane: CaseIterable {
    case minusX
    case minusY
    case minusZ
    case plusX
    case plusY
    case plusZ

    /// The unit direction vector along which this plane constrains clipping.
    var constrainedDirection: SIMD3<Float> {
        switch self {
        case .minusX:
            return SIMD3<Float>(-1.0, 0.0, 0.0)
        // ... minusY (0,-1,0), minusZ (0,0,-1), plusX (1,0,0), plusY (0,1,0)
        case .plusZ:
            return SIMD3<Float>(0.0, 0.0, 1.0)
        }
    }

    /// A human-readable name for this clipping plane.
    var name: String {
        // ... "-X Clipping Plane", "-Y Clipping Plane", "-Z Clipping Plane",
        //     "+X Clipping Plane", "+Y Clipping Plane", "+Z Clipping Plane"
    }

    /// The rotation quaternion that orients this plane in 3D space.
    var rotation: simd_quatf {
        switch self {
        case .minusX:
            return simd_quatf(angle: -.pi / 2, axis: SIMD3<Float>(0.0, 0.0, 1.0))
        case .minusY:
            return simd_quatf(angle: 0.0, axis: SIMD3<Float>(0.0, 0.0, 1.0))
        case .minusZ:
            return simd_quatf(angle: -.pi / 2, axis: SIMD3<Float>(1.0, 0.0, 0.0))
        case .plusX:
            return simd_quatf(angle: .pi / 2, axis: SIMD3<Float>(0.0, 0.0, 1.0))
        case .plusY:
            return simd_quatf(angle: 0.0, axis: SIMD3<Float>(0.0, 0.0, 1.0))
        case .plusZ:
            return simd_quatf(angle: .pi / 2, axis: SIMD3<Float>(1.0, 0.0, 0.0))
        }
    }

    /// Returns the position offset for this plane relative to the center of the given bounding box.
    func offset(for bounds: BoundingBox) -> SIMD3<Float> {
        switch self {
        case .minusX:
            return SIMD3<Float>(-bounds.extents.x * 0.5, 0.0, 0.0)
        // ... the same pattern for the other five faces: +/- half the extent on that axis
        case .plusZ:
            return SIMD3<Float>(0.0, 0.0, bounds.extents.z * 0.5)
        }
    }

    /// Returns the scale that sizes this plane to cover the given bounding box.
    func scale(for bounds: BoundingBox) -> SIMD3<Float> {
        var scale = abs(rotation.act(bounds.extents))
        scale.y = 1.0
        return scale
    }
}
```

How to read it:

- The quad mesh is horizontal (`.generatePlane(width:depth:)`, thin in Y). The Y faces need no
  rotation; the X faces rotate a quarter turn about Z; the Z faces rotate a quarter turn about X.
- `scale(for:)` rotates the box extents into the quad's unrotated frame so that the quad's X and Z
  scale match the two in-plane extents of that face. `abs` removes the sign the quarter turn
  introduces. Y is forced to 1 so the quad's thickness (and its thin collider) is never scaled.
- `offset(for:)` plus `bounds.center` puts the quad on its face.
- `constrainedDirection` is the only direction a drag may move that quad.

## 7. One handle: `ClippingPlaneControlEntity` (sample-defined)

An outer entity that is translated onto the face, holding an inner quad that is rotated and scaled.

```swift
final class ClippingPlaneControlEntity: Entity {
    /// The clipping plane this entity controls.
    private(set) var clippingPlane: ClippingPlane
    private var plane: Entity

    init(clippingPlane: ClippingPlane) {
        var material = SimpleMaterial(color: .white.withAlphaComponent(0.2), isMetallic: false)
        // Disable face culling so the plane is visible from both sides as the person orbits around the model.
        material.faceCulling = .none

        self.clippingPlane = clippingPlane
        let size: Float = 1.005

        plane = ModelEntity(mesh: .generatePlane(width: size, depth: size),
                             materials: [material])
        // Use a thin box for collision rather than a zero-thickness shape. Zero-volume
        // collision shapes produce unpredictable results due to undefined API behavior.
        plane.collisionComponent = CollisionComponent(
            shapes: [ShapeResource.generateBox(size: SIMD3<Float>(size, 0.005, size))]
        )
        plane.inputTargetComponent = InputTargetComponent()
        plane.hoverEffectComponent = HoverEffectComponent(
            .shader(HoverEffectComponent.ShaderHoverEffectInputs(fadeInDuration: 1.0, fadeOutDuration: 1.0))
        )

        plane.transform.rotation = clippingPlane.rotation
        plane.name = clippingPlane.name

        super.init()
        name = "Parent-" + clippingPlane.name
        addChild(plane)

        // The gesture targets the subplane (which has the collision shape) but delegates
        // handling to the parent `ClippingControlEntity`, which coordinates all six planes.
        plane.gestureComponent = GestureComponent(
            DragGesture(minimumDistance: 0.001, coordinateSpace3D: plane)
                .targetedToEntity(plane)
                // Weak self avoids a retain cycle: Entity -> GestureComponent -> closure -> Entity.
                .onChanged { [weak self] value in
                    (self?.parent as? ClippingControlEntity)?.handleDragChanged(value)
                }
                .onEnded { [weak self] value in
                    (self?.parent as? ClippingControlEntity)?.handleDragEnded(value)
                }
        )
    }

    /// Repositions and scales the plane to fit the given bounding box.
    func makeFit(to bounds: BoundingBox) {
        plane.scale = clippingPlane.scale(for: bounds)
        transform.translation = bounds.center + clippingPlane.offset(for: bounds)
    }

    /// Required by `Entity` but never called directly. Use `init(clippingPlane:)` instead.
    required init() {
        fatalError("init() has not been implemented. Use init(clippingPlane:).")
    }
}
```

Points that are easy to get wrong:

- The gesture is attached to the entity with `GestureComponent`. The sample puts no `.gesture(...)`
  modifier on its `RealityView`; each handle carries its own drag gesture and forwards the values
  to its parent, which is why the closures cast `self?.parent` to `ClippingControlEntity`.
- `coordinateSpace3D: plane` means `value.location3D` arrives in the inner quad's local space.
  The drag math depends on that (section 8, step 1).
- The quad is 1.005 units wide and scaled by the face extents, so each handle is slightly larger
  than the face it sits on.
- Subclassing `Entity` requires `required init()`. This class makes it a `fatalError`;
  `ClippingControlEntity` makes it call `super.init()` because its factory uses it.
- The handle collider uses the default mode; only the model's part colliders pass `mode: .trigger`.

## 8. The control entity and drag math: `ClippingControlEntity` (sample-defined)

Owns the six handles, knows which model it clips, and converts drags into box edits.

```swift
final class ClippingControlEntity: Entity {
    private weak var clippedEntity: Entity?
    private var firstEventLocationInWorld: SIMD3<Float>?
    private var mostRecentBounds: BoundingBox?
    private var planeLocationStartOfDragInWorld: SIMD3<Float>?
    private var planes: [ClippingPlane: ClippingPlaneControlEntity] = [:]

    static func makeEntity() async throws -> ClippingControlEntity {
        let entity = ClippingControlEntity()
        for plane in ClippingPlane.allCases {
            let control = ClippingPlaneControlEntity(clippingPlane: plane)
            entity.planes[plane] = control
            entity.addChild(control)
        }
        entity.name = "Clipping Control"
        return entity
    }

    /// Required by `Entity` but never called externally. Use `makeEntity()` instead.
    required init() {
        super.init()
    }

    /// Attaches clipping planes to the specified model entity and begins clipping.
    func clipEntity(_ model: Entity) throws {
        guard model.parent != nil else {
            throw ClippingControlError.clippedEntityMustHaveParent
        }

        let bounds = model.clippingBoundsCacheComponent?.storedClippingBounds
            ?? model.visualBounds(recursive: true, relativeTo: model)

        transform = model.transform
        makeFit(to: bounds)
        clippedEntity = model

        // Sync ensures the clipping planes follow the model if it moves, such as when using a drag gesture.
        model.clippingTransformSyncComponent = ClippingTransformSyncComponent(clippingControl: self)
    }

    /// Resizes all clipping plane controls to match the currently clipped entity's bounds.
    func resizePlanesToMatchClippedBounds() throws {
        guard let clippedEntity else {
            throw ClippingControlError.clippedEntityNotFound
        }
        guard let clippingBounds = clippedEntity.currentClippingBounds else {
            throw ClippingControlError.clippedEntityMustHaveClippingEnabled
        }
        for plane in planes.values {
            plane.makeFit(to: clippingBounds)
        }
    }

    /// Removes clipping planes from the specified model entity.
    func unclipEntity(_ model: Entity) {
        model.clippingTransformSyncComponent = nil
        clippedEntity = nil
    }

    // Repositions and scales all six planes to sit on the faces of the bounding box.
    private func makeFit(to bounds: BoundingBox) {
        for plane in planes.values {
            plane.makeFit(to: bounds)
        }
    }
    // ... drag handling below
}

extension ClippingControlEntity {
    enum ClippingControlError: Error {
        case clippedEntityMustHaveClippingEnabled
        case clippedEntityMustHaveParent
        case missingStoredClippingBounds
        case clippedEntityNotFound
    }
}
```

Why `transform = model.transform` matters: the control is added to the model's parent, so with an
identical transform its local space coincides with the model's. `makeFit(to:)` can then place the
handles straight from model-local bounds with no conversion. Section 9 keeps the two equal.

`clipEntity(_:)` reads the cache, so it works before a `ClippingComponent` exists.
`resizePlanesToMatchClippedBounds()` reads the live component and throws
`clippedEntityMustHaveClippingEnabled` without one.

### Drag changed

```swift
func handleDragChanged(_ value: EntityTargetValue<DragGesture.Value>) {
    guard let clippedEntity else {
        // ... log and return
    }

    guard let activePlane = planes.first(where: { $0.value.id == value.entity.parent?.id })?.value else {
        // ... log and return
    }

    disableInactivePlanes(except: value.entity.parent?.id)

    let constrainedDeltaInWorld = computeConstrainedDelta(value: value, activePlane: activePlane)

    updatePlanePosition(
        activePlane: activePlane,
        constrainedDelta: constrainedDeltaInWorld,
        clippedEntity: clippedEntity
    )

    updateClippingBounds(
        constrainedDelta: constrainedDeltaInWorld,
        activePlane: activePlane,
        clippedEntity: clippedEntity
    )
}

private func disableInactivePlanes(except activeParentID: Entity.ID?) {
    for plane in planes.values where plane.id != activeParentID {
        plane.isEnabled = false
    }
}
```

`value.entity` is the inner quad; its parent is the `ClippingPlaneControlEntity`, which is how the
active handle is found. The other five handles are hidden (`isEnabled = false`) for the duration.

Step 1, constrain the drag to the face normal:

```swift
private func computeConstrainedDelta(
    value: EntityTargetValue<DragGesture.Value>,
    activePlane: ClippingPlaneControlEntity
) -> SIMD3<Float> {
    // The gesture provides `location3D` in the plane's local coordinate space.
    let eventLocationInPlane = SIMD3<Float>(Float(value.location3D.x), Float(value.location3D.y), Float(value.location3D.z))
    // Convert to world-space so the app can compute a meaningful delta regardless of entity hierarchy.
    let eventLocationInWorld = value.entity.convert(position: eventLocationInPlane, to: nil)

    if firstEventLocationInWorld == nil {
        firstEventLocationInWorld = eventLocationInWorld
    }

    guard let firstLocation = firstEventLocationInWorld else { return .zero }
    let eventDeltaInWorld = eventLocationInWorld - firstLocation
    // Convert delta into entity-local space where axes are axis-aligned, making projection simple.
    let eventDeltaInLocal = convert(direction: eventDeltaInWorld, from: nil)

    // Project the drag delta onto the plane's constrained axis so the plane only moves perpendicular to its face.
    let localVector = activePlane.clippingPlane.constrainedDirection
    let constrainedDeltaInLocal = localVector * (dot(eventDeltaInLocal, localVector) / dot(localVector, localVector))

    // Convert back to world space for applying the position update.
    return convert(direction: constrainedDeltaInLocal, to: nil)
}
```

The delta is always measured from the **first** event of the drag, not from the previous event.

Step 2, move the handle, clamped to the model's full visual bounds:

```swift
private func updatePlanePosition(
    activePlane: ClippingPlaneControlEntity,
    constrainedDelta: SIMD3<Float>,
    clippedEntity: Entity
) {
    if planeLocationStartOfDragInWorld == nil {
        planeLocationStartOfDragInWorld = activePlane.position(relativeTo: nil)
    }

    guard let planeLocationStart = planeLocationStartOfDragInWorld else { return }
    let candidatePositionInPlane = activePlane.convert(position: planeLocationStart + constrainedDelta, from: nil)
    let candidatePositionInEntity = activePlane.convert(position: candidatePositionInPlane, to: clippedEntity)
    // Constrain to entity bounds so people can't drag a plane outside the model's geometry.
    let entityBounds = clippedEntity.visualBounds(recursive: true, relativeTo: clippedEntity)
    let planePositionInEntity = entityBounds.constrain(candidatePositionInEntity)
    let planePositionInWorld = clippedEntity.convert(position: planePositionInEntity, to: nil)
    activePlane.setPosition(planePositionInWorld, relativeTo: nil)
}
```

Step 3, change one edge of the box:

```swift
private func updateClippingBounds(
    constrainedDelta: SIMD3<Float>,
    activePlane: ClippingPlaneControlEntity,
    clippedEntity: Entity
) {
    let clipFromPositiveSide: Bool
    switch activePlane.clippingPlane {
    case .plusX, .plusY, .plusZ:
        clipFromPositiveSide = true
    case .minusX, .minusY, .minusZ:
        clipFromPositiveSide = false
    }

    if let newBounds = try? trimmedBoundingBox(constrainedDelta, clipFromPositiveSide) {
        mostRecentBounds = newBounds
        clippedEntity.updateActiveClippingBounds(newBounds)
    }
}

private func trimmedBoundingBox(_ constrainedDeltaInWorld: SIMD3<Float>, _ positiveSide: Bool) throws -> BoundingBox {
    guard let clippedEntity else {
        throw ClippingControlError.clippedEntityNotFound
    }
    guard let boundsAtDragStart = clippedEntity.clippingBoundsCacheComponent?.storedClippingBounds else {
        throw ClippingControlError.missingStoredClippingBounds
    }

    // Work in entity-local space so bounds calculations remain valid regardless of world transform.
    let entityBounds = clippedEntity.visualBounds(recursive: true, relativeTo: clippedEntity)

    // Convert the world-space delta into entity-local space to adjust the bounding box edges.
    let constrainedDeltaInEntity = clippedEntity.convert(direction: constrainedDeltaInWorld, from: nil)

    if positiveSide {
        let newMax = boundsAtDragStart.max + constrainedDeltaInEntity
        let constrainedMax = entityBounds.constrain(newMax)
        return BoundingBox(lower: boundsAtDragStart.min, upper: constrainedMax)
    } else {
        let newMin = boundsAtDragStart.min + constrainedDeltaInEntity
        let constrainedMin = entityBounds.constrain(newMin)
        return BoundingBox(lower: constrainedMin, upper: boundsAtDragStart.max)
    }
}
```

The per-axis logic in one sentence: the delta is non-zero on exactly one axis (step 1), so adding
it to `max` (plus faces) or `min` (minus faces) moves exactly one scalar of the box; `constrain`
keeps that corner inside the model; `BoundingBox(lower:upper:)` (sample initializer) reorders the
values if a face is dragged past its opposite.

The cache is the "bounds at drag start" precisely because step 3 writes only the live component:

```swift
// WRONG: persisting inside onChanged. The next event adds the full drag delta to a box that
// already contains it, so the face accelerates away from the hand.
clippedEntity.updateClippingBounds(newBounds)        // inside handleDragChanged

// Right, as in the sample:
clippedEntity.updateActiveClippingBounds(newBounds)  // inside handleDragChanged
clippedEntity.updateClippingBounds(mostRecentBounds) // inside handleDragEnded
```

### Drag ended

```swift
func handleDragEnded(_ value: EntityTargetValue<DragGesture.Value>) {
    firstEventLocationInWorld = nil
    planeLocationStartOfDragInWorld = nil

    do {
        try resizePlanesToMatchClippedBounds()
    } catch {
        Logger.logger.warning("Failed to resize clipping planes: \(error)")
    }

    for plane in planes.values {
        plane.isEnabled = true
    }

    if let mostRecentBounds, let clippedEntity {
        clippedEntity.updateClippingBounds(mostRecentBounds)
    }
}
```

Reset the per-drag anchors, refit all six handles to the new box (the five neighbours must shrink
or grow with it), show them again, and commit the box to the cache.

## 9. Sync component and system (sample-defined, on framework `Component` / `System`)

The component goes on the **model**, and points weakly at the control:

```swift
struct ClippingTransformSyncComponent: Component {
    // Weak reference so the component doesn't keep the control entity alive if it's removed from the scene.
    weak var clippingControl: ClippingControlEntity?
    /// The last transform that was synced to the clipping control.
    var lastSyncedTransform: Transform?

    init(clippingControl: ClippingControlEntity) {
        self.clippingControl = clippingControl
    }
}
```

The system copies the model's transform to the control each frame:

```swift
import RealityKit

/// This uses a `System` rather than an `onChange` handler so it runs every frame,
/// keeping transforms in sync without a frame of lag.
final class ClippingTransformSyncSystem: System {
    /// A query that matches all entities with a clipping transform sync component.
    static let query = EntityQuery(where: .has(ClippingTransformSyncComponent.self))

    required init(scene: Scene) {}

    func update(context: SceneUpdateContext) {
        for entity in context.entities(matching: Self.query, updatingSystemWhen: .rendering) {
            guard var component = entity.clippingTransformSyncComponent else {
                continue
            }

            guard let control = component.clippingControl else {
                entity.clippingTransformSyncComponent = nil
                continue
            }

            let currentTransform = entity.transform
            // Only write when the transform actually changed to avoid sending unnecessary change notifications.
            if component.lastSyncedTransform != currentTransform {
                control.transform = currentTransform
                component.lastSyncedTransform = currentTransform
            }

            // Entity Component System (ECS) components are value types; write mutations back to the entity.
            entity.clippingTransformSyncComponent = component
        }
    }
}
```

Registration happens once, in the app model's initializer, before any scene exists:

```swift
init() {
    // Register Entity Component System (ECS) systems before they can run in any scene.
    ClippingTransformSyncSystem.registerSystem()
}
```

Things to keep when adapting:

- The system is the only thing moving the control. `ManipulationComponent` moves the model; the
  system makes the handles follow in the same frame. The article's stated reason for a `System`
  over a one-shot observer is that it runs every frame, without a frame of lag.
- If the control has been deallocated, the system removes the component from the model, so a stale
  link cleans itself up.
- The sample registers only the system. It contains no explicit registration call for its two
  custom components.
- The system's file imports only `RealityKit`, so `Scene` in `required init(scene: Scene)` is
  RealityKit's. (Not from the sample: if you add `import SwiftUI` to that file, the name also
  matches SwiftUI's `Scene` protocol; qualify it as `RealityKit.Scene`.)
- The sample makes the control a sibling of the model, not a child, and pays for that with this
  system. The sources do not state why; note that the model carries `shouldClipChildren = true`.

## 10. Coordinating from the app model

`AppModel` owns one `ClippingController` per clipped entity (a small `@Observable` wrapper whose
`container` is the `ClippingControlEntity`) and performs the scene-graph side of each transition:

```swift
func handleClippingStateChange(
    for entity: Entity,
    newState: ClippingBoundsCacheComponent.ClippingState
) async {
    switch newState {
    case .off:
        // Transitioning to off: remove the clip entirely and clean up the controller.
        guard let controller = clippingControllers[entity.id] else { return }
        controller.container.unclipEntity(entity)
        controller.container.removeFromParent()
        clippingControllers[entity.id] = nil

    case .active:
        // Transitioning to active: hide the editing planes but keep the clip active.
        guard let controller = clippingControllers[entity.id] else { return }
        controller.container.removeFromParent()

    case .editing:
        // Transitioning to editing: show the clipping planes so the person can adjust them.
        guard let parent = entity.parent else { return }
        await ensureClippingController(for: entity)
        guard let controller = clippingControllers[entity.id] else { return }
        do {
            try controller.container.clipEntity(entity)
            parent.addChild(controller.container)
        } catch {
            Logger.logger.error("Failed to clip entity: \(error)")
        }
    }

    entity.clippingState = newState
    clippingState = newState
}
```

Order matters: the scene graph is arranged first, then `entity.clippingState = newState` adds or
removes the `ClippingComponent`, then the app model's private mirror (`clippingState`) updates the
SwiftUI-facing `isClipping` / `isEditingClip`.

Observation of component changes, set up right after the model is added to the scene:

```swift
func setupClippingObservation(for entity: Entity) {
    Task {
        await ensureClippingController(for: entity)
    }

    // Use weak captures because the entity or model may be deallocated while observation is active.
    let stateTask = Task { @MainActor [weak self, weak entity] in
        // Access the observable version of the component to enable async observation of property changes.
        let stateObservations = Observations { entity?.observable.components[ClippingBoundsCacheComponent.self]?.clippingState ?? .off }
        for await state in stateObservations {
            guard let self, let entity else { break }
            await self.handleClippingStateChange(for: entity, newState: state)
        }
    }

    let boundsTask = Task { @MainActor [weak self, weak entity] in
        let boundsObservations = Observations { entity?.observable.components[ClippingComponent.self]?.bounds }
        for await _ in boundsObservations {
            guard let self, let entity else { break }
            await self.handleClippingBoundsChange(for: entity)
        }
    }

    observationTasks[entity.id] = [stateTask, boundsTask]
}

private func handleClippingBoundsChange(for entity: Entity) async {
    guard entity.clippingState == .editing else { return }
    guard let controller = clippingControllers[entity.id] else { return }
    do {
        try controller.container.resizePlanesToMatchClippedBounds()
    } catch {
        Logger.logger.error("Failed to resize the clipping planes for \(entity.name): \(error)")
    }
}
```

- Reads go through `entity.observable.components[...]`, not `entity.components[...]`; the sample's
  comment says the observable version is what enables async observation of property changes.
- Any writer of the component state (not only the buttons) ends up in
  `handleClippingStateChange`, and any writer of `ClippingComponent.bounds` refits the handles
  while editing. Since the handler itself writes the state, write each branch so that running it
  twice with the same state is harmless, as the sample's branches are; the `entity.clippingState`
  setter already ignores a repeated value.
- Both tasks are stored per entity and cancelled in `teardownClippingObservation(for:)`, which also
  unclips, removes the control, drops the controller and sets `entity.clippingState = .off`.

The buttons drive the same entry point:

```swift
// ClippingStateButton: collapsing the control while clipping turns clipping off.
if !isExpanded && appModel.isClipping {
    Task { await appModel.handleClippingStateChange(for: entity, newState: .off) }
}

// EditClipButton: toggles between editing ("Edit Clip") and applied ("Set Clip").
if appModel.isEditingClip {
    Task { await appModel.handleClippingStateChange(for: entity, newState: .active) }
} else {
    Task { await appModel.handleClippingStateChange(for: entity, newState: .editing) }
}
```

So the reachable sequence is `off -> editing -> active -> editing -> ... -> off`.

## 11. Checks before you ship

- Does every mesh-bearing descendant have a collider, and does exactly one level of the tree (root
  or parts) carry `ManipulationComponent` + `InputTargetComponent` at any time?
- Does the model have a parent before `clipEntity(_:)` runs? It throws
  `clippedEntityMustHaveParent` otherwise, and `.editing` silently returns in the app model.
- Is `ClippingComponent.bounds` always expressed in the clipped entity's own space, including after
  the model has been scaled, moved and rotated by hand?
- Is the cache written only at drag end and on disable, never during a drag?
- Is the system registered before the immersive space opens?
- Did you copy every sample helper you call? Grep your code for the names in sample-helpers.md.
