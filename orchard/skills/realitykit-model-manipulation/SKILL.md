---
name: realitykit-model-manipulation
description: "RealityKit ManipulationComponent and ClippingComponent on visionOS, following Apple's 2026 ModelManipulator sample: hand manipulation of a USDZ model or of its individual parts, a clipping box edited with six draggable plane handles, a custom component + System that syncs transforms, an exploded view, a part-hierarchy browser, and a window + immersive space app structure. Use when making a RealityKit entity movable/rotatable/scalable by hand, adding a cross-section or clipping volume to a model, writing ManipulationComponent, ClippingComponent, GestureComponent, ViewAttachmentComponent or spatialOverlay code, building an exploded view or entity outline, or when about to hand-roll drag/rotate/magnify gestures or guess a clipping-plane API."
allowed-tools:
  - Read
  - Grep
  - Glob
---

# RealityKit model manipulation and clipping (visionOS)

Ground truth: Apple's sample "Manipulating models with RealityKit" (app `ModelManipulator`, WWDC26
session 284) and its article. The project builds for visionOS only: `XROS_DEPLOYMENT_TARGET = 27.0`,
`SUPPORTED_PLATFORMS = "xros xrsimulator"`, `SWIFT_VERSION = 6.0`,
`SWIFT_DEFAULT_ACTOR_ISOLATION = MainActor`.

Everything below is limited to what that sample and article show. Where they are silent, this skill
says so. Do not fill those gaps with remembered or guessed API.

## When to use

- A person must move, rotate and scale a loaded model with their hands, as a whole or part by part.
- A model needs a cross-section: geometry outside an adjustable box is discarded.
- You need draggable handles in the scene that edit a value on another entity and follow it around.
- You need an exploded view, a hierarchy outline of a USD file, or SwiftUI controls placed in an
  immersive space next to the model.

## Mental model

1. **Manipulation is a component, not a gesture.** Add `ManipulationComponent` and the system does
   move/rotate/scale. The entity also needs an `InputTargetComponent` and `CollisionComponent`
   shapes to hit; the sample puts convex colliders on every mesh-bearing descendant and the other
   components on the root. The only property the sample configures is `releaseBehavior = .stay`.
2. **Whole model versus parts is decided by where the components live.** "Unlock" removes
   `ManipulationComponent` and `InputTargetComponent` from the root and adds them to each part;
   "lock" reverses it. Colliders, geometry and hierarchy never change.
3. **Clipping is one component with one box.** `ClippingComponent(bounds:)` takes a `BoundingBox`
   in the entity's own space; `shouldClipChildren = true` extends it to nested parts. Removing the
   component turns clipping off. The sample shows no plane-based clipping API.
4. **The "clipping planes" are UI the sample builds.** Six translucent quads, one per box face,
   each dragged along its face normal to change one scalar of the box (`max` on the plus side,
   `min` on the minus side), clamped to the model's visual bounds.
5. **Bounds outlive the component in a cache.** A sample component stores the box plus a
   three-state value (`off`, `active`, `editing`), so toggling clipping restores the last cut.
6. **Handles are a sibling entity that copies the model's transform every frame.** Same parent and
   same transform means the same local space, so the handles are laid out directly from the box.
   A custom `System` does the copy; the sample chose it over an `onChange` handler because it
   runs every frame, "without a frame of lag".
7. **State flows through component observation.** The app model watches
   `entity.observable.components[...]` inside `Observations { }`. The sample subscribes to no
   manipulation events.

## API surface

| Framework API as used in the sample | Defined by the sample, copy it |
|---|---|
| `ManipulationComponent()`, `.releaseBehavior = .stay` | `entity.manipulationComponent` and the eight other `xxxComponent` accessors |
| `ClippingComponent(bounds:)`, `.bounds`, `.shouldClipChildren` | `ClippingBoundsCacheComponent`, `.ClippingState`, `entity.clippingState`, `updateClippingBounds(_:)`, `updateActiveClippingBounds(_:)`, `currentClippingBounds` |
| `CollisionComponent(shapes:mode:)`, `ShapeResource.generateConvex(from:)`, `ShapeResource.generateBox(size:)` | `attachLeafCollisionShapes()` |
| `InputTargetComponent()`, `HoverEffectComponent()` | `assemblyParent`, `assemblyChildren`, `openAssembly()`, `closeAssembly()` |
| `GestureComponent(...)`, `DragGesture(minimumDistance:coordinateSpace3D:)`, `.targetedToEntity(_:)` | `ClippingControlEntity`, `ClippingPlaneControlEntity`, `ClippingPlane`, `ClippingController` |
| `System`, `EntityQuery(where: .has(...))`, `context.entities(matching:updatingSystemWhen:)`, `registerSystem()` | `ClippingTransformSyncComponent`, `ClippingTransformSyncSystem` |
| `FromToByAction(to:mode:timing:isAdditive:)`, `AnimationResource.makeActionAnimation(for:bindTarget:)`, `move(to:relativeTo:duration:)` | `expandAlongPrimaryAxis(offset:)`, `Axis3D` |
| `BoundingBox(min:max:)`, `.min`, `.max`, `.center`, `.extents`, `contains(_:)`, `visualBounds(recursive:relativeTo:)` | `BoundingBox(lower:upper:)`, `constrain(_:)` |
| `ViewAttachmentComponent(rootView:)`, `.spatialOverlay { }`, `Observations { }`, `entity.observable` | `childrenOrNil`, `loadingIndicatorOverlay(appModel:)`, `ToggleLabel`, `AppModel` |

> See sample-helpers.md for the full inventory and the complete source of the three extension files.

## Gotchas

- **`entity.manipulationComponent = ...` does not compile outside the sample.** That property, and
  `inputTargetComponent`, `collisionComponent`, `hoverEffectComponent`, `gestureComponent`,
  `viewAttachmentComponent`, `clippingComponent`, are computed properties the sample adds over
  `components[T.self]`. Copy the extension or write `entity.components[ManipulationComponent.self] = ...`.
- **`ClippingPlane` is not a RealityKit type.** It is a sample enum (`minusX` ... `plusZ`) describing
  handle geometry. The only clipping input the sample gives RealityKit is a `BoundingBox`. Do not
  invent plane normals, plane arrays or a clipping shape enum.
- **Setting the `ClippingComponent` to `nil` throws away its bounds.** Copy `bounds` into your cache
  first, as `locallyUpdateIsClipped(_:)` does, or the next activation resets to the full model.
- **Do not write the cache while a handle is being dragged.** `trimmedBoundingBox` adds the total
  drag delta to the cached box, so the cache must stay at its drag-start value. During the drag call
  `updateActiveClippingBounds(_:)` (component only); on `onEnded` call `updateClippingBounds(_:)`.
- **"Locked" does not mean immovable.** `isModelLocked == true` is the initial state and means the
  root carries the `ManipulationComponent`, so the assembly moves as one. Unlocking makes the parts
  movable individually. Locking again does not put parts back; only collapsing an expansion does.
- **Load with `Entity(contentsOf:)`, not `ModelEntity`.** The sample's comment is explicit: the part
  hierarchy is what per-part manipulation, expansion, the outline and per-leaf colliders depend on.
- **Build colliders once, from meshes, on the leaves.** One box on the root or shapes rebuilt on
  each lock toggle both defeat the design; switching modes must only move components.
- **A handle needs a collider with thickness.** The sample uses a 0.005-thick box for the quad and
  notes that zero-volume shapes give unpredictable results.
- **Components are value types; write them back.** The system does `guard var component = ...`,
  mutates, then `entity.clippingTransformSyncComponent = component`. It also skips the write to the
  control's `transform` when nothing changed, to avoid needless change notifications.
- **The sample has no `@MainActor` annotations because the build setting supplies them.** Without
  `SWIFT_DEFAULT_ACTOR_ISOLATION = MainActor` in your target, expect isolation errors in `AppModel`,
  the `Entity` extensions and the entity subclasses.
- **`Axis3D` in this sample is its own three-case enum** (`.xAxis`, `.yAxis`, `.zAxis`) with
  `value(for:)` and `set(value:for:)`. Do not assume those members exist on a framework type.
- **Manipulation events and further `ManipulationComponent` options are not shown in the sample.**
  If a task needs begin/end callbacks, constraints or custom input handling, check the
  documentation instead of guessing names.

## Supporting files

> See code-patterns.md for manipulation setup, lock/unlock, the clipping components, the handle
> entities, the drag math, the sync system, and tempting wrong versions of each.

> See architecture.md for scenes, `AppModel` state, immersive space transitions, model loading,
> the loading overlay, the attached controls, the hierarchy browser and the expand feature.

> See sample-helpers.md before using any helper name from this skill: it separates framework API
> from sample code and contains the helpers to copy.
