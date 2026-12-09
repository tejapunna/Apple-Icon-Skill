> Code excerpts are from Apple sample code, Copyright (c) 2026 Apple Inc., MIT License.

# Testing schema intents (CometCal's approach)

Only the calendar sample ships tests. They live in a **UI-testing bundle** (`CometCalUITests`, product type `com.apple.product-type.bundle.ui-testing`, `TEST_TARGET_NAME = CometCal`) and drive the installed app from outside the process through `import AppIntentsTesting`. Nothing is `@testable import`ed; intents and entities are addressed by their type name as a string.

Target settings in `project.pbxproj`: `IPHONEOS_DEPLOYMENT_TARGET = 27.3`, `SWIFT_VERSION = 5.0`, `SWIFT_APPROACHABLE_CONCURRENCY = YES`. The target's Frameworks build phase is empty; the import alone is used.

## The base class

```swift
// CometCalUITests/Helpers/BaseTestCase.swift
import AppIntentsTesting
import Foundation
import XCTest

class BaseTestCase: XCTestCase {

    let app = XCUIApplication()

    static let appBundleIdentifier: String = {
        guard let testBundleIdentifier = Bundle(for: BaseTestCase.self).bundleIdentifier,
              testBundleIdentifier.contains("UITests")
        else {
            preconditionFailure(
                // ...
            )
        }
        return testBundleIdentifier.replacingOccurrences(of: "UITests", with: "")
    }()

    let definitions = IntentDefinitions(bundleIdentifier: BaseTestCase.appBundleIdentifier)

    var createEventDefinition: AppIntentDefinition {
        definitions.intents["CreateEventIntent"]
    }
    // ... one per intent

    var eventEntityDefinition: AppEntityDefinition {
        definitions.entities["EventEntity"]
    }
    // ... one per entity

    private static var hasLaunched = false

    override func setUp() async throws {
        try await super.setUp()

        // Launch the app, if necessary, so that App Intents can index it.
        if !Self.hasLaunched {
            await app.launch()
            Self.hasLaunched = true
            await app.terminate()
        }
        try await seedSampleEventsDefinition.makeIntent().run()
    }
}
```

What matters:

- `IntentDefinitions(bundleIdentifier:)` needs the **app's** bundle identifier. The sample derives it from the test bundle's identifier by removing `"UITests"`, so it survives a bundle-id change.
- The app is launched once and terminated before the first test so its intents are known to the system. Intents then run without the app being in the foreground.
- Every test starts from the same data: `setUp` runs the DEBUG-only `SeedSampleEventsIntent`, which wipes the store and re-seeds.
- A computed property per definition keeps the string lookups in one place.

## Running intents

`makeIntent` takes the intent's property names as argument labels. Only the arguments the test cares about are passed. `run()` is `async throws` and returns a result whose `value` exposes the returned entity's properties.

```swift
// CometCalUITests/IntentExecutionTests.swift
func testCreateAndUpdateEvent() async throws {
    let createResult = try await createEventDefinition.makeIntent(
        title: "Asteroid Dodgeball Practice",
        startDate: Date(),
        isAllDay: false,
        calendar: "Deep Space"
    ).run()
    XCTAssertEqual(try createResult.value.title, "Asteroid Dodgeball Practice")
    try await Task.sleep(for: .seconds(3))

    let updateResult = try await updateEventDefinition.makeIntent(
        event: createResult.value,
        title: "Asteroid Dodgeball Rules Overview"
    ).run()
    XCTAssertEqual(try updateResult.value.title, "Asteroid Dodgeball Rules Overview")
    try await Task.sleep(for: .seconds(3))
}
```

Observed behaviour of the harness, all from the sample's calls:

- An entity parameter accepts a string (`calendar: "Deep Space"`) or a value from an earlier result (`event: createResult.value`, `entity: createResult.value`, `target: event`).
- An app enum parameter accepts a string: `createCalendarDefinition.makeIntent(name: "Occupy Saturn", color: "red")`.
- Parameters left out include a non-optional array (`attendees`) and all optionals.
- Reading a property of a result or entity is a throwing expression: `try result.value.title`, `try $0.title`. Annotate the type when it cannot be inferred: `let title: String = try events[0].title`, `let indexedDate: Date = try indexedEvent.startDate`.
- An intent with no value is simply awaited: `try await deleteIntent.run()`.

How argument strings are matched to entities (title search, display representation, id) is not shown in the sample. Check the documentation before relying on anything beyond a unique title.

## Querying entities

`AppEntityDefinition` mirrors the entity's query, so each query method the app implemented can be exercised directly.

```swift
// CometCalUITests/EntityQueryTests.swift
let results = try await eventEntityDefinition.entities(matching: "Cosmic Ray")
XCTAssertEqual(results.count, 1, "Expected exactly one event matching 'Cosmic Ray'")
XCTAssertEqual(try results[0].title, "Cosmic Ray Calibration")

let events = try await eventEntityDefinition.allEntities()
let calendars = try await calendarEntityDefinition.suggestedEntities()
```

These map onto `entities(matching:)` (`EntityStringQuery`), `allEntities()` (`EnumerableEntityQuery`) and `suggestedEntities()` in the app's query. An entity whose query is plain `EntityQuery` (as in UnicornChat) would have no text or enumerate path to test.

## Spotlight

`spotlightQuery(_:)` on the entity definition searches the index and returns entities. Indexing is asynchronous in the app, so the tests wait first.

```swift
// CometCalUITests/SpotlightTests.swift
func testNewEventIndexedInSpotlight() async throws {
    let before = try await eventEntityDefinition.spotlightQuery("Supernova Viewing Party")
    XCTAssertTrue(before.isEmpty, "Expected no Spotlight results before event creation")

    _ = try await createEventDefinition.makeIntent(
        title: "Supernova Viewing Party",
        startDate: Date(),
        isAllDay: false,
        calendar: "Deep Space"
    ).run()
    try await Task.sleep(for: .seconds(1))

    let after = try await eventEntityDefinition.spotlightQuery("Supernova Viewing Party")
    XCTAssertEqual(after.count, 1, "Expected exactly one Spotlight result after indexing")
    XCTAssertEqual(try after[0].title, "Supernova Viewing Party")
}
```

The suite covers three things; copy all three:

1. A created entity becomes findable (above).
2. Indexed field values match the entity (`testEventSpotlightFieldsMatch` compares `title` and `startDate`).
3. A deleted entity disappears (`testDeletedEventRemovedFromSpotlight`, which uses a unique title `"DeleteMe-\(UUID().uuidString.prefix(8))"` and sleeps two seconds on each side of the delete).

`DataSeedingTests.testFullReset` runs `ClearSpotlightIntent` and then `ResetTestDataIntent`, and checks that seeded events are findable again.

## Deferred properties

A `@DeferredProperty` is fetched explicitly with `get(as:)`. The tests are gated to a later OS than the deployment target.

```swift
// CometCalUITests/DeferredPropertyTests.swift
@available(anyAppleOS 27.2, *)
func testTravelTimeIsFetchedOnDemand() async throws {
    let results = try await eventEntityDefinition.entities(matching: locatedEventTitle)
    let event = try XCTUnwrap(results.first)

    // Retrieve the travel time for the event with the duration's `get()` method.
    let travelTime = try await event.travelTime.get(as: Duration.self)
    XCTAssertGreaterThan(travelTime, .zero)
    XCTAssertLessThan(travelTime, .seconds(3600))
}
```

Two further cases worth mirroring:

```swift
// One get() resolves two deferred properties in a chain.
let nextTravelTime = try await result.value.nextCalendarEvent.travelTime.get(as: Duration.self)

// A deferred entity can be passed straight into another intent without fetching it first.
try await deleteEventDefinition.makeIntent(entity: result.value.nextCalendarEvent).run()
```

## On-screen annotation

This is the one test that touches UI. It opens the detail screen through the open intent, waits for the screen with XCUITest, then asks the entity definition what is annotated.

```swift
// CometCalUITests/ViewAnnotationTests.swift
@MainActor
func testEventViewAnnotation() async throws {
    let events = try await eventEntityDefinition.entities(matching: "Crew Lunch at the Nebula Cafe")
    let event = try XCTUnwrap(events.first)

    try await openEventDefinition.makeIntent(target: event).run()

    let title = app.staticTexts["Crew Lunch at the Nebula Cafe"]
    XCTAssertTrue(title.waitForExistence(timeout: 5), "Expected 'Crew Lunch at the Nebula Cafe' cell to appear")

    let annotations = try await eventEntityDefinition.viewAnnotations()

    XCTAssertEqual(annotations.count, 1, "Expected exactly one view annotation")
    let annotation = try XCTUnwrap(annotations.first)
    XCTAssertEqual(try annotation.entity.title, "Crew Lunch at the Nebula Cafe")
}
```

It verifies the `.userActivity` / `appEntityIdentifier` wiring from code-patterns.md section 13.

## Test-support intents in the app target

The app target contains a `TestSupport` folder of intents that exist only so the UI tests can set up state and reach values the schema intents do not return. All share this shape:

```swift
// CometCal/AppIntents/TestSupport/FetchEventIntent.swift
#if DEBUG
import AppIntents

struct FetchEventIntent: AppIntent {

    static let title: LocalizedStringResource = "Fetch Event"
    static let isDiscoverable = false

    @Parameter(title: "Title")
    var title: String

    @Dependency
    var calendarManager: CalendarManager

    @MainActor
    func perform() async throws -> some ReturnsValue<EventEntity> {
        let match = try calendarManager.fetchEvents()
            .first { $0.title.localizedCaseInsensitiveContains(title) }
        guard let match else {
            throw CalendarManager.DataError.eventNotFound
        }
        return .result(value: match.entity)
    }
}
#endif
```

They are classic `AppIntent` types (no schema), so here `static let title` and `@Parameter(title:)` are correct. Three properties keep them out of the shipping product: `#if DEBUG`, `static let isDiscoverable = false`, and no donation.

| Intent | Purpose | Returns |
|---|---|---|
| `SeedSampleEventsIntent` | reset store, seed defaults plus eight extra events; run in every `setUp` | `some IntentResult` |
| `ResetTestDataIntent` | delete all models and re-seed (`TestDataHelper.resetAllData(using:)`) | `some IntentResult` |
| `ClearSpotlightIntent` | `deleteAppEntities(ofType:)` for `EventEntity` and `CalendarEntity` on the named index | `some IntentResult` |
| `FetchEventIntent` / `FetchCalendarIntent` | get an entity as an intent result by title | `some ReturnsValue<EventEntity>` / `<CalendarEntity>` |
| `SeedAttendeeIntent` | create an attendee from name and email | `some ReturnsValue<AttendeeEntity>` |
| `DeleteCalendarIntent` | remove a calendar | `some IntentResult` |
| `OpenCalendarManagerIntent` / `OpenContactsIntent` | drive navigation state for UI tests | `some IntentResult` |

`CreateCalendarIntent` (outside `TestSupport`, not under `#if DEBUG`) is also a classic `AppIntent` with `@Parameter(title: "Color", default: .blue) var color: CalendarColorOption`; the tests use it too.

## Checklist for a new schema adoption

- For each schema intent: one test that runs it through `makeIntent(...).run()` and asserts on `result.value`.
- For each query protocol adopted: one test per method (`entities(matching:)`, `allEntities()`, `suggestedEntities()`).
- For each `IndexedEntity`: created is findable, fields match, deleted is gone. Sleep before querying.
- For each `@DeferredProperty`: `get(as:)` returns a plausible value; gate with the same availability the sample uses.
- For each annotated screen: open it with the open intent, then `viewAnnotations()`.
- Seed through a DEBUG-only intent in `setUp`, never by reaching into the app's store from the test bundle.
