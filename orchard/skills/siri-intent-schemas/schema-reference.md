> Code excerpts are from Apple sample code, Copyright (c) 2026 Apple Inc., MIT License.

# Schema reference (only what the two samples contain)

Complete list of schema identifiers in CometCal and UnicornChat: 25 in total (10 calendar, 14 messages, 1 system). The sources do not say which listed properties a schema requires and which the app added, and they do not list schemas the samples skip. Treat each row as "this shape compiles in Apple's sample", and check the documentation for anything else.

Property notation: `T?` optional, `[T]` array, `(deferred)` means declared with `@DeferredProperty`.

## Intents

| Schema | Sample type | Declared properties (parameters) | `perform()` returns |
|---|---|---|---|
| `.calendar.createEvent` | `struct CreateEventIntent` | `title: String`, `startDate: Date`, `endDate: Date?`, `location: EventLocation?`, `calendar: CalendarEntity`, `isAllDay: Bool`, `recurrence: Calendar.RecurrenceRule?`, `attendees: [AttendeeEntity]`, `note: AttributedString?` | `some ReturnsValue<EventEntity>` |
| `.calendar.updateEvent` | `struct UpdateEventIntent` | `event: EventEntity`, `title: String?`, `attendees: [AttendeeEntity]?`, `startDate: Date?`, `endDate: Date?`, `isAllDay: Bool?`, `calendar: CalendarEntity?`, `recurrence: Calendar.RecurrenceRule?`, `note: String?`, `location: EventLocation?`, `span: EventSpan?` | `some ReturnsValue<EventEntity> & ShowsSnippetView` |
| `.calendar.deleteEvent` | `struct DeleteEventIntent` | `entity: EventEntity`, `span: EventSpan?` | `some IntentResult` |
| `.messages.sendMessage` | `struct SendMessageIntent: AppIntent` | `destination: MessageDestination`, `subject: AttributedString?`, `content: AttributedString?`, `attachments: [IntentFile]` (`@Parameter(supportedContentTypes: [.image])`), `audioMessage: IntentFile?` (`@Parameter(supportedContentTypes: [.audio])`), `locations: [PlaceDescriptor]`, `links: [URL]`, `scheduledDate: Date?` | `some ReturnsValue<[MessageEntity]>` |
| `.messages.draftMessage` | `struct DraftMessageIntent` | same as `sendMessage` except `destination: MessageDestination?`; also `static let openAppWhenRun = true` | `some IntentResult` |
| `.messages.setMessageReadStatus` | `struct SetMessageReadStatusIntent: AppIntent` | `message: MessageEntity`, `isRead: Bool` | `some IntentResult & ReturnsValue<MessageEntity>` |
| `.messages.editSentMessage` | `struct EditSentMessageIntent: AppIntent` | `message: MessageEntity`, `content: AttributedString` | `some IntentResult` |
| `.messages.unsendMessage` | `struct UnsendMessageIntent: AppIntent` | `message: MessageEntity` | `some IntentResult` |
| `.system.open` | `struct OpenEventIntent` (CometCal) | `@Parameter(title: "Event") var target: EventEntity`, plus `static let title` | `some IntentResult` |
| `.system.open` | `struct OpenConversationIntent: OpenIntent` (UnicornChat) | `@Parameter var target: ConversationEntity`, plus `static let title`, `static let description: IntentDescription`, `static var parameterSummary` | `some IntentResult` |

Things to notice:

- The same concept has a different name per schema: the event is `entity` in delete, `event` in update, `target` in open. `note` is `AttributedString?` in create and `String?` in update.
- Create/send intents use non-optional arrays (`[AttendeeEntity]`, `[IntentFile]`, `[URL]`); the update intent makes its array optional (`[AttendeeEntity]?`) so "not provided" is expressible.
- `.system.open` is the only schema where both samples keep classic members (`static let title`, `@Parameter` on `target`).
- Writing `: AppIntent` after the struct name is optional in the samples: CometCal omits it everywhere, UnicornChat writes it on four of five.

## Entities

| Schema | Sample type | Declared stored / deferred properties |
|---|---|---|
| `.calendar.event` | `struct EventEntity: IndexedEntity, OwnershipProvidingEntity` | `id: UUID`, `calendar: CalendarEntity`, `title: String`, `startDate: Date`, `endDate: Date`, `isAllDay: Bool`, `recurrence: Calendar.RecurrenceRule?`, `note: AttributedString?`, `travelTime: Duration?` (deferred), `nextCalendarEvent: EventEntity?` (deferred), `location: EventLocation?`, `virtualLocation: URL?`, `status: EventEntityStatus?`, `alarms: [EventAlarm]`, `organizers: [IntentPerson]`, `attendees: [AttendeeEntity]`, `isFavorite: Bool` |
| `.calendar.calendar` | `struct CalendarEntity: IndexedEntity` | `let id: UUID`, `title: String` |
| `.calendar.attendee` | `struct AttendeeEntity: TransientAppEntity` | `person: IntentPerson`, `status: ParticipantStatus?`, `isAttendanceOptional: Bool`, `type: AttendeeType?` (no `id`, no `defaultQuery`) |
| `.messages.message` | `struct MessageEntity: IndexedEntity` | `id: UUID`, `messageType: MessageType`, `author: ContactEntity`, `isRead: Bool`, `attributes: Set<MessageAttribute>`, `conversation: ConversationEntity`, `date: Date`, `subject: AttributedString?`, `body: AttributedString?`, `attachments: [IntentFile]`, `audioMessage: IntentFile?`, `customAttachments: [CustomAttachment]`, `locations: [PlaceDescriptor]`, `links: [LinkPresentation.LinkMetadata]`, `messageEffect: MessageEffect?`, `reaction: MessageReaction?`, `referencedMessage: MessageEntity?`, `notificationIdentifier: String?` |
| `.messages.conversation` | `struct ConversationEntity: IndexedEntity` | `id: UUID`, `recipients: [ContactEntity]`, `displayName: String`, `previewText: AttributedString`, `conversationName: String?`, `isRead: Bool`, `attributes: Set<ConversationAttribute>`, `dateLastActive: Date?`, `image: DisplayRepresentation.Image?` |
| `.messages.messagePerson` | `struct ContactEntity: IndexedEntity` | `id: Int`, `person: IntentPerson`, `let image: DisplayRepresentation.Image?` |
| `.messages.customAttachment` | `struct CustomAttachment: AppEntity` | `id: UUID`, `sourceName: AttributedString?`, `description: AttributedString?` |

Every entity also has a computed `var displayRepresentation: DisplayRepresentation`. `EventEntity` additionally has computed `var ownership: EntityOwnership`.

## Enums

| Schema | Sample type | Cases the sample declares |
|---|---|---|
| `.calendar.eventStatus` | `enum EventEntityStatus: String` | `confirmed`, `tentative`, `cancelled` |
| `.calendar.eventSpan` | `enum EventSpan: String` | `this`, `future`, `all` |
| `.calendar.attendeeStatus` | `enum ParticipantStatus: String` | `accepted`, `declined`, `tentative` |
| `.calendar.attendeeType` | `enum AttendeeType: String` | `person` |
| `.messages.messageType` | `enum MessageType: String, AppEnum` | `unspecified` |
| `.messages.messageAttribute` | `enum MessageAttribute: String, AppEnum` | `favorited` |
| `.messages.messageEffect` | `enum MessageEffect: String, AppEnum` | `love` |
| `.messages.customReaction` | `enum CustomReaction: String, AppEnum` | `sticker` |
| `.messages.conversationAttribute` | `enum ConversationAttribute: String, AppEnum` | `favorited` |

Several enums declare a single case. The sources do not say whether a schema defines more cases than the sample lists or whether case names are checked against the schema. Reuse these case names when they fit; verify any new case against the documentation.

## Union values (no schema argument)

`@UnionValue` takes no schema. The union is tied to a schema only by being the type of a schema property.

| Sample type | Cases | Used as |
|---|---|---|
| `enum EventLocation` | `place(PlaceDescriptor)`, `address(String)` | `EventEntity.location`, `CreateEventIntent.location`, `UpdateEventIntent.location` |
| `enum EventAlarm` | `duration(Duration)`, `date(Date)` | `EventEntity.alarms` |
| `enum MessageReaction: Sendable` | `customReaction(CustomReaction)` | `MessageEntity.reaction` |
| `enum MessageDestination` | `contact(ContactEntity)`, `recipients(Recipients)` where `typealias Recipients = [ContactEntity]` | `SendMessageIntent.destination`, `DraftMessageIntent.destination` |

Every case carries exactly one unlabelled associated value. `MessageDestination` also has an ordinary computed property (`var persons: [ContactEntity]`).

## What the annotated types contain and omit

Derived by reading every annotated type in both samples. "Omit" means no sample type declares it, not that it is forbidden.

**`@AppIntent(schema:)` struct**

- Contains: stored `var` properties (the parameters), any `@Dependency` properties, a hand-written `perform()`.
- Omits: `static let title`, `@Parameter(title:)`, any initializer. Call sites still write `CreateEventIntent()` and then assign properties.
- `@Parameter` appears only to attach options (`@Parameter(supportedContentTypes: [.image]) var attachments: [IntentFile]`) and on the `.system.open` `target`.
- A plain `var location: EventLocation?` still has a projection: `$location.valueState`.
- Other statics are allowed alongside: `static let openAppWhenRun = true`.

**`@AppEntity(schema:)` struct**

- Contains: an explicit entity protocol, `static let defaultQuery`, `id` (`UUID` or `Int`, `var` or `let`), stored properties, `var displayRepresentation`, a hand-written `init(model)`.
- Omits: `static var typeDisplayRepresentation`, `@Property`.
- `TransientAppEntity` variant omits `id` and `defaultQuery` and declares `init() { }` next to its real initializer. The sample still reads `entity.id` on it and passes that where a `UUID` is expected.
- Initializers may leave non-optional properties unassigned: `ConversationEntity.init(conversation:)` never sets `attributes: Set<ConversationAttribute>`, and `AttendeeEntity.init() { }` sets nothing. What such a property holds when read is not shown; assign every non-optional property in your own initializers as `EventEntity` and `MessageEntity` do.

**`@AppEnum(schema:)` enum**

- Contains: `String` raw type, `static let caseDisplayRepresentations`.
- Omits: `typeDisplayRepresentation`. Compare the one non-schema enum in CometCal, `enum CalendarColorOption: String, AppEnum`, which has to declare `static var typeDisplayRepresentation: TypeDisplayRepresentation`.
- Dictionary type is written `[Self: DisplayRepresentation]` in CometCal and `[MessageType: DisplayRepresentation]` in UnicornChat.

## Types that travel through schema properties

All appear verbatim in the samples.

| Type | Import | Where |
|---|---|---|
| `IntentPerson` | `AppIntents` | `AttendeeEntity.person`, `EventEntity.organizers`, `ContactEntity.person` |
| `IntentFile` | `AppIntents` | message attachments, `audioMessage` |
| `PlaceDescriptor` | `GeoToolbox` | `EventLocation.place`, `MessageEntity.locations`, send/draft `locations` |
| `Calendar.RecurrenceRule` | `Foundation` | event and intent `recurrence` |
| `AttributedString` | `Foundation` | `note`, `subject`, `body`, `content`, `previewText` |
| `Duration` | Swift | `travelTime`, `EventAlarm.duration` |
| `LinkPresentation.LinkMetadata` | `LinkPresentation` | `MessageEntity.links` (the send intent uses `[URL]` instead) |
| `DisplayRepresentation.Image` | `AppIntents` | `ContactEntity.image`, `ConversationEntity.image` |
| `EntityOwnership` | `AppIntents` | `EventEntity.ownership`; cases used: `.unknown`, `.shared` |
