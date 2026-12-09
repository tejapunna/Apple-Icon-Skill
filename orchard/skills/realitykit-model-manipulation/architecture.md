> Code excerpts are from Apple sample code, Copyright (c) 2026 Apple Inc., MIT License.

# App architecture of the ModelManipulator sample

A plain window to choose a model, a mixed immersive space to work on it, and one `@Observable`
app model that both scenes share. Views never open or dismiss scenes themselves; they change
`viewState` and the `App` reacts.

Helpers such as `assemblyParent`, `childrenOrNil`, `expandAlongPrimaryAxis(offset:)` and the
`xxxComponent` accessors are **defined by the sample, copy it** - see sample-helpers.md.

In the excerpts, code lines are unchanged; some doc comments and `// MARK:` lines are left out, and
`// ...` marks omitted code.

Contents: 1. Project settings - 2. Scenes and transitions - 3. `AppModel` - 4. Choosing a model -
5. The immersive view - 6. Loading overlay - 7. Attached controls - 8. Hierarchy browser -
9. Expand (exploded view) - 10. Reset - 11. Behaviour to be aware of

---

## 1. Project settings

From `project.pbxproj`:

| Setting | Value |
|---|---|
| `SDKROOT` | `xros` |
| `SUPPORTED_PLATFORMS` | `"xros xrsimulator"` |
| `TARGETED_DEVICE_FAMILY` | `7` |
| `XROS_DEPLOYMENT_TARGET` | `27.0` |
| `SWIFT_VERSION` | `6.0` |
| `SWIFT_DEFAULT_ACTOR_ISOLATION` | `MainActor` |
| `SWIFT_APPROACHABLE_CONCURRENCY` | `YES` |
| `SWIFT_UPCOMING_FEATURE_MEMBER_IMPORT_VISIBILITY` | `YES` |
| `GENERATE_INFOPLIST_FILE` | `YES`, together with `INFOPLIST_FILE = "$(TARGET_NAME)/Info.plist"` |

`Info.plist` contains only the scene manifest:

```xml
<key>UIApplicationSceneManifest</key>
<dict>
    <key>UIApplicationPreferredDefaultSceneSessionRole</key>
    <string>UIWindowSceneSessionRoleApplication</string>
    <key>UIApplicationSupportsMultipleScenes</key>
    <true/>
    <key>UISceneConfigurations</key>
    <dict/>
</dict>
```

The app launches into the window role, not straight into the immersive space.

None of the sample's types are annotated `@MainActor`; the default-isolation setting does that.
`AppModel`, the `Entity` extensions and the `Entity` subclasses all touch entities and assume it.

## 2. Scenes and transitions

Each scene is its own `Scene` type with a static identifier:

```swift
struct ContentWindow: Scene {
    /// The identifier used to open and dismiss this window.
    static let sceneID = "ContentWindow"

    var body: some Scene {
        WindowGroup(id: Self.sceneID) {
            ContentView()
        }
        .windowStyle(.plain)
    }
}

struct ImmersiveScene: Scene {
    /// The identifier used to open and dismiss this immersive space.
    static let sceneID = "ImmersiveSpace"

    var body: some Scene {
        ImmersiveSpace(id: Self.sceneID) {
            ImmersiveView()
        }
        .immersionStyle(selection: .constant(.mixed), in: .mixed)
    }
}
```

The `App` owns the model, reads the scene actions from its own environment, and drives transitions
from a single `onChange` on the scene:

```swift
@main
struct ModelManipulatorApp: App {
    @State private var appModel = AppModel()

    @Environment(\.dismissImmersiveSpace) private var dismissImmersiveSpace
    @Environment(\.dismissWindow) private var dismissWindow
    @Environment(\.openImmersiveSpace) private var openImmersiveSpace
    @Environment(\.openWindow) private var openWindow
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        makeDefaultScenes()
            .environment(appModel)
            .onChange(of: appModel.viewState) { fromState, toState in
                Task { @MainActor in
                    switch (fromState, toState) {
                    case (.portal, .immersive):
                        await enterImmersivePresentation()
                    case (.immersive, .portal):
                        await exitImmersivePresentation()
                    default:
                        break
                    }
                }
            }
            .onChange(of: scenePhase) { _, newPhase in
                if newPhase == .background {
                    appModel.reset()
                }
            }
    }

    private func enterImmersivePresentation() async {
        guard appModel.immersiveSpaceState == .closed else { return }
        appModel.immersiveSpaceState = .inTransition
        switch await openImmersiveSpace(id: ImmersiveScene.sceneID) {
        case .opened:
            appModel.immersiveSpaceState = .open
            dismissWindow(id: ContentWindow.sceneID)
        case .userCancelled, .error:
            fallthrough
        @unknown default:
            appModel.immersiveSpaceState = .closed
        }
    }

    private func exitImmersivePresentation() async {
        guard appModel.immersiveSpaceState == .open else { return }
        appModel.immersiveSpaceState = .inTransition
        await dismissImmersiveSpace()
        appModel.immersiveSpaceState = .closed
        openWindow(id: ContentWindow.sceneID)
    }

    @SceneBuilder
    private func makeDefaultScenes() -> some Scene {
        ContentWindow()
        ImmersiveScene()
    }
}
```

What to keep:

- Two separate state values. `viewState` (`.portal` / `.immersive`) is what the app wants;
  `immersiveSpaceState` (`.closed` / `.inTransition` / `.open`) is what the system has done. The
  guards on `immersiveSpaceState` stop a second open or dismiss while one is in flight.
- The window is dismissed only after the space reports `.opened`, and reopened only after the
  space has been dismissed. The window and the space swap; neither view calls a scene action.
- `.environment(appModel)` is applied to the scenes, so both `ContentView` and `ImmersiveView`
  read `@Environment(AppModel.self)`.
- Going to the background resets everything (`appModel.reset()`), which also sets `viewState` back
  to `.portal`.

## 3. `AppModel`

```swift
@Observable
final class AppModel {
    /// The app-wide clipping state, mirrored from the active entity to drive `isClipping` and `isEditingClip`.
    private var clippingState = ClippingBoundsCacheComponent.ClippingState.off
    var immersiveSpaceState = ImmersiveSpaceState.default
    var isClipping: Bool { clippingState.isClipping }
    var isEditingClip: Bool { clippingState.isEditing }
    var isFileImporterPresented = false
    var isHierarchyVisible = false
    private(set) var isModelExpanded = false
    var isModelExpandable: Bool { modelEntity?.assemblyParent != nil }
    var isModelLoaded = false
    private(set) var isModelLocked = true
    var modelEntity: Entity?

    private(set) var selectedModelURL: URL?
    private(set) var viewState = ViewState.default

    /// The active clipping controllers, keyed by the entity each one clips.
    private var clippingControllers: [Entity.ID: ClippingController] = [:]
    /// The transform each assembly child had before expansion, keyed by child entity.
    private var initialChildTransforms: [Entity.ID: Transform] = [:]
    /// The async tasks observing each entity's clipping state and bounds, keyed by entity.
    private var observationTasks: [Entity.ID: [Task<Void, Never>]] = [:]

    init() {
        // Register Entity Component System (ECS) systems before they can run in any scene.
        ClippingTransformSyncSystem.registerSystem()
    }
    // ...
}

extension AppModel {
    private static let defaultResourceURL = Bundle.main.bundleURL
        .appendingPathComponent("engine.usdz")

    /// The content types the app supports for model import.
    static let supportedContentTypes: [UTType] = [.usdz]

    enum ImmersiveSpaceState {
        case closed
        case inTransition
        case open

        static let `default` = ImmersiveSpaceState.closed
    }

    enum ViewState: Equatable {
        case portal
        case immersive

        static let `default` = ViewState.portal
    }
}
```

The file imports `Observation`, `os.log`, `RealityKit`, `SwiftUI`, `UniformTypeIdentifiers`.

| State | Written by | Read by |
|---|---|---|
| `viewState` (`private(set)`) | `selectModel(url:)`, `reset()` | the `App`'s `onChange` |
| `immersiveSpaceState` | the `App` only | the `App`'s guards |
| `selectedModelURL` (`private(set)`) | `selectModel(url:)`, `reset()` | `ImmersiveView`, the file-name label |
| `modelEntity`, `isModelLoaded` | `ImmersiveView.loadModel`, `reset()` | every control, the loading overlay |
| `isModelLocked`, `isModelExpanded` (`private(set)`) | `toggleModelLock()`, `toggleModelExpansion()`, `reset()` | the buttons |
| `isClipping`, `isEditingClip` (computed) | via `handleClippingStateChange` | the clipping buttons |
| `isHierarchyVisible`, `isFileImporterPresented` | buttons, bindings | `EntityHierarchyView`, `.fileImporter` |

Scene-graph truth lives on the entity (which components it has, the cache component's state).
The app model keeps only the mirrors that SwiftUI needs, plus bookkeeping keyed by `Entity.ID`.
The clipping-related methods are in code-patterns.md section 10.

## 4. Choosing a model

```swift
struct ContentView: View {
    @Environment(AppModel.self) private var appModel

    var body: some View {
        @Bindable var appModel = appModel
        VStack {
            Button("Open Default Model") {
                appModel.selectDefaultModel()
            }

            Button("Select Model File…") {
                appModel.presentFileImporter()
            }
        }
        .padding()
        .fileImporter(
            isPresented: $appModel.isFileImporterPresented,
            allowedContentTypes: AppModel.supportedContentTypes
        ) { result in
            if case .success(let url) = result {
                appModel.selectModel(url: url)
            }
        }
    }
}
```

```swift
func selectDefaultModel() {
    selectModel(url: AppModel.defaultResourceURL)
}

func selectModel(url: URL) {
    isFileImporterPresented = false
    selectedModelURL = url
    viewState = .immersive
}
```

The article's requirement for external files: the model "must provide a USD hierarchy that
organizes the meshes into named, nested parts, because the manipulation, clipping, and expansion
features all operate on that tree".

## 5. The immersive view

```swift
struct ImmersiveView: View {
    @Environment(AppModel.self) private var appModel

    /// The world-space position for placing the loaded model.
    static let modelPosition = SIMD3<Float>(0, 1.2, -1.5)
    private static let controlsPosition = SIMD3<Float>(0, 0.8, -1.0)
    private static let targetModelSize: Float = 0.5

    var body: some View {
        RealityView { content in
            if let url = appModel.selectedModelURL {
                // Separated from error handling to keep the RealityView closure focused on content setup.
                await loadModel(from: url, into: content)
            } else {
                addUnavailableView(to: content)
            }
        }
        .loadingIndicatorOverlay(appModel: appModel)
    }

    private func loadModel(from url: URL, into content: RealityViewContent) async {
        // Because the file was selected with the system file importer from outside the app sandbox,
        // obtain security-scoped access before reading it.
        let didStartAccessing = url.startAccessingSecurityScopedResource()
        defer {
            if didStartAccessing {
                url.stopAccessingSecurityScopedResource()
            }
        }
        do {
            let entity = try await makeModelEntity(from: url)
            content.add(entity)
            content.add(makeControlsEntity())
            appModel.modelEntity = entity
            appModel.setupClippingObservation(for: entity)
            appModel.isModelLoaded = true
        } catch {
            Logger.logger.error("Failed to load the model from \(url): \(error)")
        }
    }
    // ... makeModelEntity(from:) is quoted in code-patterns.md section 1
}
```

- The whole load is `async` inside the `RealityView` make closure: `Entity(contentsOf:)`, then the
  collision task group, then configuration. Nothing is added to `content` until the entity is ready.
- The same `loadModel` path serves the bundled file and an imported one, so the security-scoped
  calls run for both; `didStartAccessing` guards the matching stop call.
- `appModel.modelEntity` and `isModelLoaded` are set after `content.add`, and clipping observation
  starts only then. Entering the `.editing` state later adds the handle entity to `entity.parent`,
  so the model must already be in the content.
- The model is normalised to `targetModelSize` (largest extent 0.5) and centred on `modelPosition`
  using its bounds centre: `entity.position = Self.modelPosition - (bounds.center * scale)`.

Fallback when no URL is selected:

```swift
private func addUnavailableView(to content: RealityViewContent) {
    let unavailableEntity = Entity()
    unavailableEntity.viewAttachmentComponent = ViewAttachmentComponent(rootView:
        ContentUnavailableView {
            Label("Failed to load the model.", systemImage: "exclamationmark.circle")
        } actions: {
            ExitButton()
        }
        .environment(appModel)
    )
    unavailableEntity.position = [0, 1.0, -2.0]
    content.add(unavailableEntity)
}
```

## 6. Loading overlay

A second `RealityView`, layered with `.spatialOverlay`, shows a spinner at the model's position
until `isModelLoaded` flips:

```swift
private struct LoadingIndicatorSpatialOverlay: View {
    let appModel: AppModel

    var body: some View {
        RealityView { content in
            let child = Entity(components: ViewAttachmentComponent(rootView:
                ProgressView()
                    .progressViewStyle(.circular)
                    .controlSize(.extraLarge)
            ))
            child.position = ImmersiveView.modelPosition
            content.add(child)
        }
        .opacity(appModel.isModelLoaded ? 0 : 1)
        .animation(.default, value: appModel.isModelLoaded)
    }
}

extension View {
    /// Adds a spatial overlay that displays a loading indicator while the model loads.
    func loadingIndicatorOverlay(appModel: AppModel) -> some View {
        modifier(LoadingIndicatorOverlayModifier(appModel: appModel))
    }
}

private struct LoadingIndicatorOverlayModifier: ViewModifier {
    let appModel: AppModel

    func body(content: Content) -> some View {
        content
            .spatialOverlay {
                LoadingIndicatorSpatialOverlay(appModel: appModel)
            }
    }
}
```

- `loadingIndicatorOverlay(appModel:)` is the sample's modifier; `.spatialOverlay { }` is the
  framework call inside it.
- The spinner lives in its own `RealityView`, so it does not depend on the main view's make
  closure, which is still awaiting the load.
- The app model is passed in as a plain property rather than read from the environment.
- It is hidden with `opacity`, animated on `isModelLoaded`; the overlay is not removed.

## 7. Attached controls

SwiftUI controls are placed in the scene by wrapping an ordinary view in a
`ViewAttachmentComponent` on an empty entity:

```swift
private func makeControlsEntity() -> Entity {
    let entity = Entity()

    let controlsAttachment = ViewAttachmentComponent(rootView: ImmersiveControlsView().environment(appModel))
    entity.viewAttachmentComponent = controlsAttachment
    entity.position = Self.controlsPosition

    return entity
}
```

The sample passes `.environment(appModel)` explicitly to every attachment root view (here and in
the unavailable view). Do the same; the controls read `@Environment(AppModel.self)`.

```swift
struct ImmersiveControlsView: View {
    @Environment(AppModel.self) private var appModel

    private static let hierarchyPanelOffset: CGFloat = 376

    var body: some View {
        VStack(spacing: 12) {
            HStack(spacing: 16) {
                ExitButton()

                Spacer().frame(width: 16)

                Group {
                    LockModelButton()
                    ExpandModelButton()
                    ClippingStateButton()
                }
                .disabled(appModel.modelEntity == nil)

                Spacer().frame(width: 16)

                HierarchyButton()
                    .disabled(appModel.modelEntity == nil)
            }
            .buttonBorderShape(.capsule)
            .controlSize(.large)
            .padding()
            .glassBackgroundEffect(in: .capsule)

            if let modelName = appModel.selectedModelURL?.lastPathComponent {
                Text(modelName)
                    .font(.title3)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .glassBackgroundEffect(.feathered)
            }
        }
        .overlay(alignment: .topTrailing) {
            EntityHierarchyView()
                .offset(x: Self.hierarchyPanelOffset)
        }
    }
}
```

Each button is a thin view over one app-model call:

| Button | Action | Disabled when |
|---|---|---|
| `ExitButton` | `appModel.reset()` | never |
| `LockModelButton` | `appModel.toggleModelLock()` | `!appModel.isModelExpandable` |
| `ExpandModelButton` | `appModel.toggleModelExpansion()` | `!appModel.isModelExpandable` |
| `ClippingStateButton` / `EditClipButton` | `handleClippingStateChange(for:newState:)` | no model |
| `HierarchyButton` | `appModel.isHierarchyVisible.toggle()` in `withAnimation` | no model |

`LockModelButton` shows "Unlock" with the `lock` symbol while `isModelLocked` is `true`: the label
names the action, not the state.

`ToggleLabel` (sample view) keeps a two-state button at constant width by stacking both states
hidden under the visible one:

```swift
var body: some View {
    ZStack {
        Label(activeTitle, systemImage: activeSystemImage).hidden()
        Label(inactiveTitle, systemImage: inactiveSystemImage).hidden()
        Label(isActive ? activeTitle : inactiveTitle,
              systemImage: isActive ? activeSystemImage : inactiveSystemImage)
            .contentTransition(.symbolEffect(.replace))
    }
    .fixedSize(horizontal: true, vertical: false)
}
```

## 8. Hierarchy browser

```swift
struct EntityHierarchyView: View {
    @Environment(AppModel.self) private var appModel

    var body: some View {
        if appModel.isHierarchyVisible, let entity = appModel.modelEntity {
            List {
                OutlineGroup(entity.childrenOrNil ?? [], children: \.childrenOrNil) { child in
                    Label(child.name.isEmpty ? "Untitled" : child.name, systemImage: child.children.isEmpty ? "cube" : "folder")
                        .font(.subheadline)
                }
            }
            .listStyle(.plain)
            .padding(.vertical)
            .frame(width: 360, height: 560)
            .glassBackgroundEffect()
        }
    }
}
```

- `childrenOrNil` is the sample's property (children sorted by name, `nil` when empty). `nil`, not
  an empty array, is what marks a leaf for `OutlineGroup`.
- The outline is built from the live entities, so it shows the same tree `assemblyParent` walks.
- The panel is not a separate attachment entity. It is an `.overlay` of the controls view, pushed
  sideways by a fixed 376-point offset, so it travels with the toolbar.

## 9. Expand (exploded view)

```swift
func toggleModelExpansion() {
    guard let entity = modelEntity else { return }
    guard let parent = entity.assemblyParent else { return }
    isModelExpanded.toggle()
    if isModelExpanded {
        if isModelLocked {
            toggleModelLock()
        }
        // Save initial transforms so parts can animate back to their original positions.
        for child in parent.children {
            initialChildTransforms[child.id] = child.transform
        }
        parent.expandAlongPrimaryAxis(offset: 0.01)
    } else {
        for child in parent.children {
            guard let savedTransform = initialChildTransforms[child.id] else { continue }
            child.move(to: savedTransform, relativeTo: child.parent, duration: 0.3)
        }
        initialChildTransforms.removeAll()
        if !isModelLocked {
            toggleModelLock()
        }
    }
}
```

`expandAlongPrimaryAxis(offset:)` is a sample helper on `Entity` (source in sample-helpers.md).
Called on the assembly parent, it works on that entity's direct children:

1. **Pick the axis.** For each child take the centre and volume of
   `visualBounds(recursive: true, relativeTo: self)`. Compute the volume-weighted mean centre, then
   the volume-weighted variance per axis. The largest wins (Z, then Y, are tested with strict `>`;
   anything else falls to X). Weighting by volume makes large structural parts decide the direction.
2. **Convert the gap.** `offset` is a world-space distance. `localOffsetForAxis` divides it by the
   parent's accumulated world scale along that axis (the length of the matching column of
   `transformMatrix(relativeTo: nil)`), so the gap looks the same at any model scale.
3. **Lay out.** Sort children by bounds centre along the axis. The first stays put. Each following
   child is shifted by `previousMax - child.min + localOffset` on that axis so it starts just past
   the already shifted previous part.
4. **Animate in scene space.** Each child gets a `FromToByAction(to:mode:timing:isAdditive:)` with
   `mode: .scene`, turned into an animation by
   `AnimationResource.makeActionAnimation(for:bindTarget:)` with `bindTarget: .transform`, and
   played with `playAnimation`. The sample's comment gives the reason for `.scene`: the animation
   stays correct if the parent is moving or the person rotates the model mid-animation.

Coupling with the lock:

- Expanding unlocks first if needed, so the spread parts are individually manipulable; their
  `releaseBehavior = .stay` keeps them where the animation or a hand leaves them.
- Collapsing animates each part back with `move(to:relativeTo:duration:)` over 0.3 s, then re-locks.
- The lock button stays available while expanded: the article notes a person can re-lock the
  expanded model and move it as one unit.
- Transforms are captured at expand time. Parts a person moved by hand before expanding return to
  those moved positions, not to the file's original layout.

## 10. Reset

```swift
func reset() {
    if let entity = modelEntity {
        teardownClippingObservation(for: entity)
    }
    clippingState = .off
    initialChildTransforms.removeAll()
    isHierarchyVisible = false
    isModelExpanded = false
    isModelLoaded = false
    isModelLocked = true
    modelEntity = nil
    isFileImporterPresented = false
    selectedModelURL = nil
    viewState = .portal
}
```

Exit and backgrounding both call this. Observation tasks are cancelled and the clipping control
removed before the entity reference is dropped; setting `viewState = .portal` is what makes the
`App` dismiss the immersive space and reopen the window.

## 11. Behaviour to be aware of

These are readings of the sample's code, not statements from Apple. Decide whether your app needs
to handle them differently.

- **A failed or cancelled open leaves `viewState` at `.immersive`.** `enterImmersivePresentation`
  sets `immersiveSpaceState` back to `.closed` on `.userCancelled` / `.error` but does not touch
  `viewState`. Choosing a model again assigns the same value, so the `onChange` does not run. If
  retry must work, set `viewState` back as well.
- **A failed load only logs.** The `catch` in `loadModel` does not add the controls entity or the
  unavailable view and leaves `isModelLoaded` `false`, so the spinner keeps showing and there is no
  Exit button in the space. `addUnavailableView` is used only when `selectedModelURL` is `nil`.
- **Locking does not restore part positions.** `closeAssembly()` only moves components. Parts moved
  by hand while unlocked stay where they are when the model is locked again.
- **`isModelExpandable` gates both Lock and Expand.** A model whose tree never branches (a single
  mesh under wrapper nodes) has no `assemblyParent`, so both buttons are disabled.
