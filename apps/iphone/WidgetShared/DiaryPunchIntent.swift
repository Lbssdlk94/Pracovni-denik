import AppIntents
import WidgetKit
import SwiftUI
#if !DIARY_WIDGET_EXTENSION
import CoreLocation
import UIKit
#endif

// AppIntent is compiled in the app target as well, so credentials remain
// in the existing app Keychain. No session token is copied into the widget.
struct DiaryPunchIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Zaznamenat docházku"
    static var openAppWhenRun = false
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
    @Parameter(title: "Příchod") var arrival: Bool
    init() {}
    init(arrival: Bool) { self.arrival = arrival }
    @MainActor func perform() async throws -> some IntentResult & ProvidesDialog {
        #if DIARY_WIDGET_EXTENSION
        throw DiaryIntentError.unavailable
        #else
        try await DiaryWidgetService.punch(arrival: arrival)
        WidgetCenter.shared.reloadAllTimelines()
        return .result(dialog: "Docházka byla uložena.")
        #endif
    }
}
enum DiaryIntentError: LocalizedError {
    case unavailable
    var errorDescription: String? { "Otevřete Pracovní deník a ověřte přihlášení." }
}
#if !DIARY_WIDGET_EXTENSION
@MainActor
enum DiaryWidgetService {
    static weak var store: APIStore?
    static var busy = false
    static var lastRefresh = Date.distantPast
    static func refresh(_ current: APIStore, force: Bool = false) async {
        let now = Date()
        guard force || now.timeIntervalSince(lastRefresh) >= 60 else { return }
        lastRefresh = now
        guard !current.fixture, current.authenticated, current.online, current.enabled("attendance"), !current.isRolePreview, current.writer, current.outbox.isEmpty else {
            DiaryWidgetState.publish(nil); return
        }
        let ticket = current.generation
        do {
            let response = try await current.transport.request("/api/attendance?month=" + String(current.today.prefix(7)) + "&userId=" + current.userID)
            guard ticket == current.generation, current.authenticated else { return }
            DiaryWidgetState.publish(.init(checkedAt: Date(), working: !response["activeShift"].isNull, canPunch: current.writer && (!current.enabled("location") || CLLocationManager().authorizationStatus == .authorizedAlways)))
        } catch { if ticket == current.generation { DiaryWidgetState.publish(nil) } }
    }
    static func punch(arrival: Bool) async throws {
        guard !busy else { throw APIError.local("Probíhá předchozí operace.") }
        busy = true; defer { busy = false }
        guard let current = store else { throw DiaryIntentError.unavailable }
        await current.start()
        guard current.authenticated, current.online, current.writer,
              current.enabled("attendance"), !current.editing, !current.fixture, current.outbox.isEmpty else { throw DiaryIntentError.unavailable }
        try current.requireLiveRole()
        let scope = current.scope
        let live = try await current.transport.request("/api/me")
        guard live["user"]["id"].string == current.userID,
              live["permissions"]["write"].bool, live["user"]["role"].string != "reader",
              live["features"]["attendance"].bool else { throw DiaryIntentError.unavailable }
        let path = "/api/attendance?month=" + String(current.today.prefix(7)) + "&userId=" + current.userID
        let shift = try await current.transport.request(path)["activeShift"]
        guard shift.isNull == arrival, current.scope == scope, current.authenticated else {
            throw APIError.local("Docházka už má jiný stav. Ověřte ji v aplikaci.")
        }
        // Location collection is retained, including the existing permission
        // flow. Widget actions cannot prompt for new location authorization.
        let needsLocation = live["features"]["location"].bool
        let location = APILocation()
        if needsLocation {
            let authorization = CLLocationManager().authorizationStatus
            guard authorization == .authorizedAlways || (authorization == .authorizedWhenInUse && UIApplication.shared.applicationState == .active) else {
                throw APIError.local("Pro záznam polohy otevřete Pracovní deník.")
            }
        }
        guard current.scope == scope, current.authenticated, !current.isRolePreview, !current.editing else { throw DiaryIntentError.unavailable }
        try await APIAttendanceWorkflow.punch(store: current, activeShift: shift, location: location, operationID: UUID().uuidString)
        await refresh(current, force: true)
    }
}
#endif
