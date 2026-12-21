import AppKit
import ApplicationServices
import Contacts
import CoreGraphics
import CryptoKit
import Darwin
import EventKit
import Foundation

// atum-apple-bridge — Signed native macOS 14+ Aqua helper for `atum.apple-mac/1`.
//
// Reads ONE bounded JSON command from stdin (<= 40,960 bytes), writes ONE JSON response
// to stdout, and never prints Apple content to stderr.
//
// Supported native paths:
//   - Calendar & Reminders: Swift EventKit (never emits attendees/invitees/organizer)
//   - Contacts: Swift CNContactStore (closed projection; never fetches note/birthday/postalAddresses/imageData)
//   - Notes & Mail: Compile-time-pinned JXA templates via `/usr/bin/osascript -l JavaScript`
//     with strict 10s timeout and arguments passed strictly through `ATUM_APPLE_ARGS_JSON`
//     environment variable (ZERO string interpolation of untrusted arguments into JXA code).
//   - Peer UID check mode (`--check-peer-uid`): calls Darwin `getpeereid(3, ...)` for
//     0600 Aqua Unix domain socket authentication.

private let requestMaxBytes = 40_960
private let bodyMaxBytes = 32_768
private let jxaTimeoutSeconds: TimeInterval = 10.0
private let maxCalendarSpanSeconds: TimeInterval = 31.0 * 86_400.0
private let notesBundleId = "com.apple.Notes"
private let mailBundleId = "com.apple.mail"

private func emit(_ value: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys]) {
        FileHandle.standardOutput.write(data)
        FileHandle.standardOutput.write(Data("\n".utf8))
    }
}

private func fail(_ code: String, notSaved: Bool = true, jxaTimeoutAfterWrite: Bool = false) {
    var payload: [String: Any] = ["ok": false, "error": code, "not_saved": notSaved]
    if jxaTimeoutAfterWrite {
        payload["jxa_timeout_after_write"] = true
    }
    emit(payload)
}

// MARK: - Date / Text / UTF-8 Helpers

private let isoFormatterWithFrac: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    f.timeZone = TimeZone(secondsFromGMT: 0)
    return f
}()

private let isoFormatterNoFrac: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime]
    f.timeZone = TimeZone(secondsFromGMT: 0)
    return f
}()

private func formatISO(_ date: Date) -> String {
    isoFormatterWithFrac.string(from: date)
}

private func parseStrictInstant(_ raw: Any?) -> Date? {
    guard let s = raw as? String,
          s.range(of: #"^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]{3})?(Z|[+-]([01][0-9]|2[0-3]):[0-5][0-9])$"#, options: .regularExpression) != nil,
          !s.hasPrefix("0000") else {
        return nil
    }
    if let d = isoFormatterWithFrac.date(from: s), d.timeIntervalSinceReferenceDate.isFinite {
        return d
    }
    if let d = isoFormatterNoFrac.date(from: s), d.timeIntervalSinceReferenceDate.isFinite {
        return d
    }
    return nil
}

private func parseDueComponents(_ raw: String) -> DateComponents? {
    if raw.range(of: #"^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$"#, options: .regularExpression) != nil {
        let parts = raw.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return DateComponents(year: parts[0], month: parts[1], day: parts[2])
    }
    guard let date = parseStrictInstant(raw) else { return nil }
    return Calendar(identifier: .gregorian).dateComponents(in: TimeZone(secondsFromGMT: 0)!, from: date)
}

private func jsonEncodedPayloadBytes(_ text: String) -> Int {
    guard let data = try? JSONSerialization.data(withJSONObject: [text], options: []) else {
        return text.utf8.count
    }
    // JSON array of one string is `["..."]`, so subtract 4 bytes for `[`, `"`, `"`, `]`.
    return max(0, data.count - 4)
}

private func truncateToCap(_ text: String, maxBytes: Int = bodyMaxBytes) -> (text: String, bodyBytes: Int, truncated: Bool) {
    let rawBytes = text.utf8.count
    if rawBytes <= maxBytes && jsonEncodedPayloadBytes(text) <= maxBytes {
        return (text, rawBytes, false)
    }
    var out = ""
    out.reserveCapacity(min(text.count, maxBytes))
    var usedDecoded = 0
    var usedEncoded = 0
    for scalar in text.unicodeScalars {
        let piece = String(scalar)
        let dBytes = piece.utf8.count
        let eBytes = jsonEncodedPayloadBytes(piece)
        if usedDecoded + dBytes > maxBytes || usedEncoded + eBytes > maxBytes {
            break
        }
        out.append(piece)
        usedDecoded += dBytes
        usedEncoded += eBytes
    }
    return (out, usedDecoded, true)
}

private func trimmedNonEmpty(_ raw: Any?, maxCodePoints: Int) -> String? {
    guard let s = raw as? String else { return nil }
    let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !t.isEmpty else { return nil }
    let scalars = Array(t.unicodeScalars.prefix(maxCodePoints))
    return String(String.UnicodeScalarView(scalars))
}

private func boundedString(_ raw: String, maxCodePoints: Int) -> String {
    let scalars = Array(raw.unicodeScalars.prefix(maxCodePoints))
    return String(String.UnicodeScalarView(scalars))
}

private func sha256Hex(_ value: [String: Any]) -> String {
    guard let data = try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys]) else {
        return ""
    }
    return SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
}

// MARK: - Non-Prompting Status & TCC Checks

private func isScreenLocked() -> Bool {
    guard let dict = CGSessionCopyCurrentDictionary() as? [String: Any] else {
        return false
    }
    if let locked = dict["CGSSessionScreenIsLocked"] as? Bool {
        return locked
    }
    if let num = dict["CGSSessionScreenIsLocked"] as? NSNumber {
        return num.boolValue
    }
    return false
}

private func isAppRunning(_ bundleId: String) -> Bool {
    NSWorkspace.shared.runningApplications.contains { app in
        app.bundleIdentifier == bundleId && !app.isTerminated
    }
}

private func eventKitState(for entityType: EKEntityType) -> String {
    switch EKEventStore.authorizationStatus(for: entityType) {
    case .fullAccess:
        return "ready"
    case .restricted:
        return "restricted"
    default:
        return "needs_permission"
    }
}

private func contactsState() -> String {
    switch CNContactStore.authorizationStatus(for: .contacts) {
    case .authorized:
        return "ready"
    case .restricted:
        return "restricted"
    default:
        return "needs_permission"
    }
}

private func automationState(bundleId: String, askUserIfNeeded: Bool) -> String {
    if !isAppRunning(bundleId) && !askUserIfNeeded {
        return "app_not_running"
    }
    var targetDesc = AEDesc()
    let data = Data(bundleId.utf8)
    let createErr = data.withUnsafeBytes { ptr -> OSStatus in
        guard let base = ptr.baseAddress else { return OSStatus(paramErr) }
        return OSStatus(AECreateDesc(DescType(typeApplicationBundleID), base, data.count, &targetDesc))
    }
    guard createErr == noErr else {
        return "needs_permission"
    }
    defer { AEDisposeDesc(&targetDesc) }
    let status = AEDeterminePermissionToAutomateTarget(
        &targetDesc,
        AEEventClass(typeWildCard),
        AEEventID(typeWildCard),
        askUserIfNeeded
    )
    switch status {
    case noErr:
        return isAppRunning(bundleId) ? "ready" : "app_not_running"
    case OSStatus(procNotFound):
        return "app_not_running"
    case OSStatus(errAEEventNotPermitted):
        return "needs_permission"
    default:
        return "needs_permission"
    }
}

private func collectStatus() -> [String: Any] {
    [
        "calendar": eventKitState(for: .event),
        "reminders": eventKitState(for: .reminder),
        "contacts": contactsState(),
        "notes": automationState(bundleId: notesBundleId, askUserIfNeeded: false),
        "mail": automationState(bundleId: mailBundleId, askUserIfNeeded: false),
        "mac_awake": true,
        "screen_locked": isScreenLocked()
    ]
}

// MARK: - EventKit Helpers (Calendar & Reminders)

private func ekCalendarTypeString(_ type: EKCalendarType) -> String {
    switch type {
    case .local: return "local"
    case .calDAV: return "caldav"
    case .exchange: return "exchange"
    case .subscription: return "subscription"
    case .birthday: return "birthday"
    @unknown default: return "caldav"
    }
}

private func calendarSummary(_ cal: EKCalendar, defaultId: String?) -> [String: Any] {
    let typeStr = ekCalendarTypeString(cal.type)
    let subscribed = cal.isSubscribed
    let verifiedPersonal = (cal.type == .local && !subscribed)
    let name = trimmedNonEmpty(cal.title, maxCodePoints: 200) ?? "Calendar"
    return [
        "id": boundedString(cal.calendarIdentifier, maxCodePoints: 255),
        "name": name,
        "type": typeStr,
        "subscribed": subscribed,
        "writable": cal.allowsContentModifications,
        "is_default": cal.calendarIdentifier == defaultId,
        "verified_personal": verifiedPersonal
    ]
}

private func eventRevision(_ event: EKEvent) -> String {
    let payload: [String: Any] = [
        "id": event.eventIdentifier ?? "",
        "calendar_id": event.calendar?.calendarIdentifier ?? "",
        "title": event.title ?? "",
        "start": formatISO(event.startDate),
        "end": formatISO(event.endDate),
        "all_day": event.isAllDay,
        "location": event.location ?? "",
        "notes": event.notes ?? ""
    ]
    return sha256Hex(payload)
}

private func handleCalendarList() {
    guard EKEventStore.authorizationStatus(for: .event) == .fullAccess else {
        fail("permission_denied")
        return
    }
    let store = EKEventStore()
    let defaultId = store.defaultCalendarForNewEvents?.calendarIdentifier
    let rows = store.calendars(for: .event).prefix(100).map { calendarSummary($0, defaultId: defaultId) }
    emit(["ok": true, "result": ["calendars": rows]])
}

private func handleCalendarEvents(_ args: [String: Any]) {
    guard EKEventStore.authorizationStatus(for: .event) == .fullAccess else {
        fail("permission_denied")
        return
    }
    guard let start = parseStrictInstant(args["start"]),
          let end = parseStrictInstant(args["end"]) else {
        fail("invalid_request")
        return
    }
    let span = end.timeIntervalSince(start)
    guard span > 0 && span <= maxCalendarSpanSeconds else {
        fail("invalid_request")
        return
    }
    let limit = max(1, min(50, (args["limit"] as? Int) ?? 50))
    let store = EKEventStore()
    var calendars: [EKCalendar]? = nil
    if let calId = args["calendar_id"] as? String {
        guard let cal = store.calendar(withIdentifier: calId) else {
            fail("stale_revision")
            return
        }
        calendars = [cal]
    }
    let predicate = store.predicateForEvents(withStart: start, end: end, calendars: calendars)
    let matched = store.events(matching: predicate).sorted { $0.startDate < $1.startDate }
    let more = matched.count > limit
    // Strictly omit attendees/invitees/organizer!
    let rows: [[String: Any]] = matched.prefix(limit).compactMap { ev in
        guard let evId = ev.eventIdentifier, !evId.isEmpty,
              let cal = ev.calendar else { return nil }
        var row: [String: Any] = [
            "id": boundedString(evId, maxCodePoints: 255),
            "title": boundedString(ev.title ?? "", maxCodePoints: 200),
            "start": formatISO(ev.startDate),
            "end": formatISO(ev.endDate),
            "all_day": ev.isAllDay,
            "calendar": trimmedNonEmpty(cal.title, maxCodePoints: 200) ?? "Calendar",
            "calendar_id": boundedString(cal.calendarIdentifier, maxCodePoints: 255)
        ]
        if let loc = trimmedNonEmpty(ev.location, maxCodePoints: 200) {
            row["location"] = loc
        }
        if let notes = trimmedNonEmpty(ev.notes, maxCodePoints: 500) {
            row["notes"] = notes
        }
        return row
    }
    emit(["ok": true, "result": ["events": rows, "more": more]])
}

private func handleCalendarCreate(_ args: [String: Any], confirmed: Bool) {
    guard EKEventStore.authorizationStatus(for: .event) == .fullAccess else {
        fail("permission_denied")
        return
    }
    guard let title = trimmedNonEmpty(args["title"], maxCodePoints: 200),
          let start = parseStrictInstant(args["start"]),
          let end = parseStrictInstant(args["end"]) else {
        fail("invalid_request")
        return
    }
    let span = end.timeIntervalSince(start)
    guard span >= 0 && span <= maxCalendarSpanSeconds else {
        fail("invalid_request")
        return
    }
    let store = EKEventStore()
    let calendar: EKCalendar?
    if let calId = args["calendar_id"] as? String {
        calendar = store.calendar(withIdentifier: calId)
    } else {
        calendar = store.defaultCalendarForNewEvents
    }
    guard let targetCal = calendar, targetCal.allowsContentModifications else {
        fail("stale_revision")
        return
    }
    let verifiedPersonal = (targetCal.type == .local && !targetCal.isSubscribed)
    if !verifiedPersonal && !confirmed {
        fail("internal_error")
        return
    }
    let allDay = (args["all_day"] as? Bool) ?? false
    let location = trimmedNonEmpty(args["location"], maxCodePoints: 200)
    let notes = trimmedNonEmpty(args["notes"], maxCodePoints: 2000)

    let event = EKEvent(eventStore: store)
    event.calendar = targetCal
    event.title = title
    event.startDate = start
    event.endDate = end
    event.isAllDay = allDay
    if let location { event.location = location }
    if let notes { event.notes = notes }

    do {
        try store.save(event, span: .thisEvent, commit: true)
    } catch {
        fail("dispatched_write_uncertain", notSaved: false)
        return
    }
    guard let savedId = event.eventIdentifier, !savedId.isEmpty else {
        fail("dispatched_write_uncertain", notSaved: false)
        return
    }
    var saved: [String: Any] = [
        "title": title,
        "start": formatISO(start),
        "end": formatISO(end),
        "all_day": allDay
    ]
    if let location { saved["location"] = location }
    if let notes { saved["notes"] = notes }

    emit([
        "ok": true,
        "result": [
            "id": boundedString(savedId, maxCodePoints: 255),
            "saved": saved,
            "destination": [
                "name": trimmedNonEmpty(targetCal.title, maxCodePoints: 200) ?? "Calendar",
                "verified_personal": verifiedPersonal
            ],
            "confirmed": confirmed
        ]
    ])
}

private func handleCalendarUpdate(_ args: [String: Any], confirmed: Bool, expectedRevision: String?) {
    guard confirmed else {
        fail("internal_error")
        return
    }
    guard EKEventStore.authorizationStatus(for: .event) == .fullAccess else {
        fail("permission_denied")
        return
    }
    guard let id = args["id"] as? String, !id.isEmpty else {
        fail("invalid_request")
        return
    }
    let store = EKEventStore()
    guard let event = store.event(withIdentifier: id),
          let cal = event.calendar,
          cal.allowsContentModifications else {
        fail("stale_revision")
        return
    }
    if let expectedRevision, !expectedRevision.isEmpty, eventRevision(event) != expectedRevision {
        fail("stale_revision")
        return
    }
    let nextStart = args["start"] != nil ? parseStrictInstant(args["start"]) : event.startDate
    let nextEnd = args["end"] != nil ? parseStrictInstant(args["end"]) : event.endDate
    guard let resolvedStart = nextStart, let resolvedEnd = nextEnd else {
        fail("invalid_request")
        return
    }
    let span = resolvedEnd.timeIntervalSince(resolvedStart)
    guard span >= 0 && span <= maxCalendarSpanSeconds else {
        fail("invalid_request")
        return
    }
    if let rawTitle = args["title"] {
        guard let t = trimmedNonEmpty(rawTitle, maxCodePoints: 200) else {
            fail("invalid_request")
            return
        }
        event.title = t
    }
    event.startDate = resolvedStart
    event.endDate = resolvedEnd
    if let allDay = args["all_day"] as? Bool {
        event.isAllDay = allDay
    }
    if let rawLoc = args["location"] {
        guard let loc = trimmedNonEmpty(rawLoc, maxCodePoints: 200) else {
            fail("invalid_request")
            return
        }
        event.location = loc
    }
    if let rawNotes = args["notes"] {
        guard let n = trimmedNonEmpty(rawNotes, maxCodePoints: 2000) else {
            fail("invalid_request")
            return
        }
        event.notes = n
    }

    do {
        try store.save(event, span: .thisEvent, commit: true)
    } catch {
        fail("dispatched_write_uncertain", notSaved: false)
        return
    }

    let verifiedPersonal = (cal.type == .local && !cal.isSubscribed)
    var updated: [String: Any] = [
        "title": trimmedNonEmpty(event.title, maxCodePoints: 200) ?? "Event",
        "start": formatISO(event.startDate),
        "end": formatISO(event.endDate),
        "all_day": event.isAllDay
    ]
    if let loc = trimmedNonEmpty(event.location, maxCodePoints: 200) {
        updated["location"] = loc
    }
    if let notes = trimmedNonEmpty(event.notes, maxCodePoints: 2000) {
        updated["notes"] = notes
    }

    emit([
        "ok": true,
        "result": [
            "id": boundedString(event.eventIdentifier ?? id, maxCodePoints: 255),
            "updated": updated,
            "destination": [
                "name": trimmedNonEmpty(cal.title, maxCodePoints: 200) ?? "Calendar",
                "verified_personal": verifiedPersonal
            ],
            "confirmed": true
        ]
    ])
}

private func handleRemindersLists() {
    guard EKEventStore.authorizationStatus(for: .reminder) == .fullAccess else {
        fail("permission_denied")
        return
    }
    let store = EKEventStore()
    let defaultId = store.defaultCalendarForNewReminders()?.calendarIdentifier
    let rows = store.calendars(for: .reminder).prefix(100).map { calendarSummary($0, defaultId: defaultId) }
    emit(["ok": true, "result": ["lists": rows]])
}

private func formatReminderDue(_ components: DateComponents?) -> String? {
    guard let comps = components,
          let year = comps.year, let month = comps.month, let day = comps.day else {
        return nil
    }
    if comps.hour != nil || comps.minute != nil,
       let date = Calendar(identifier: .gregorian).date(from: comps) {
        return formatISO(date)
    }
    return String(format: "%04d-%02d-%02d", year, month, day)
}

private func handleRemindersList(_ args: [String: Any]) async {
    guard EKEventStore.authorizationStatus(for: .reminder) == .fullAccess else {
        fail("permission_denied")
        return
    }
    guard let scope = args["scope"] as? String, (scope == "open" || scope == "due") else {
        fail("invalid_request")
        return
    }
    let days = max(1, min(30, (args["days"] as? Int) ?? 7))
    let limit = max(1, min(50, (args["limit"] as? Int) ?? 50))
    let store = EKEventStore()
    var calendars: [EKCalendar]? = nil
    if let listId = args["list_id"] as? String {
        guard let cal = store.calendar(withIdentifier: listId) else {
            fail("stale_revision")
            return
        }
        calendars = [cal]
    }
    let now = Date()
    let predicate: NSPredicate
    if scope == "due" {
        let end = now.addingTimeInterval(TimeInterval(days) * 86_400.0)
        predicate = store.predicateForIncompleteReminders(withDueDateStarting: nil, ending: end, calendars: calendars)
    } else {
        predicate = store.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: calendars)
    }

    let reminders: [EKReminder] = await withCheckedContinuation { continuation in
        store.fetchReminders(matching: predicate) { fetched in
            continuation.resume(returning: fetched ?? [])
        }
    }
    let more = reminders.count > limit
    let rows: [[String: Any]] = reminders.prefix(limit).compactMap { rem in
        guard let cal = rem.calendar else { return nil }
        var row: [String: Any] = [
            "id": boundedString(rem.calendarItemIdentifier, maxCodePoints: 255),
            "title": boundedString(rem.title ?? "", maxCodePoints: 200),
            "list": trimmedNonEmpty(cal.title, maxCodePoints: 200) ?? "Reminders",
            "list_id": boundedString(cal.calendarIdentifier, maxCodePoints: 255)
        ]
        if let dueStr = formatReminderDue(rem.dueDateComponents) {
            row["due"] = dueStr
        }
        if let notes = trimmedNonEmpty(rem.notes, maxCodePoints: 500) {
            row["notes"] = notes
        }
        return row
    }
    emit(["ok": true, "result": ["reminders": rows, "more": more]])
}

private func handleRemindersCreate(_ args: [String: Any], confirmed: Bool) {
    guard EKEventStore.authorizationStatus(for: .reminder) == .fullAccess else {
        fail("permission_denied")
        return
    }
    guard let title = trimmedNonEmpty(args["title"], maxCodePoints: 200) else {
        fail("invalid_request")
        return
    }
    let store = EKEventStore()
    let list: EKCalendar?
    if let listId = args["list_id"] as? String {
        list = store.calendar(withIdentifier: listId)
    } else {
        list = store.defaultCalendarForNewReminders()
    }
    guard let targetList = list, targetList.allowsContentModifications else {
        fail("stale_revision")
        return
    }
    let verifiedPersonal = (targetList.type == .local && !targetList.isSubscribed)
    if !verifiedPersonal && !confirmed {
        fail("internal_error")
        return
    }

    let reminder = EKReminder(eventStore: store)
    reminder.calendar = targetList
    reminder.title = title

    let dueStr = args["due"] as? String
    if let dueStr {
        guard let comps = parseDueComponents(dueStr) else {
            fail("invalid_request")
            return
        }
        reminder.dueDateComponents = comps
    }
    let notes = trimmedNonEmpty(args["notes"], maxCodePoints: 2000)
    if let notes {
        reminder.notes = notes
    }
    let repeatStr = args["repeat"] as? String
    if let repeatStr {
        let freq: EKRecurrenceFrequency
        switch repeatStr {
        case "daily": freq = .daily
        case "weekly": freq = .weekly
        case "monthly": freq = .monthly
        case "yearly": freq = .yearly
        default:
            fail("invalid_request")
            return
        }
        reminder.addRecurrenceRule(EKRecurrenceRule(recurrenceWith: freq, interval: 1, end: nil))
    }

    do {
        try store.save(reminder, commit: true)
    } catch {
        fail("dispatched_write_uncertain", notSaved: false)
        return
    }

    var saved: [String: Any] = ["title": title]
    if let dueStr { saved["due"] = dueStr }
    if let notes { saved["notes"] = notes }
    if let repeatStr { saved["repeat"] = repeatStr }

    emit([
        "ok": true,
        "result": [
            "id": boundedString(reminder.calendarItemIdentifier, maxCodePoints: 255),
            "saved": saved,
            "destination": [
                "name": trimmedNonEmpty(targetList.title, maxCodePoints: 200) ?? "Reminders",
                "verified_personal": verifiedPersonal
            ],
            "confirmed": confirmed
        ]
    ])
}

private func handleRemindersComplete(_ args: [String: Any], confirmed: Bool) {
    guard EKEventStore.authorizationStatus(for: .reminder) == .fullAccess else {
        fail("permission_denied")
        return
    }
    guard let id = args["id"] as? String, !id.isEmpty else {
        fail("invalid_request")
        return
    }
    let store = EKEventStore()
    guard let item = store.calendarItem(withIdentifier: id) as? EKReminder,
          let list = item.calendar,
          list.allowsContentModifications else {
        fail("stale_revision")
        return
    }
    if item.isCompleted {
        fail("stale_revision")
        return
    }
    let verifiedPersonal = (list.type == .local && !list.isSubscribed)
    if !verifiedPersonal && !confirmed {
        fail("internal_error")
        return
    }
    item.isCompleted = true
    item.completionDate = Date()
    do {
        try store.save(item, commit: true)
    } catch {
        fail("dispatched_write_uncertain", notSaved: false)
        return
    }
    emit([
        "ok": true,
        "result": [
            "id": boundedString(item.calendarItemIdentifier, maxCodePoints: 255),
            "title": boundedString(item.title ?? "", maxCodePoints: 200),
            "destination": [
                "name": trimmedNonEmpty(list.title, maxCodePoints: 200) ?? "Reminders",
                "verified_personal": verifiedPersonal
            ],
            "confirmed": confirmed
        ]
    ])
}

// MARK: - Contacts (CNContactStore — Closed Projection ONLY)

private func handleContactsSearch(_ args: [String: Any]) {
    guard CNContactStore.authorizationStatus(for: .contacts) == .authorized else {
        fail("permission_denied")
        return
    }
    guard let query = trimmedNonEmpty(args["query"], maxCodePoints: 80), query.count >= 2 else {
        fail("invalid_request")
        return
    }
    let limit = max(1, min(10, (args["limit"] as? Int) ?? 10))
    let store = CNContactStore()
    // STRICTLY request ONLY allowed projection keys — NEVER note, birthday, postalAddresses, imageData, thumbnailImageData!
    let keys: [CNKeyDescriptor] = [
        CNContactGivenNameKey as CNKeyDescriptor,
        CNContactFamilyNameKey as CNKeyDescriptor,
        CNContactMiddleNameKey as CNKeyDescriptor,
        CNContactOrganizationNameKey as CNKeyDescriptor,
        CNContactPhoneNumbersKey as CNKeyDescriptor,
        CNContactEmailAddressesKey as CNKeyDescriptor,
        CNContactFormatter.descriptorForRequiredKeys(for: .fullName)
    ]
    let request = CNContactFetchRequest(keysToFetch: keys)
    let lowered = query.lowercased()
    var matches: [[String: Any]] = []
    var more = false

    do {
        try store.enumerateContacts(with: request) { contact, stop in
            let fullName = (CNContactFormatter.string(from: contact, style: .fullName) ?? "")
                .trimmingCharacters(in: .whitespacesAndNewlines)
            let org = contact.organizationName.trimmingCharacters(in: .whitespacesAndNewlines)
            let displayName = !fullName.isEmpty ? fullName : org
            guard !displayName.isEmpty else { return }

            let phoneStrings = contact.phoneNumbers.map { $0.value.stringValue }
            let emailStrings = contact.emailAddresses.map { String($0.value) }
            let hit = displayName.lowercased().contains(lowered)
                || org.lowercased().contains(lowered)
                || phoneStrings.contains(where: { $0.lowercased().contains(lowered) })
                || emailStrings.contains(where: { $0.lowercased().contains(lowered) })
            guard hit else { return }

            if matches.count >= limit {
                more = true
                stop.pointee = true
                return
            }

            let phones: [[String: Any]] = contact.phoneNumbers.prefix(2).compactMap { entry in
                guard let val = trimmedNonEmpty(entry.value.stringValue, maxCodePoints: 254) else { return nil }
                var obj: [String: Any] = ["value": val]
                if let rawLabel = entry.label {
                    let localized = CNLabeledValue<NSString>.localizedString(forLabel: rawLabel)
                    if let label = trimmedNonEmpty(localized, maxCodePoints: 64) {
                        obj["label"] = label
                    }
                }
                return obj
            }

            let emails: [[String: Any]] = contact.emailAddresses.prefix(2).compactMap { entry in
                guard let val = trimmedNonEmpty(String(entry.value), maxCodePoints: 254) else { return nil }
                var obj: [String: Any] = ["value": val]
                if let rawLabel = entry.label {
                    let localized = CNLabeledValue<NSString>.localizedString(forLabel: rawLabel)
                    if let label = trimmedNonEmpty(localized, maxCodePoints: 64) {
                        obj["label"] = label
                    }
                }
                return obj
            }

            var row: [String: Any] = [
                "name": boundedString(displayName, maxCodePoints: 200),
                "phones": phones,
                "emails": emails
            ]
            if !org.isEmpty {
                row["organization"] = boundedString(org, maxCodePoints: 200)
            }
            matches.append(row)
        }
    } catch {
        fail("internal_error")
        return
    }

    emit(["ok": true, "result": ["contacts": matches, "more": more]])
}

// MARK: - Compile-Time-Pinned JXA Templates (Notes & Mail)
// Zero string interpolation of untrusted arguments! All parameters travel via `ATUM_APPLE_ARGS_JSON`.

private let jxaTemplates: [String: String] = [
    "notes.folders": #"""
ObjC.import('Foundation');
const args = JSON.parse(ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('ATUM_APPLE_ARGS_JSON')) || '{}');
const Notes = Application('Notes');
const out = [];
const accounts = Notes.accounts();
for (let a = 0; a < accounts.length && out.length < 100; a++) {
  const acc = accounts[a];
  const accName = String(acc.name() || 'Notes').slice(0, 200);
  let defId = '';
  try { defId = String(acc.defaultFolder().id() || ''); } catch (e) {}
  const folders = acc.folders();
  for (let f = 0; f < folders.length && out.length < 100; f++) {
    const folder = folders[f];
    const id = String(folder.id() || '').replace(/\s+/g, '_').slice(0, 255);
    const name = String(folder.name() || 'Notes').slice(0, 200);
    let count = 0;
    try { count = Number(folder.notes().length) || 0; } catch (e) {}
    if (id) {
      out.push({ id, name, account: accName, is_default: id === defId, note_count: count });
    }
  }
}
JSON.stringify({ ok: true, result: { folders: out } });
"""#,
    "notes.search": #"""
ObjC.import('Foundation');
const args = JSON.parse(ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('ATUM_APPLE_ARGS_JSON')) || '{}');
const query = String(args.query || '').toLowerCase();
const folderFilter = typeof args.folder_id === 'string' ? args.folder_id : null;
const limit = Math.max(1, Math.min(25, Number(args.limit) || 25));
const Notes = Application('Notes');
const matches = [];
let more = false;
const folders = Notes.folders();
for (let f = 0; f < folders.length; f++) {
  const folder = folders[f];
  const fId = String(folder.id() || '').replace(/\s+/g, '_').slice(0, 255);
  if (folderFilter && fId !== folderFilter) continue;
  const fName = String(folder.name() || 'Notes').slice(0, 200);
  const notes = folder.notes();
  for (let n = 0; n < notes.length; n++) {
    const note = notes[n];
    let locked = false;
    try { locked = Boolean(note.passwordProtected()); } catch (e) { locked = true; }
    if (locked) continue;
    const title = String(note.name() || '');
    const plain = String(note.plaintext() || '');
    if (title.toLowerCase().indexOf(query) === -1 && plain.toLowerCase().indexOf(query) === -1) continue;
    if (matches.length >= limit) { more = true; break; }
    const id = String(note.id() || '').replace(/\s+/g, '_').slice(0, 255);
    const mod = note.modificationDate();
    const updatedAt = mod ? new Date(mod).toISOString() : new Date().toISOString();
    const snippet = plain.replace(/\s+/g, ' ').trim().slice(0, 300);
    const row = { id, title: title.slice(0, 200), folder: fName, folder_id: fId, updated_at: updatedAt, locked: false };
    if (snippet) row.snippet = snippet;
    matches.push(row);
  }
  if (more) break;
}
JSON.stringify({ ok: true, result: { notes: matches, more } });
"""#,
    "notes.read": #"""
ObjC.import('Foundation');
const args = JSON.parse(ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('ATUM_APPLE_ARGS_JSON')) || '{}');
const targetId = String(args.id || '');
const format = args.format === 'markdown' ? 'markdown' : 'plain';
const Notes = Application('Notes');
const folders = Notes.folders();
let found = null;
for (let f = 0; f < folders.length && !found; f++) {
  const folder = folders[f];
  const fId = String(folder.id() || '').replace(/\s+/g, '_').slice(0, 255);
  const fName = String(folder.name() || 'Notes').slice(0, 200);
  const notes = folder.notes();
  for (let n = 0; n < notes.length; n++) {
    const note = notes[n];
    const id = String(note.id() || '').replace(/\s+/g, '_').slice(0, 255);
    if (id !== targetId) continue;
    let locked = false;
    try { locked = Boolean(note.passwordProtected()); } catch (e) { locked = true; }
    if (locked) { found = { ok: false, error: 'locked_note', not_saved: true }; break; }
    const title = String(note.name() || '').slice(0, 200);
    const body = String(note.plaintext() || '');
    const mod = note.modificationDate();
    const updatedAt = mod ? new Date(mod).toISOString() : new Date().toISOString();
    found = {
      ok: true,
      result: { id, title, folder: fName, folder_id: fId, updated_at: updatedAt, format, body, locked: false }
    };
    break;
  }
}
JSON.stringify(found || { ok: false, error: 'stale_revision', not_saved: true });
"""#,
    "notes.prepare_create": #"""
ObjC.import('Foundation');
const args = JSON.parse(ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('ATUM_APPLE_ARGS_JSON')) || '{}');
const folderId = typeof args.folder_id === 'string' ? args.folder_id : null;
const Notes = Application('Notes');
let folder = null;
let isDefault = false;
const accounts = Notes.accounts();
for (let a = 0; a < accounts.length && !folder; a++) {
  const acc = accounts[a];
  let def = null;
  try { def = acc.defaultFolder(); } catch (e) {}
  const defId = def ? String(def.id() || '').replace(/\s+/g, '_') : '';
  if (!folderId && def) { folder = def; isDefault = true; break; }
  const folders = acc.folders();
  for (let f = 0; f < folders.length; f++) {
    const cand = folders[f];
    const cid = String(cand.id() || '').replace(/\s+/g, '_');
    if (cid === folderId) { folder = cand; isDefault = (cid === defId); break; }
  }
}
if (!folder) {
  JSON.stringify({ ok: false, error: 'stale_revision', not_saved: true });
} else {
  JSON.stringify({
    ok: true,
    destination_class: isDefault ? 'default_notes_folder' : 'non_default_notes_folder',
    destination_name: String(folder.name() || 'Notes').slice(0, 200),
    target_id: String(folder.id() || '').replace(/\s+/g, '_').slice(0, 255)
  });
}
"""#,
    "notes.create": #"""
ObjC.import('Foundation');
const args = JSON.parse(ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('ATUM_APPLE_ARGS_JSON')) || '{}');
const folderId = typeof args.folder_id === 'string' ? args.folder_id : null;
const title = String(args.title || '');
const body = String(args.body || '');
const confirmed = Boolean(args.__confirmed);
const Notes = Application('Notes');
let folder = null;
let isDefault = false;
const accounts = Notes.accounts();
for (let a = 0; a < accounts.length && !folder; a++) {
  const acc = accounts[a];
  let def = null;
  try { def = acc.defaultFolder(); } catch (e) {}
  const defId = def ? String(def.id() || '').replace(/\s+/g, '_') : '';
  if (!folderId && def) { folder = def; isDefault = true; break; }
  const folders = acc.folders();
  for (let f = 0; f < folders.length; f++) {
    const cand = folders[f];
    const cid = String(cand.id() || '').replace(/\s+/g, '_');
    if (cid === folderId) { folder = cand; isDefault = (cid === defId); break; }
  }
}
if (!folder) {
  JSON.stringify({ ok: false, error: 'stale_revision', not_saved: true });
} else if (!isDefault && !confirmed) {
  JSON.stringify({ ok: false, error: 'internal_error', not_saved: true });
} else {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
  const html = '<h1>' + esc(title) + '</h1><div>' + esc(body) + '</div>';
  const note = Notes.Note({ body: html });
  folder.notes.push(note);
  const id = String(note.id() || '').replace(/\s+/g, '_').slice(0, 255);
  const fId = String(folder.id() || '').replace(/\s+/g, '_').slice(0, 255);
  const fName = String(folder.name() || 'Notes').slice(0, 200);
  JSON.stringify({
    ok: true,
    result: {
      id,
      saved: { title, body_bytes: Number(args.__body_bytes) || 0 },
      destination: { id: fId, name: fName, is_default_folder: isDefault },
      confirmed
    }
  });
}
"""#,
    "notes.prepare_append": #"""
ObjC.import('Foundation');
const args = JSON.parse(ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('ATUM_APPLE_ARGS_JSON')) || '{}');
const targetId = String(args.id || '');
const Notes = Application('Notes');
let out = null;
const accounts = Notes.accounts();
for (let a = 0; a < accounts.length && !out; a++) {
  const acc = accounts[a];
  let defId = '';
  try { defId = String(acc.defaultFolder().id() || '').replace(/\s+/g, '_'); } catch (e) {}
  const folders = acc.folders();
  for (let f = 0; f < folders.length && !out; f++) {
    const folder = folders[f];
    const fId = String(folder.id() || '').replace(/\s+/g, '_');
    const isDefault = fId === defId;
    const notes = folder.notes();
    for (let n = 0; n < notes.length; n++) {
      const note = notes[n];
      const id = String(note.id() || '').replace(/\s+/g, '_');
      if (id !== targetId) continue;
      let locked = false;
      try { locked = Boolean(note.passwordProtected()); } catch (e) { locked = true; }
      if (locked) { out = { ok: false, error: 'locked_note', not_saved: true }; break; }
      out = {
        ok: true,
        destination_class: isDefault ? 'default_notes_folder' : 'non_default_notes_folder',
        destination_name: String(folder.name() || 'Notes').slice(0, 200),
        target_id: id.slice(0, 255),
        title: String(note.name() || '').slice(0, 200)
      };
      break;
    }
  }
}
JSON.stringify(out || { ok: false, error: 'stale_revision', not_saved: true });
"""#,
    "notes.append": #"""
ObjC.import('Foundation');
const args = JSON.parse(ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('ATUM_APPLE_ARGS_JSON')) || '{}');
const targetId = String(args.id || '');
const appendText = String(args.text || '');
const confirmed = Boolean(args.__confirmed);
const Notes = Application('Notes');
let out = null;
const accounts = Notes.accounts();
for (let a = 0; a < accounts.length && !out; a++) {
  const acc = accounts[a];
  let defId = '';
  try { defId = String(acc.defaultFolder().id() || '').replace(/\s+/g, '_'); } catch (e) {}
  const folders = acc.folders();
  for (let f = 0; f < folders.length && !out; f++) {
    const folder = folders[f];
    const fId = String(folder.id() || '').replace(/\s+/g, '_').slice(0, 255);
    const fName = String(folder.name() || 'Notes').slice(0, 200);
    const isDefault = fId === defId;
    const notes = folder.notes();
    for (let n = 0; n < notes.length; n++) {
      const note = notes[n];
      const id = String(note.id() || '').replace(/\s+/g, '_').slice(0, 255);
      if (id !== targetId) continue;
      let locked = false;
      try { locked = Boolean(note.passwordProtected()); } catch (e) { locked = true; }
      if (locked) { out = { ok: false, error: 'locked_note', not_saved: true }; break; }
      if (!isDefault && !confirmed) { out = { ok: false, error: 'internal_error', not_saved: true }; break; }
      const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
      note.body = String(note.body() || '') + '<div>' + esc(appendText) + '</div>';
      out = {
        ok: true,
        result: {
          id,
          title: String(note.name() || '').slice(0, 200),
          appended_bytes: Number(args.__appended_bytes) || 1,
          destination: { id: fId, name: fName, is_default_folder: isDefault },
          confirmed
        }
      };
      break;
    }
  }
}
JSON.stringify(out || { ok: false, error: 'stale_revision', not_saved: true });
"""#,
    "mail.accounts": #"""
ObjC.import('Foundation');
const Mail = Application('Mail');
const out = [];
const accounts = Mail.accounts();
for (let i = 0; i < accounts.length && out.length < 100; i++) {
  const acc = accounts[i];
  const id = String(acc.id() || ('ACC-' + i)).replace(/\s+/g, '_').slice(0, 255);
  const name = String(acc.name() || 'Mail').slice(0, 200);
  const mailboxes = [];
  try {
    const mbs = acc.mailboxes();
    for (let m = 0; m < mbs.length && mailboxes.length < 100; m++) {
      const mbName = String(mbs[m].name() || '').trim().slice(0, 200);
      if (mbName) mailboxes.push(mbName);
    }
  } catch (e) {}
  const row = { id, name, mailboxes };
  try {
    const addrs = acc.emailAddresses();
    if (addrs && addrs.length > 0 && typeof addrs[0] === 'string' && addrs[0].includes('@')) {
      row.email = addrs[0].trim().slice(0, 254);
    }
  } catch (e) {}
  out.push(row);
}
JSON.stringify({ ok: true, result: { accounts: out } });
"""#,
    "mail.search": #"""
ObjC.import('Foundation');
const args = JSON.parse(ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('ATUM_APPLE_ARGS_JSON')) || '{}');
const query = typeof args.query === 'string' ? args.query.toLowerCase() : null;
const accountFilter = typeof args.account_id === 'string' ? args.account_id : null;
const mailboxFilter = typeof args.mailbox === 'string' ? args.mailbox.toLowerCase() : null;
const fromFilter = typeof args.from === 'string' ? args.from.toLowerCase() : null;
const unreadOnly = args.unread_only === true;
const sinceMs = typeof args.since === 'string' ? Date.parse(args.since) : null;
const limit = Math.max(1, Math.min(25, Number(args.limit) || 25));
const Mail = Application('Mail');
const results = [];
let more = false;
const accounts = Mail.accounts();
for (let a = 0; a < accounts.length && !more; a++) {
  const acc = accounts[a];
  const accId = String(acc.id() || ('ACC-' + a)).replace(/\s+/g, '_').slice(0, 255);
  if (accountFilter && accId !== accountFilter) continue;
  const mbs = acc.mailboxes();
  for (let m = 0; m < mbs.length && !more; m++) {
    const mb = mbs[m];
    const mbName = String(mb.name() || 'Inbox').slice(0, 200);
    if (mailboxFilter && mbName.toLowerCase() !== mailboxFilter) continue;
    const msgs = mb.messages();
    for (let k = 0; k < msgs.length; k++) {
      const msg = msgs[k];
      const readStatus = Boolean(msg.readStatus());
      if (unreadOnly && readStatus) continue;
      const subj = String(msg.subject() || '');
      const senderStr = String(msg.sender() || 'unknown');
      if (fromFilter && senderStr.toLowerCase().indexOf(fromFilter) === -1) continue;
      const rec = msg.dateReceived();
      const recDate = rec ? new Date(rec) : new Date();
      if (sinceMs !== null && Number.isFinite(sinceMs) && recDate.getTime() < sinceMs) continue;
      if (query && subj.toLowerCase().indexOf(query) === -1 && senderStr.toLowerCase().indexOf(query) === -1) continue;
      if (results.length >= limit) { more = true; break; }
      const msgId = String(msg.id()).replace(/\s+/g, '_').slice(0, 255);
      let hasAtt = false;
      try { hasAtt = msg.mailAttachments().length > 0; } catch (e) {}
      results.push({
        id: msgId,
        account_id: accId,
        mailbox: mbName,
        subject: subj.slice(0, 300),
        from: senderStr.slice(0, 254),
        received_at: recDate.toISOString(),
        unread: !readStatus,
        has_attachments: hasAtt
      });
    }
  }
}
JSON.stringify({ ok: true, result: { messages: results, more } });
"""#,
    "mail.read": #"""
ObjC.import('Foundation');
const args = JSON.parse(ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('ATUM_APPLE_ARGS_JSON')) || '{}');
const targetId = String(args.id || '');
const Mail = Application('Mail');
let found = null;
const accounts = Mail.accounts();
for (let a = 0; a < accounts.length && !found; a++) {
  const acc = accounts[a];
  const accId = String(acc.id() || ('ACC-' + a)).replace(/\s+/g, '_').slice(0, 255);
  const mbs = acc.mailboxes();
  for (let m = 0; m < mbs.length && !found; m++) {
    const mb = mbs[m];
    const mbName = String(mb.name() || 'Inbox').slice(0, 200);
    const msgs = mb.messages();
    for (let k = 0; k < msgs.length; k++) {
      const msg = msgs[k];
      const msgId = String(msg.id()).replace(/\s+/g, '_').slice(0, 255);
      if (msgId !== targetId) continue;
      const toList = [];
      try {
        const rs = msg.toRecipients();
        for (let r = 0; r < rs.length && toList.length < 20; r++) {
          const addr = String(rs[r].address() || '').trim().slice(0, 254);
          if (addr) toList.push(addr);
        }
      } catch (e) {}
      const ccList = [];
      try {
        const rs = msg.ccRecipients();
        for (let r = 0; r < rs.length && ccList.length < 20; r++) {
          const addr = String(rs[r].address() || '').trim().slice(0, 254);
          if (addr) ccList.push(addr);
        }
      } catch (e) {}
      const attNames = [];
      try {
        const atts = msg.mailAttachments();
        for (let t = 0; t < atts.length && attNames.length < 50; t++) {
          const nm = String(atts[t].name() || '').trim().slice(0, 255);
          if (nm) attNames.push(nm);
        }
      } catch (e) {}
      const rec = msg.dateReceived();
      const row = {
        id: msgId,
        account_id: accId,
        mailbox: mbName,
        subject: String(msg.subject() || '').slice(0, 300),
        from: String(msg.sender() || 'unknown').slice(0, 254),
        to: toList,
        received_at: (rec ? new Date(rec) : new Date()).toISOString(),
        body: String(msg.content() || ''),
        attachment_names: attNames
      };
      if (ccList.length > 0) row.cc = ccList;
      found = { ok: true, result: row };
      break;
    }
  }
}
JSON.stringify(found || { ok: false, error: 'stale_revision', not_saved: true });
"""#,
    "mail.create_draft": #"""
ObjC.import('Foundation');
const args = JSON.parse(ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('ATUM_APPLE_ARGS_JSON')) || '{}');
const toList = Array.isArray(args.to) ? args.to : [];
const ccList = Array.isArray(args.cc) ? args.cc : [];
const subject = String(args.subject || '');
const body = String(args.body || '');
const confirmed = Boolean(args.__confirmed);
const Mail = Application('Mail');
let accountName = null;
if (typeof args.account_id === 'string') {
  const accounts = Mail.accounts();
  for (let a = 0; a < accounts.length; a++) {
    const accId = String(accounts[a].id() || ('ACC-' + a)).replace(/\s+/g, '_');
    if (accId === args.account_id) { accountName = String(accounts[a].name() || '').slice(0, 200); break; }
  }
}
// Strictly creates a draft ONLY (visible: false, never calls .send() or .delete()).
const msg = Mail.OutgoingMessage({ subject, content: body, visible: false });
Mail.outgoingMessages.push(msg);
for (let i = 0; i < toList.length; i++) {
  msg.toRecipients.push(Mail.ToRecipient({ address: String(toList[i]) }));
}
for (let i = 0; i < ccList.length; i++) {
  msg.ccRecipients.push(Mail.CcRecipient({ address: String(ccList[i]) }));
}
const draftId = 'DRAFT-' + String(msg.id() || Date.now()).replace(/\s+/g, '_').slice(0, 240);
const preview = {
  to: toList,
  subject,
  body,
  body_bytes: Number(args.__body_bytes) || 1,
  sent: false
};
if (ccList.length > 0) preview.cc = ccList;
if (accountName) preview.account = accountName;
JSON.stringify({ ok: true, result: { id: draftId, preview, confirmed } });
"""#
]

private func runPinnedJXA(templateKey: String, args: [String: Any], isWrite: Bool) -> [String: Any] {
    guard let script = jxaTemplates[templateKey],
          let argsData = try? JSONSerialization.data(withJSONObject: args, options: [.sortedKeys]),
          let argsString = String(data: argsData, encoding: .utf8) else {
        return ["ok": false, "error": "invalid_request", "not_saved": true]
    }
    let process = Process()
    process.executableURL = URL(fileURLWithPath: "/usr/bin/osascript")
    process.arguments = ["-l", "JavaScript", "-e", script]
    var env = ProcessInfo.processInfo.environment
    env["ATUM_APPLE_ARGS_JSON"] = argsString
    process.environment = env

    let stdoutPipe = Pipe()
    let stderrPipe = Pipe()
    process.standardOutput = stdoutPipe
    process.standardError = stderrPipe

    let done = DispatchSemaphore(value: 0)
    process.terminationHandler = { _ in done.signal() }

    do {
        try process.run()
    } catch {
        return ["ok": false, "error": "app_unavailable", "not_saved": true]
    }

    if done.wait(timeout: .now() + jxaTimeoutSeconds) == .timedOut {
        process.terminate()
        if isWrite {
            return ["ok": false, "error": "timeout", "not_saved": false, "jxa_timeout_after_write": true]
        }
        return ["ok": false, "error": "app_unavailable", "not_saved": true]
    }

    let outData = stdoutPipe.fileHandleForReading.readDataToEndOfFile()
    let errData = stderrPipe.fileHandleForReading.readDataToEndOfFile()
    if process.terminationStatus != 0 {
        let errText = String(data: errData, encoding: .utf8) ?? ""
        if errText.contains("-1743") || errText.contains("Not authorized") {
            return ["ok": false, "error": "automation_denied", "not_saved": true]
        }
        if errText.contains("-600") || errText.contains("Application isn’t running") || errText.contains("Application isn't running") {
            return ["ok": false, "error": "app_unavailable", "not_saved": true]
        }
        return ["ok": false, "error": isWrite ? "dispatched_write_uncertain" : "internal_error", "not_saved": !isWrite]
    }

    guard let raw = String(data: outData, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines),
          let jsonData = raw.data(using: .utf8),
          let parsed = try? JSONSerialization.jsonObject(with: jsonData) as? [String: Any] else {
        return ["ok": false, "error": isWrite ? "dispatched_write_uncertain" : "internal_error", "not_saved": !isWrite]
    }
    return parsed
}

private func handleNotesRead(_ args: [String: Any]) {
    guard isAppRunning(notesBundleId) else { fail("app_unavailable"); return }
    let raw = runPinnedJXA(templateKey: "notes.read", args: args, isWrite: false)
    guard raw["ok"] as? Bool == true, var result = raw["result"] as? [String: Any],
          let body = result["body"] as? String else {
        emit(raw)
        return
    }
    let capped = truncateToCap(body)
    result["body"] = capped.text
    result["body_bytes"] = capped.bodyBytes
    result["truncated"] = capped.truncated
    result["locked"] = false
    emit(["ok": true, "result": result])
}

private func handleMailRead(_ args: [String: Any]) {
    guard isAppRunning(mailBundleId) else { fail("app_unavailable"); return }
    let raw = runPinnedJXA(templateKey: "mail.read", args: args, isWrite: false)
    guard raw["ok"] as? Bool == true, var result = raw["result"] as? [String: Any],
          let body = result["body"] as? String else {
        emit(raw)
        return
    }
    let capped = truncateToCap(body)
    result["body"] = capped.text
    result["body_bytes"] = capped.bodyBytes
    result["truncated"] = capped.truncated
    emit(["ok": true, "result": result])
}

// MARK: - Prepare (Non-Mutating OD-2 Target Inspection)

private func handlePrepare(targetOp: String, args: [String: Any]) {
    switch targetOp {
    case "calendar.create":
        guard EKEventStore.authorizationStatus(for: .event) == .fullAccess else {
            fail("permission_denied")
            return
        }
        let store = EKEventStore()
        let cal = (args["calendar_id"] as? String).flatMap { store.calendar(withIdentifier: $0) }
            ?? store.defaultCalendarForNewEvents
        guard let target = cal, target.allowsContentModifications else {
            fail("stale_revision")
            return
        }
        let verified = target.type == .local && !target.isSubscribed
        emit([
            "ok": true,
            "destination_class": verified ? "verified_personal_local" : "shared_or_synced",
            "destination_name": trimmedNonEmpty(target.title, maxCodePoints: 200) ?? "Calendar",
            "target_id": target.calendarIdentifier
        ])

    case "calendar.update":
        guard EKEventStore.authorizationStatus(for: .event) == .fullAccess else {
            fail("permission_denied")
            return
        }
        guard let id = args["id"] as? String, !id.isEmpty else {
            fail("invalid_request")
            return
        }
        let store = EKEventStore()
        guard let event = store.event(withIdentifier: id),
              let cal = event.calendar,
              cal.allowsContentModifications else {
            fail("stale_revision")
            return
        }
        let nextStart = args["start"] != nil ? parseStrictInstant(args["start"]) : event.startDate
        let nextEnd = args["end"] != nil ? parseStrictInstant(args["end"]) : event.endDate
        guard let s = nextStart, let e = nextEnd, e.timeIntervalSince(s) >= 0, e.timeIntervalSince(s) <= maxCalendarSpanSeconds else {
            fail("invalid_request")
            return
        }
        let verified = cal.type == .local && !cal.isSubscribed
        emit([
            "ok": true,
            "destination_class": verified ? "verified_personal_local" : "shared_or_synced",
            "destination_name": trimmedNonEmpty(cal.title, maxCodePoints: 200) ?? "Calendar",
            "target_id": event.eventIdentifier ?? id,
            "target_revision": eventRevision(event),
            "title": boundedString(event.title ?? "", maxCodePoints: 200)
        ])

    case "reminders.create":
        guard EKEventStore.authorizationStatus(for: .reminder) == .fullAccess else {
            fail("permission_denied")
            return
        }
        let store = EKEventStore()
        let list = (args["list_id"] as? String).flatMap { store.calendar(withIdentifier: $0) }
            ?? store.defaultCalendarForNewReminders()
        guard let target = list, target.allowsContentModifications else {
            fail("stale_revision")
            return
        }
        let verified = target.type == .local && !target.isSubscribed
        emit([
            "ok": true,
            "destination_class": verified ? "verified_personal_local" : "shared_or_synced",
            "destination_name": trimmedNonEmpty(target.title, maxCodePoints: 200) ?? "Reminders",
            "target_id": target.calendarIdentifier
        ])

    case "reminders.complete":
        guard EKEventStore.authorizationStatus(for: .reminder) == .fullAccess else {
            fail("permission_denied")
            return
        }
        guard let id = args["id"] as? String, !id.isEmpty else {
            fail("invalid_request")
            return
        }
        let store = EKEventStore()
        guard let rem = store.calendarItem(withIdentifier: id) as? EKReminder,
              let list = rem.calendar,
              list.allowsContentModifications,
              !rem.isCompleted else {
            fail("stale_revision")
            return
        }
        let verified = list.type == .local && !list.isSubscribed
        emit([
            "ok": true,
            "destination_class": verified ? "verified_personal_local" : "shared_or_synced",
            "destination_name": trimmedNonEmpty(list.title, maxCodePoints: 200) ?? "Reminders",
            "target_id": rem.calendarItemIdentifier,
            "title": boundedString(rem.title ?? "", maxCodePoints: 200)
        ])

    case "notes.create":
        guard isAppRunning(notesBundleId) else { fail("app_unavailable"); return }
        emit(runPinnedJXA(templateKey: "notes.prepare_create", args: args, isWrite: false))

    case "notes.append":
        guard isAppRunning(notesBundleId) else { fail("app_unavailable"); return }
        emit(runPinnedJXA(templateKey: "notes.prepare_append", args: args, isWrite: false))

    case "mail.create_draft":
        guard isAppRunning(mailBundleId) else { fail("app_unavailable"); return }
        emit([
            "ok": true,
            "destination_class": "mail_draft",
            "destination_name": "Mail Drafts"
        ])

    default:
        fail("invalid_request")
    }
}

// MARK: - Explicit Permission Request (Local UI Settings Action Only)

private func handleRequestPermission(_ args: [String: Any]) async {
    guard let source = args["source"] as? String else {
        fail("invalid_request")
        return
    }
    switch source {
    case "calendar":
        let store = EKEventStore()
        let granted = (try? await store.requestFullAccessToEvents()) ?? false
        emit(["ok": true, "source": source, "granted": granted, "state": eventKitState(for: .event)])

    case "reminders":
        let store = EKEventStore()
        let granted = (try? await store.requestFullAccessToReminders()) ?? false
        emit(["ok": true, "source": source, "granted": granted, "state": eventKitState(for: .reminder)])

    case "contacts":
        let store = CNContactStore()
        let granted = (try? await store.requestAccess(for: .contacts)) ?? false
        emit(["ok": true, "source": source, "granted": granted, "state": contactsState()])

    case "notes":
        let state = automationState(bundleId: notesBundleId, askUserIfNeeded: true)
        emit(["ok": true, "source": source, "granted": state == "ready", "state": state])

    case "mail":
        let state = automationState(bundleId: mailBundleId, askUserIfNeeded: true)
        emit(["ok": true, "source": source, "granted": state == "ready", "state": state])

    default:
        fail("invalid_request")
    }
}

// MARK: - Peer UID Check Mode (`--check-peer-uid`)

private func checkPeerUidOnFd3() {
    var euid: uid_t = 0
    var egid: gid_t = 0
    if getpeereid(3, &euid, &egid) == 0 {
        emit(["ok": true, "uid": Int(euid), "gid": Int(egid)])
    } else {
        emit(["ok": false, "error": "peer_cred_unavailable"])
    }
}

// MARK: - Entrypoint

@main
struct AtumAppleBridgeMain {
    static func main() async {
        if CommandLine.arguments.contains("--check-peer-uid") {
            checkPeerUidOnFd3()
            return
        }

        let inputData = FileHandle.standardInput.readData(ofLength: requestMaxBytes + 1)
        guard !inputData.isEmpty,
              inputData.count <= requestMaxBytes,
              let input = try? JSONSerialization.jsonObject(with: inputData) as? [String: Any],
              let op = input["op"] as? String else {
            fail("invalid_request")
            return
        }

        let args = (input["args"] as? [String: Any]) ?? [:]
        let confirmed = (input["confirmed"] as? Bool) ?? false
        let expectedRevision = input["expected_revision"] as? String

        switch op {
        case "status":
            emit(["ok": true, "result": collectStatus()])

        case "request-permission":
            await handleRequestPermission(args)

        case "prepare":
            guard let targetOp = input["target_op"] as? String else {
                fail("invalid_request")
                return
            }
            handlePrepare(targetOp: targetOp, args: args)

        case "calendar.list":
            handleCalendarList()

        case "calendar.events":
            handleCalendarEvents(args)

        case "calendar.create":
            handleCalendarCreate(args, confirmed: confirmed)

        case "calendar.update":
            handleCalendarUpdate(args, confirmed: confirmed, expectedRevision: expectedRevision)

        case "reminders.lists":
            handleRemindersLists()

        case "reminders.list":
            await handleRemindersList(args)

        case "reminders.create":
            handleRemindersCreate(args, confirmed: confirmed)

        case "reminders.complete":
            handleRemindersComplete(args, confirmed: confirmed)

        case "contacts.search":
            handleContactsSearch(args)

        case "notes.folders":
            guard isAppRunning(notesBundleId) else { fail("app_unavailable"); return }
            emit(runPinnedJXA(templateKey: "notes.folders", args: args, isWrite: false))

        case "notes.search":
            guard isAppRunning(notesBundleId) else { fail("app_unavailable"); return }
            emit(runPinnedJXA(templateKey: "notes.search", args: args, isWrite: false))

        case "notes.read":
            handleNotesRead(args)

        case "notes.create":
            guard isAppRunning(notesBundleId) else { fail("app_unavailable"); return }
            guard let body = args["body"] as? String,
                  body.utf8.count <= bodyMaxBytes,
                  jsonEncodedPayloadBytes(body) <= bodyMaxBytes else {
                fail("invalid_request")
                return
            }
            var jxaArgs = args
            jxaArgs["__confirmed"] = confirmed
            jxaArgs["__body_bytes"] = body.utf8.count
            emit(runPinnedJXA(templateKey: "notes.create", args: jxaArgs, isWrite: true))

        case "notes.append":
            guard isAppRunning(notesBundleId) else { fail("app_unavailable"); return }
            guard let text = args["text"] as? String,
                  !text.isEmpty,
                  text.utf8.count <= bodyMaxBytes,
                  jsonEncodedPayloadBytes(text) <= bodyMaxBytes else {
                fail("invalid_request")
                return
            }
            var jxaArgs = args
            jxaArgs["__confirmed"] = confirmed
            jxaArgs["__appended_bytes"] = text.utf8.count
            emit(runPinnedJXA(templateKey: "notes.append", args: jxaArgs, isWrite: true))

        case "mail.accounts":
            guard isAppRunning(mailBundleId) else { fail("app_unavailable"); return }
            emit(runPinnedJXA(templateKey: "mail.accounts", args: args, isWrite: false))

        case "mail.search":
            guard isAppRunning(mailBundleId) else { fail("app_unavailable"); return }
            emit(runPinnedJXA(templateKey: "mail.search", args: args, isWrite: false))

        case "mail.read":
            handleMailRead(args)

        case "mail.create_draft":
            guard isAppRunning(mailBundleId) else { fail("app_unavailable"); return }
            guard let body = args["body"] as? String,
                  !body.isEmpty,
                  body.utf8.count <= bodyMaxBytes,
                  jsonEncodedPayloadBytes(body) <= bodyMaxBytes else {
                fail("invalid_request")
                return
            }
            var jxaArgs = args
            jxaArgs["__confirmed"] = confirmed
            jxaArgs["__body_bytes"] = body.utf8.count
            emit(runPinnedJXA(templateKey: "mail.create_draft", args: jxaArgs, isWrite: true))

        default:
            fail("invalid_request")
        }
    }
}
