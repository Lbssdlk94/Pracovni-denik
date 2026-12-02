import AppIntents
import WidgetKit
import SwiftUI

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
        return .result(dialog: "Otevřete Pracovní deník a ověřte docházku.")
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
    static func refresh(_ current: APIStore) async {
        guard !current.fixture, current.authenticated, current.online, current.enabled("attendance"), !current.isRolePreview else {
            DiaryWidgetState.publish(nil); return
        }
        let ticket = current.generation
        do {
            let response = try await current.transport.request("/api/attendance?month=" + String(current.today.prefix(7)) + "&userId=" + current.userID)
            guard ticket == current.generation, current.authenticated else { return }
            DiaryWidgetState.publish(.init(checkedAt: Date(), working: !response["activeShift"].isNull, canPunch: current.writer && !current.enabled("location")))
        } catch { if ticket == current.generation { DiaryWidgetState.publish(nil) } }
    }
    static func punch(arrival: Bool) async throws {
        guard !busy else { throw APIError.local("Probíhá předchozí operace.") }
        busy = true; defer { busy = false }
        let current = store ?? APIStore()
        await current.start()
        guard current.authenticated, current.online, current.writer,
              current.enabled("attendance"), !current.editing else { throw DiaryIntentError.unavailable }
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
        if current.enabled("location") {
            throw APIError.local("Docházka vyžaduje polohu. Použijte aplikaci.")
        }
        var body: APIValue = .object(["mutationId": .s(UUID().uuidString), "kind": .s(arrival ? "arrival" : "departure"), "gpsStatus": .s("disabled"), "position": .null])
        if !arrival { body["shiftId"] = shift["id"]; body["version"] = shift["version"] }
        _ = try await current.write("/api/attendance/punch", method: "POST", body: body)
        await refresh(current)
    }
}
#endif
