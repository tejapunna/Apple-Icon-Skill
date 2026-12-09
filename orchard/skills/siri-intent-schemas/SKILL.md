---
name: siri-intent-schemas
description: "App Intents schema macros from WWDC26 that make an app's content and actions available to Siri and Apple Intelligence: @AppIntent(schema:), @AppEntity(schema:), @AppEnum(schema:), @UnionValue, @DeferredProperty, the .calendar, .messages and .system.open schemas, IndexedEntity Spotlight indexing, IntentDonationManager, snippets and AppIntentsTesting. Use when adopting intent schemas or Siri / Apple Intelligence integration in an iOS 27 app, when writing or reviewing code that mentions @AppIntent(schema:), @AppEntity(schema:), @UnionValue, @DeferredProperty, valueState, OwnershipProvidingEntity, IntentPerson, SnippetRepresentableEntity or AppIntentsTesting, when exposing calendar events or chat messages to Siri, or when about to write a plain AppIntent with @Parameter(title:) for an action Siri should understand."
allowed-tools:
  - Read
  - Grep
  - Glob
---

> Code excerpts are from Apple sample code, Copyright (c) 2026 Apple Inc., MIT License.

# Siri intent schemas (App Intents, WWDC26)

Everything here comes from two Apple samples: **CometCal** (calendar, WWDC26 session 344) and **UnicornChat** (messaging, WWDC26 session 240). If a schema, property or method is not in these files, it was not in the samples. Say so to the user instead of guessing a name.

## When to use

- Making an app's actions or content usable by Siri / Apple Intelligence through a system-defined schema.
- Code contains or should contain `@AppIntent(schema:)`, `@AppEntity(schema:)`, `@AppEnum(schema:)`, `@UnionValue`, `@DeferredProperty`.
- An update intent must tell "clear this field" from "field not mentioned".
- Indexing entities in Spotlight, donating intents after UI actions, marking on-screen content, or testing intents with `AppIntentsTesting`.

## Mental model

1. **A schema is a fixed shape; your type fills it in.** You put a macro naming the schema on your own struct or enum and declare stored properties. Property names differ per schema in ways no app would choose (`deleteEvent` takes `entity`, `updateEvent` takes `event`, `.system.open` takes `target`), so treat names, types and optionality as the contract. Copy them from `schema-reference.md`.
2. **Schema intents are plain structs.** No `@Parameter(title:)`, no `static let title`, no initializer. Every stored `var` is a parameter. You write only `perform()`. The one exception in the samples is `.system.open`, where both keep `static let title` and `@Parameter` on `target`.
3. **Entities still declare their protocol** (`IndexedEntity`, `TransientAppEntity`, `AppEntity`), plus `defaultQuery`, `id` and `displayRepresentation`. They do not declare `typeDisplayRepresentation` or `@Property`.
4. **One model-to-entity bridge.** Both samples add `var entity: XEntity` on the SwiftData model and build every entity through `init(model)`. Intents fetch the model by `entity.id`, mutate through a manager, and return `model.entity`.
5. **The manager owns side effects.** Save, Spotlight index, and (for UI-originated actions only) donation all live in the manager method, so the UI and the intent share one code path.

## API surface

| Need | API used in the samples | Details |
|---|---|---|
| Action | `@AppIntent(schema: .calendar.createEvent) struct CreateEventIntent { ... }` | code-patterns.md section 1 |
| Content type | `@AppEntity(schema: .calendar.event) struct EventEntity: IndexedEntity` | section 2 |
| Value without identity | `struct AttendeeEntity: TransientAppEntity`, `IntentPerson` | section 3 |
| Fixed choices | `@AppEnum(schema: .calendar.eventStatus) enum X: String` | section 4 |
| One-of value | `@UnionValue enum EventLocation { case place(PlaceDescriptor); case address(String) }` | section 4 |
| Lookup | `EntityQuery`, `EnumerableEntityQuery`, `EntityStringQuery`, `IntentValueQuery` | section 5 |
| Injection | `@Dependency`, `AppDependencyManager.shared.add(dependency:)` | section 6 |
| Clear vs untouched | `$location.valueState` with `.set(value)` / `.unset` | section 7 |
| Expensive property | `@DeferredProperty var travelTime: Duration? { get async { ... } }` | section 8 |
| Shared content | `OwnershipProvidingEntity`, `var ownership: EntityOwnership` | section 9 |
| Result UI | `ShowsSnippetView`; `SnippetRepresentableEntity` + `CardSnippet` | section 10 |
| Search | `CSSearchableIndex.indexAppEntities(_:)`, `deleteAppEntities(identifiedBy:ofType:)` | section 11 |
| Learning from UI | `IntentDonationManager.shared.donate(intent:)` | section 12 |
| "This event" on screen | `.appEntityIdentifier(...)`, `activity.appEntityIdentifier`, `EntityIdentifier(for:identifier:)` | section 13 |
| Tests | `IntentDefinitions`, `AppIntentDefinition`, `AppEntityDefinition` | testing.md |

## Good and bad

```swift
// WRONG - pre-schema style, and the schema name is invented
struct CreateEventIntent: AppIntent {
    static let title: LocalizedStringResource = "Create Event"
    @Parameter(title: "Title") var title: String
    @Parameter(title: "Start") var start: Date          // schema property is startDate
}
@AppIntent(schema: .calendar.addEvent) struct X { }      // not in the samples
@AppIntent(schema: .messaging.send) struct Y { }         // domain is .messages, schema is .sendMessage
```

```swift
// From CometCal/AppIntents/Intents/DeleteEventIntent.swift
@AppIntent(schema: .calendar.deleteEvent)
struct DeleteEventIntent {
    var entity: EventEntity
    var span: EventSpan?

    @Dependency
    var calendarManager: CalendarManager

    @MainActor
    func perform() async throws -> some IntentResult {
        guard let event = try calendarManager.fetchEvent(with: entity.id) else {
            throw CalendarManager.DataError.eventNotFound
        }
        try calendarManager.deleteEvent(event, donateIntent: false)
        return .result()
    }
}
```

## Requirements stated by the sources

- CometCal app and UI-test targets: `IPHONEOS_DEPLOYMENT_TARGET = 27.3`. UnicornChat app target: `IPHONEOS_DEPLOYMENT_TARGET = 27`, Mac Catalyst enabled with `MACOSX_DEPLOYMENT_TARGET = 26.3`. Both app targets build with `SWIFT_VERSION = 6.0`.
- `SnippetRepresentableEntity` / `CardSnippet` code is marked `@available(anyAppleOS 27.3, *)`. The UI tests that read `@DeferredProperty` values are marked `@available(anyAppleOS 27.2, *)`.
- Neither project has an entitlements file. The only Info.plist key tied to this feature is `NSUserActivityTypes` (CometCal sets it to `com.cometcal.viewEvent`).

## Gotchas

- **The messaging domain is `.messages`, plural.** Not `.messaging`, not `.message`. Opening content is `.system.open` in both samples, not a per-domain "open" schema. Only the 25 identifiers in `schema-reference.md` appear in the samples; for anything else tell the user it must be checked in the documentation.
- **`nil` on an update parameter means "not provided", not "clear it".** `UpdateEventIntent` reads `$location.valueState` and `$recurrence.valueState`: `.set(nil)` is an explicit clear, `.unset` is untouched. Writing `if let location { ... } else { clear }` wipes the field on every unrelated update.
- **Do not "fix" `let intent = CreateEventIntent(); intent.title = ...`.** The samples assign properties on `let` constants of macro types (intents and entities) and call a no-argument initializer nobody wrote. The macros change how stored properties behave, so ordinary struct rules (definite initialization, `var` for mutation) do not apply; do not add a memberwise init or switch to `var` to make it "correct".
- **Donate only from UI-originated actions.** Manager methods take a `donateIntent: Bool` flag. CometCal defaults it to `true` and its create, update and delete intents pass `donateIntent: false`; UnicornChat defaults it to `false` and only the view passes `true`. No `perform()` in either sample ends in a donation, so an intent that calls a donating code path is a bug.
- **`@DeferredProperty` goes on a computed `get async` property, and `@Dependency` is not used inside entities.** The sample's deferred getter reaches `CalendarManager.shared` inside `await MainActor.run { ... }`. `@Dependency` appears only in intents and queries.
- **The Spotlight index you delete from must be the one you indexed into.** CometCal uses `CSSearchableIndex(name: "com.cometcal.index")` in both the manager and the test-only clear intent; UnicornChat uses `CSSearchableIndex.default()`. Deletion also needs the type: `deleteAppEntities(identifiedBy: [id], ofType: EventEntity.self)`.
- **Schema properties your app has no data for are still declared.** `EventEntity` sets `virtualLocation = nil`, `alarms = []`, `organizers = []`; `DeleteEventIntent.span` and `CreateEventIntent.attendees` are declared and never read in `perform()`. The sources do not show what happens if you omit one, so keep the full shape.
- **A `.userActivity` type string needs a matching `NSUserActivityTypes` entry.** CometCal registers `com.cometcal.viewEvent`. It also uses `com.cometcal.viewAttendee` in code without registering it, so do not copy that second one as a pattern.
- **UI tests look types up by their Swift name as a string.** `definitions.intents["CreateEventIntent"]` keeps compiling after a rename and fails only when the test runs. Keep test-support intents under `#if DEBUG` with `static let isDiscoverable = false`.

## Supporting files

> See `schema-reference.md` for every schema identifier in the samples, the Swift type that adopts it, its declared properties and what `perform()` returns.
> See `code-patterns.md` for the full patterns (entities, intents, queries, dependencies, `valueState`, deferred properties, snippets, Spotlight, donation, on-screen annotation) and a calendar-vs-messaging comparison.
> See `testing.md` for the `AppIntentsTesting` UI-test harness and the DEBUG-only support intents.
