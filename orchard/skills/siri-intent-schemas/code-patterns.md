> Code excerpts are from Apple sample code, Copyright (c) 2026 Apple Inc., MIT License.

# Code patterns

Excerpts are from CometCal (calendar) and UnicornChat (messaging). Trims are marked `// ...`. File paths are relative to each sample's app folder.

Contents: 1 intents, 2 entities, 3 transient entity and `IntentPerson`, 4 enums and union values, 5 queries, 6 dependencies, 7 `valueState`, 8 deferred properties, 9 ownership, 10 snippets, 11 Spotlight, 12 donation, 13 on-screen annotation, 14 files and transfer, 15 calendar vs messaging.

## 1. Intents

A schema intent is a struct with stored properties and `perform()`. Nothing else is required in the samples.

```swift
// CometCal/AppIntents/Intents/CreateEventIntent.swift
@AppIntent(schema: .calendar.createEvent)
struct CreateEventIntent {

    var title: String
    var startDate: Date
    var endDate: Date?
    var location: EventLocation?
    var calendar: CalendarEntity
    var isAllDay: Bool
    var recurrence: Calendar.RecurrenceRule?
    var attendees: [AttendeeEntity]
    var note: AttributedString?

    @Dependency
    var calendarManager: CalendarManager

    @MainActor
    func perform() async throws -> some ReturnsValue<EventEntity> {
        // Resolve the calendar, falling back to the first available one.
        let calendars = try calendarManager.fetchCalendars()
        guard let targetCalendar = calendars.first(where: { $0.id == calendar.id }) ?? calendars.first else {
            throw CalendarManager.DataError.calendarNotFound
        }

        // Extract the location string and coordinate.
        var locationString: String?
        // ...
        if case .address(let str) = location {
            locationString = str
        } else if case .place(let place) = location {
            locationString = place.commonName ?? place.address
            // ...
        }

        let event = try calendarManager.createEvent(
            title: title.capitalized,
            startDate: startDate,
            endDate: endDate ?? startDate.addingTimeInterval(3600),
            // ...
            calendar: targetCalendar,
            // ...
            donateIntent: false
        )

        return .result(value: event.entity)
    }
}
```

What to take from it:

- An entity parameter arrives as a value snapshot. Re-fetch the model by `calendar.id` / `entity.id` before mutating; never write through the entity.
- Optional schema parameters get an app-chosen default inside `perform()` (`endDate ?? startDate.addingTimeInterval(3600)`).
- Return the freshly built entity with `.result(value:)` so the system can chain on it.
- `perform()` is `@MainActor` in CometCal because `CalendarManager` is `@MainActor`. In UnicornChat, intents that only `await` the `ModelManager` actor are not (`SendMessageIntent`, `SetMessageReadStatusIntent`).

Return-type spellings in the samples:

```swift
func perform() async throws -> some IntentResult                                   // delete, open, draft, edit, unsend
func perform() async throws -> some ReturnsValue<EventEntity>                      // create
func perform() async throws -> some ReturnsValue<[MessageEntity]>                  // send (array)
func perform() async throws -> some IntentResult & ReturnsValue<MessageEntity>     // set read status
func perform() async throws -> some ReturnsValue<EventEntity> & ShowsSnippetView   // update
```

`.system.open` keeps classic members. CometCal:

```swift
// CometCal/AppIntents/Intents/OpenEventIntent.swift
@AppIntent(schema: .system.open)
struct OpenEventIntent {

    static let title: LocalizedStringResource = "Open Event"

    @Parameter(title: "Event")
    var target: EventEntity
    // ...
    @MainActor
    func perform() async throws -> some IntentResult {
        NavigationManager.shared.openEvent(target.id)
        return .result()
    }
}
```

UnicornChat adds `OpenIntent`, a description and a parameter summary, and exposes it as an App Shortcut:

```swift
// UnicornChat/AppIntents/ConversationIntents.swift
@AppIntent(schema: .system.open)
struct OpenConversationIntent: OpenIntent {
    static let title: LocalizedStringResource = "Open Conversation"
    static let description: IntentDescription = "Opens an existing conversation"

    static var parameterSummary: some ParameterSummary {
        Summary("Open \(\.$target)")
    }

    @Parameter
    var target: ConversationEntity
    // ...
}

// UnicornChat/AppIntents/AppShortcuts.swift
struct AppShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: OpenConversationIntent(),
            phrases: [
                "Open conversation in \(.applicationName)"
            ],
            shortTitle: "Open Conversation",
            systemImageName: "person.circle"
        )
    }

    static let shortcutTileColor: ShortcutTileColor = .blue
}
```

An intent that must hand off to the app's UI sets `static let openAppWhenRun = true` and rejects inputs it cannot honour:

```swift
// UnicornChat/AppIntents/MessageIntents.swift
@AppIntent(schema: .messages.draftMessage)
struct DraftMessageIntent {
    var destination: MessageDestination?
    var subject: AttributedString?
    var content: AttributedString?
    @Parameter(supportedContentTypes: [.image]) var attachments: [IntentFile]
    @Parameter(supportedContentTypes: [.audio]) var audioMessage: IntentFile?
    var locations: [PlaceDescriptor]
    var links: [URL]
    var scheduledDate: Date?

    static let openAppWhenRun = true
    // ...
    @MainActor
    func perform() async throws -> some IntentResult {
        guard subject == nil,
              attachments.isEmpty,
              audioMessage == nil,
              locations.isEmpty,
              links.isEmpty,
              scheduledDate == nil
        else {
            throw ModelManager.Error.invalidOperation
        }
        // ...
        navigation.openCreateMessage(with: recipients, text: messageText)
        return .result()
    }
}
```

The schema's full parameter list stays declared even though the app supports only recipients and text; unsupported inputs throw.

## 2. Entities

```swift
// CometCal/AppIntents/Entities/CalendarEntity.swift
@AppEntity(schema: .calendar.calendar)
struct CalendarEntity: IndexedEntity {

    static let defaultQuery = CalendarEntityQuery()

    let id: UUID

    var title: String

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(
            title: "\(title)",
            image: .init(systemName: "calendar")
        )
    }

    init(calendar: CalendarModel) {
        self.id = calendar.id
        self.title = calendar.title
    }
    // ... nested query, see section 5
}
```

The bridge from the SwiftData model is one computed property, used everywhere (`map(\.entity)`):

```swift
// CometCal/Model/CalendarModel.swift
extension CalendarModel {
    var entity: CalendarEntity {
        CalendarEntity(calendar: self)
    }
}
```

Display representations in the samples:

```swift
// EventEntity: title, computed subtitle, SF Symbol
DisplayRepresentation(
    title: "\(title)",
    subtitle: "\(subtitle)",
    image: .init(systemName: "sparkles")
)

// ContactEntity / ConversationEntity: image rendered to Data by the app
self.image = DisplayRepresentation.Image(
    data: GraphicsManager.shared.renderImage(for: contact)
)
// ...
var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(
        title: "\(person.displayName)",
        subtitle: "\(person.emailAddress)",
        image: image
    )
}
```

`ConversationEntity` and `ContactEntity` store the `DisplayRepresentation.Image?` as a property of the entity and reuse it in `displayRepresentation`.

`EventEntity.init(event:)` shows how a flat model maps onto schema types, including properties the app has no data for:

```swift
// CometCal/AppIntents/Entities/EventEntity.swift
init(event: EventModel) {
    self.id = event.id
    // ...
    self.recurrence = event.recurrence?.toRecurrenceRule(interval: event.recurrenceInterval)
    self.note = event.note.map { AttributedString($0) }
    self.location = {
        if let lat = event.locationLatitude, let lon = event.locationLongitude {
            let coordinate = CLLocationCoordinate2D(latitude: lat, longitude: lon)
            return .place(PlaceDescriptor(
                representations: [.address(event.location ?? ""), .coordinate(coordinate)],
                commonName: event.location
            ))
        } else if let location = event.location {
            return .address(location)
        }
        return nil
    }()
    self.virtualLocation = nil
    self.status = .confirmed
    self.alarms = []
    self.organizers = []
    self.attendees = event.attendees.map(\.entity)
}
```

## 3. Transient entity and `IntentPerson`

The sample models an attendee as a `TransientAppEntity` (no `id`, no `defaultQuery`) and carries the person's identity inside `IntentPerson`.

```swift
// CometCal/AppIntents/Entities/AttendeeEntity.swift
@AppEntity(schema: .calendar.attendee)
struct AttendeeEntity: TransientAppEntity {

    var person: IntentPerson
    var status: ParticipantStatus?
    var isAttendanceOptional: Bool
    var type: AttendeeType?

    var displayRepresentation: DisplayRepresentation {
        // ...
    }

    init(attendee: AttendeeModel) {
        self.person = IntentPerson(
            identifier: .applicationDefined(attendee.id.uuidString),
            name: .displayName(attendee.name),
            handle: .init(emailAddress: attendee.email)
        )
        self.status = ParticipantStatus(rawValue: attendee.statusValue)
        self.isAttendanceOptional = false
        self.type = .person
    }

    init() { }
}
```

Reading an `IntentPerson` back needs pattern matching; both samples wrap it in an extension. The UnicornChat version handles every `name` case:

```swift
// UnicornChat/Extensions/IntentPerson+Extension.swift
extension IntentPerson {

    var displayName: String {
        switch name {
        case .displayName(let displayName):
            return displayName
        case .components(let nameComponents):
            return nameComponents.formatted(.name(style: .long))
        case .unknown:
            return "Unknown"
        @unknown default:
            return "Unknown"
        }
    }

    var emailAddress: String {
        guard case let .emailAddress(emailAddress) = handle?.value else {
            return "unknown@example.com"
        }
        return emailAddress
    }
}
```

`displayName` and `emailAddress` are the samples' own helpers, not framework API. Add the extension before using them.

When the system hands the update intent attendees, the sample resolves each by id first and falls back to the person's email:

```swift
// CometCal/AppIntents/Intents/UpdateEventIntent.swift
return try attendees.map { entity in
    if let existing = try calendarManager.fetchAttendee(with: entity.id) {
        return existing
    }
    let contact = try calendarManager.resolveOrCreateContact(
        name: entity.person.displayName,
        email: entity.person.emailAddress
    )
    return AttendeeModel(contact: contact)
}
```

Expect people the app has never seen; resolve or create rather than throw.

## 4. Enums and union values

```swift
// CometCal/AppIntents/Entities/EventEntity.swift
@AppEnum(schema: .calendar.eventStatus)
enum EventEntityStatus: String {
    case confirmed
    case tentative
    case cancelled

    static let caseDisplayRepresentations: [Self: DisplayRepresentation] = [
        .confirmed: "Confirmed",
        .tentative: "Tentative",
        .cancelled: "Cancelled"
    ]
}

@UnionValue
enum EventLocation {
    case place(PlaceDescriptor)
    case address(String)
}

@UnionValue
enum EventAlarm {
    case duration(Duration)
    case date(Date)
}
```

A union can wrap entities and arrays of entities. UnicornChat uses a typealias for the array payload and adds a helper that flattens both cases:

```swift
// UnicornChat/AppIntents/MessageIntents.swift
typealias Recipients = [ContactEntity]

@UnionValue
enum MessageDestination {
    case contact(ContactEntity)
    case recipients(Recipients)

    var persons: [ContactEntity] {
        switch self {
        case let .contact(contact):
            return [contact]
        case let .recipients(recipients):
            return recipients
        }
    }
}
```

Consume a union with ordinary pattern matching (`if case .address(let str) = location`, `switch location { case .place(let place): ... }`).

## 5. Queries

CometCal nests a `@MainActor` query that combines two protocols, so the system can list everything and search by text:

```swift
// CometCal/AppIntents/Entities/EventEntity.swift
@MainActor
struct EventEntityQuery: EnumerableEntityQuery, EntityStringQuery {
    @Dependency
    var calendarManager: CalendarManager

    func allEntities() async throws -> [EventEntity] {
        try calendarManager.fetchEvents().map(\.entity)
    }

    func entities(matching string: String) async throws -> [EventEntity] {
        try calendarManager.fetchEvents()
            .filter { $0.title.localizedCaseInsensitiveContains(string) }
            .map(\.entity)
    }

    func entities(for identifiers: [EventEntity.ID]) async throws -> [EventEntity] {
        try calendarManager.fetchEvents(with: identifiers).map(\.entity)
    }

    func suggestedEntities() async throws -> [EventEntity] {
        try calendarManager.fetchUpcomingEvents(limit: 5).map(\.entity)
    }
}
```

UnicornChat uses the minimal `EntityQuery` (ids and suggestions only) in an extension, with no actor annotation because it awaits an actor:

```swift
// UnicornChat/AppIntents/ConversationEntity.swift
extension ConversationEntity {
    struct ConversationQuery: EntityQuery {
        @Dependency
        var model: ModelManager

        func entities(for identifiers: [ConversationEntity.ID]) async throws -> [ConversationEntity] {
            try await model.conversationEntities(for: identifiers)
        }

        func suggestedEntities() async throws -> [ConversationEntity] {
            try await model.fetchRecentConversations(limit: 5)
        }
    }
}
```

To let the system turn a person it already knows into the app's contact entity, the contact query also adopts `IntentValueQuery`:

```swift
// UnicornChat/AppIntents/ContactEntity.swift
extension ContactEntity.UnicornQuery: IntentValueQuery {

    func values(for input: [IntentPerson]) async throws -> [ContactEntity] {
        var toReturn: [ContactEntity] = []
        for name in input.map(\.displayName) {
            let contacts = try await model.fetchContactEntities(matching: name)
            toReturn.append(contentsOf: contacts)
        }
        return toReturn
    }
}
```

An entity the app never looks up still declares a query in the sample: `CustomAttachment: AppEntity` has a `CustomAttachmentQuery: EntityQuery` whose `entities(for:)` returns an empty array.

## 6. Dependencies

Register once in the `App` initializer, before any intent can run. Inject with `@Dependency` in intents and queries.

```swift
// CometCal/CometCalApp.swift
@main
struct CometCalApp: App {

    init() {
        let manager = CalendarManager.shared
        AppDependencyManager.shared.add(dependency: manager)
    }
    // ...
}

// UnicornChat/UnicornChatApp.swift
init() {
    let model = ModelManager()
    let navigation = NavigationManager()
    AppDependencyManager.shared.add(dependency: navigation)
    AppDependencyManager.shared.add(dependency: model)
    // ...
}
```

The registered objects are a `@MainActor @Observable final class` (`CalendarManager`, `NavigationManager`) and a `@ModelActor actor` (`ModelManager`). The property type at the injection site is the concrete type: `@Dependency var calendarManager: CalendarManager`.

## 7. `valueState`: clear vs not provided

Every optional parameter on the update intent is `nil` when the request did not mention it. For fields that can also be cleared, `$param.valueState` separates the two cases.

```swift
// CometCal/AppIntents/Intents/UpdateEventIntent.swift
private func resolveRecurrence() -> (frequency: RecurrenceFrequency??, interval: Int?) {
    switch $recurrence.valueState {
    case .set(let rule):
        if let rule {
            return (.some(RecurrenceFrequency.from(rule)), rule.interval)
        }
        return (.some(nil), nil)
    case .unset:
        return (nil, nil)
    @unknown default:
        return (nil, nil)
    }
}
```

- `.set(let value)` carries an optional. `value == nil` means "remove the recurrence".
- `.unset` means the parameter was not supplied. Leave the stored value alone.
- Keep `@unknown default`; the sample includes it in both switches.

The sample carries the distinction into the manager as a double optional, so one `??` applies it:

```swift
// CometCal/Managers/CalendarManager.swift
func updateEvent(
    _ event: EventModel,
    title: String? = nil,
    // ...
    locationLatitude: Double?? = nil,
    locationLongitude: Double?? = nil,
    // ...
    recurrence: RecurrenceFrequency?? = nil,
    // ...
    donateIntent: Bool = true
) throws {
    // ...
}

// CometCal/Managers/CalendarManager+EventUpdates.swift
event.title = title ?? event.title                       // nil  -> keep
event.recurrence = recurrence ?? event.recurrence        // nil  -> keep, .some(nil) -> clear
```

For string fields the sample encodes "clear" as an empty string instead: `resolveLocation()` returns `""` for `.set(nil)`, and the manager does `event.location = location.isEmpty ? nil : location`.

```swift
// WRONG - treats "not mentioned" as "clear"; renaming an event would erase its location
if let location { apply(location) } else { event.location = nil }
```

Only `location` and `recurrence` use `valueState` in the sample. `title`, `startDate`, `isAllDay`, `calendar` and `attendees` use plain `nil` as "unchanged" because clearing them is not meaningful. One more inference the sample makes: if `startDate` is given without `endDate`, it keeps the original duration (`resolveEndDate(for:)`).

## 8. Deferred properties

Put `@DeferredProperty` on a computed property with an async getter when the value is expensive or needs I/O. The entity initializer does not set it.

```swift
// CometCal/AppIntents/Entities/EventEntity.swift
/// A travel-time estimate based on the event's location.
@DeferredProperty
var travelTime: Duration? {
    get async {
        guard case let .place(place) = location, let coordinate = place.coordinate else { return nil }
        return await TravelTimeEstimator.travelTime(to: coordinate)
    }
}

/// The next event within the same calendar as the current event.
@DeferredProperty
var nextCalendarEvent: EventEntity? {
    get async {
        await MainActor.run {
            let events = (try? CalendarManager.shared.fetchEvents(for: nil)) ?? []
            return events
                .first { $0.calendar.id == calendar.id && $0.startDate > startDate }
                .map(\.entity)
        }
    }
}
```

- The getter is `get async`, not `get async throws`; failures collapse to `nil`.
- A deferred property may return another entity, and deferred properties chain (`nextCalendarEvent.travelTime`), as the tests in `testing.md` show.
- The getter uses the shared manager directly inside `MainActor.run`; there is no `@Dependency` in the entity.
- The UI tests that read deferred values are marked `@available(anyAppleOS 27.2, *)`.

## 9. Ownership

```swift
// CometCal/AppIntents/Entities/EventEntity.swift
@AppEntity(schema: .calendar.event)
struct EventEntity: IndexedEntity, OwnershipProvidingEntity {
    // ...
    var ownership: EntityOwnership {
        attendees.isEmpty ? .unknown : .shared
    }
}
```

`.unknown` and `.shared` are the only `EntityOwnership` cases in the samples. UnicornChat does not adopt `OwnershipProvidingEntity`. Other cases: not shown in the sample, check the documentation.

## 10. Snippets

Two different mechanisms appear.

**Intent-level snippet (CometCal).** The intent adds `ShowsSnippetView` to its return type and passes a view builder to `.result`:

```swift
// CometCal/AppIntents/Intents/UpdateEventIntent.swift
@MainActor
func perform() async throws -> some ReturnsValue<EventEntity> & ShowsSnippetView {
    // ...
    return .result(value: targetEvent.entity) {
        EventSnippetView(event: targetEvent.entity)
    }
}
```

`EventSnippetView` is an ordinary SwiftUI `View` with `let event: EventEntity`. It reads entity properties directly, unwraps the union with a `switch`, and sets its own background, padding and clip shape.

**Entity-level snippet (UnicornChat).** The entity itself declares how it renders, per size family, and the card can run intents:

```swift
// UnicornChat/AppIntents/MessageEntity+Snippet.swift
@available(anyAppleOS 27.3, *)
extension MessageEntity: SnippetRepresentableEntity {
    static var snippet: some Snippet {
        CardSnippet(supportedFamilies: [.compact, .standard]) { message, context in
            MessageSnippetCard(message: message, family: context.family)
        }
    }
}

@available(anyAppleOS 27.3, *)
private struct MessageSnippetCard: View {

    let message: MessageEntity
    let family: CardSnippetFamily

    private var isCompact: Bool { family == .compact }

    private var toggleReadStatusIntent: SetMessageReadStatusIntent {
        let intent = SetMessageReadStatusIntent()
        intent.message = message
        intent.isRead = !message.isRead
        return intent
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Button(intent: toggleReadStatusIntent) {
                // ...
            }
            .buttonStyle(.plain)
            // ...
        }
    }
}
```

- The conformance lives in its own file behind `@available(anyAppleOS 27.3, *)` although the app target deploys to 27. Keep the gate.
- The button's intent returns the updated entity (`some IntentResult & ReturnsValue<MessageEntity>`), built as `let toReturn = self.message; toReturn.isRead = isRead; return .result(value: toReturn)`.
- The card adapts to `family` (`.compact` hides the time, limits lines).

## 11. Spotlight indexing

Entities adopt `IndexedEntity`. Neither sample customizes what is indexed beyond that; there is no attribute-set code in either project. The manager indexes after every write and removes after every delete.

```swift
// CometCal/Managers/CalendarManager.swift
nonisolated(unsafe) let searchableIndex: CSSearchableIndex
// ...
self.searchableIndex = CSSearchableIndex(name: "com.cometcal.index")

// after insert or update
Task {
    try? await searchableIndex.indexAppEntities([event.entity])
}

// after delete
Task {
    try? await searchableIndex.deleteAppEntities(
        identifiedBy: [event.entity.id],
        ofType: EventEntity.self
    )
}
```

When the store already has data, launch re-indexes all of it instead of seeding:

```swift
// CometCal/Managers/CalendarManager+SeedData.swift
guard existing.isEmpty else {
    Task {
        try? await searchableIndex.indexAppEntities((try? fetchCalendars())?.map(\.entity) ?? [])
        try? await searchableIndex.indexAppEntities((try? fetchEvents())?.map(\.entity) ?? [])
    }
    return
}
```

UnicornChat does the same on the default index from a `.task` on the root view:

```swift
// UnicornChat/Managers/ModelManager.swift
try? await CSSearchableIndex.default().indexAppEntities(contactEntities)
try? await CSSearchableIndex.default().indexAppEntities(conversationEntities)
try? await CSSearchableIndex.default().indexAppEntities(messageEntities)
// ...
try? await CSSearchableIndex.default().deleteAppEntities(identifiedBy: identifiers, ofType: MessageEntity.self)
```

Wiping a whole type (used by the test-support intent): `try await searchableIndex.deleteAppEntities(ofType: EventEntity.self)`.

Indexing is fire-and-forget (`Task { try? await ... }`), so it finishes after the write returns. The UI tests sleep one to three seconds before querying Spotlight for that reason.

## 12. Donation

Donate the equivalent intent when the person does the action in the app's UI. Build it with the no-argument initializer and assign the properties.

```swift
// CometCal/Managers/CalendarManager.swift  (inside createEvent)
// Donate the intent so Siri can learn from UI actions.
if donateIntent {
    let intent = CreateEventIntent()
    intent.title = event.title
    intent.startDate = event.startDate
    intent.endDate = event.endDate
    intent.isAllDay = event.isAllDay
    intent.calendar = event.calendar.entity
    intent.attendees = event.attendees.map(\.entity)
    // ...
    Task {
        try? await IntentDonationManager.shared.donate(intent: intent)
    }
}
```

UnicornChat also donates the result:

```swift
// UnicornChat/Managers/ModelManager.swift  (inside sendMessage)
if donateIntent {
    let intent = SendMessageIntent()
    intent.destination = .recipients(conversation.recipients.map(\.entity))
    intent.content = AttributedString(messageText)
    let result = messages.map(\.entity)

    // Donate the intent so the system can improve future suggestions.
    Task {
        do {
            try await IntentDonationManager.shared.donate(intent: intent, result: .result(value: result))
        } catch {
            print("Failed to donate intent: \(error)")
        }
    }
}
```

The flag direction differs and both are deliberate:

- CometCal: `donateIntent: Bool = true`. Views call `createEvent(...)` with the default; every intent passes `donateIntent: false`.
- UnicornChat: `donateIntent: Bool = false`. The view passes `donateIntent: true`; the intent omits it.

Either way an intent's own `perform()` never donates. CometCal donates create, update and delete; UnicornChat donates only send.

## 13. On-screen annotation

Three ways the samples tell the system which entity a piece of UI shows.

Per-row modifier (UnicornChat, on conversation rows, message rows and recipient buttons):

```swift
// UnicornChat/Views/Conversation/ConversationRow.swift
.appEntityIdentifier(EntityIdentifier(for: ConversationEntity.self, identifier: conversation.id))
```

Whole-list modifier keyed by the row value type (CometCal, applied to the `List` whose rows are `NavigationLink(value: event.id)`):

```swift
// CometCal/Views/CalendarListView.swift
// Annotate each event row so Siri can resolve
// "this event" from what's visible on screen.
.appEntityIdentifier(forSelectionType: EventEntity.ID.self) { eventID in
    EntityIdentifier(for: EventEntity.self, identifier: eventID)
}
```

Detail screen through a user activity (CometCal):

```swift
// CometCal/Views/EventDetailView.swift
// Annotate this view with the event entity so Siri
// can resolve "this event" from onscreen context.
.userActivity("com.cometcal.viewEvent") { activity in
    activity.appEntityIdentifier = EntityIdentifier(
        for: EventEntity.self,
        identifier: event.id
    )
}
```

The activity type is registered through the build setting `INFOPLIST_KEY_NSUserActivityTypes = com.cometcal.viewEvent`.

UnicornChat also tags local notifications with the entity they are about:

```swift
// UnicornChat/Managers/NotificationManager.swift
let content = UNMutableNotificationContent()
// ...
content.appEntityIdentifiers = [
    EntityIdentifier(for: MessageEntity.self, identifier: message.id)
]
```

## 14. Files and transfer

Attachments are `IntentFile`. The sample builds one with `IntentFile(data: $0, filename: "image.png", type: .image)` and reads one back through its own helper, because a file may arrive as data or as a security-scoped URL:

```swift
// UnicornChat/Extensions/PhotosItem+Extension.swift
extension IntentFile {

    func loadData() -> Data {
        guard data.isEmpty, let url = fileURL else {
            return data
        }
        let didStart = url.startAccessingSecurityScopedResource()
        defer { if didStart { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: url) else {
            return Data()
        }

        return data
    }
}
```

`loadData()` is the sample's helper, not framework API.

Entities export themselves with `Transferable`. A contact exports as the system person type; a message with an image exports as PNG data only when it has an attachment:

```swift
// UnicornChat/AppIntents/ContactEntity.swift
extension ContactEntity: Transferable {
    static var transferRepresentation: some TransferRepresentation {
        IntentValueRepresentation(
            exporting: \.person
        )
    }
}

// UnicornChat/AppIntents/MessageEntity.swift
extension MessageEntity: Transferable {
    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(exportedContentType: .png) { message in
            message.attachments.first?.data ?? Data()
        }
        .exportingCondition { $0.attachments.first != nil }
    }
}
```

`IntentValueRepresentation(exporting:)` plus `IntentValueQuery` (section 5) form a pair: export to `IntentPerson`, import from `IntentPerson`.

## 15. Calendar vs messaging

| Topic | CometCal (calendar) | UnicornChat (messaging) |
|---|---|---|
| Domain | `.calendar.*` | `.messages.*` |
| `: AppIntent` on schema intents | never written | written on four of five; `OpenIntent` on the open intent |
| `: AppEnum` on schema enums | never written; `[Self: DisplayRepresentation]` | always written; named key type |
| Data layer injected | `@MainActor @Observable final class CalendarManager` (singleton `.shared`) | `@ModelActor actor ModelManager` plus `NavigationManager`, created in `App.init` |
| Intent isolation | every `perform()` is `@MainActor` | `@MainActor` only when touching `mainContext` or navigation; others `await` the actor |
| Queries | `EnumerableEntityQuery, EntityStringQuery`, `@MainActor`, nested in the entity | `EntityQuery` only, in an extension; `IntentValueQuery` on the contact query |
| Entity id types | `UUID` | `UUID`, and `Int` for `ContactEntity` |
| Person modelling | `TransientAppEntity` holding an `IntentPerson` | `IndexedEntity` with a `person: IntentPerson` plus `Transferable` export |
| Update semantics | `$param.valueState` | not used; no partial-update intent |
| Deferred properties | `@DeferredProperty` (two) | none |
| Ownership | `OwnershipProvidingEntity` | none |
| Snippet | `ShowsSnippetView` from the intent | `SnippetRepresentableEntity` + `CardSnippet` on the entity, with `Button(intent:)` |
| Spotlight index | named: `CSSearchableIndex(name: "com.cometcal.index")` | `CSSearchableIndex.default()` |
| Donation | `donate(intent:)`; default on, intents opt out | `donate(intent:result:)`; default off, UI opts in |
| On-screen annotation | `.appEntityIdentifier(forSelectionType:)` on the list, `.userActivity` on detail | `.appEntityIdentifier(_:)` on each row; `appEntityIdentifiers` on notifications |
| App Shortcuts | none | `AppShortcutsProvider` for the open intent |
| Files, links, places | `PlaceDescriptor` in a union | `IntentFile` with `supportedContentTypes`, `[PlaceDescriptor]`, `[URL]`, `LinkPresentation.LinkMetadata` |
| Tests | UI-test target using `AppIntentsTesting`, DEBUG-only support intents | no test target |
| Deployment target (app) | iOS 27.3 | iOS 27 (snippet code gated to 27.3) |
