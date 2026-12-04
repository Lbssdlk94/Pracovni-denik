import Foundation
import WidgetKit

struct DiaryWidgetState: Codable {
    let checkedAt: Date
    let working: Bool
    let canPunch: Bool
    var jobID: String? = nil
    var canTravel: Bool? = nil
    var canStart: Bool? = nil
    static let group = "group.cz.pracovnidenik.app.widget"
    static let key = "attendance-state"
    static func read() -> Self? {
        guard let data = UserDefaults(suiteName: group)?.data(forKey: key),
              let state = try? JSONDecoder().decode(Self.self, from: data),
              Date().timeIntervalSince(state.checkedAt) >= 0,
              Date().timeIntervalSince(state.checkedAt) < 900 else { return nil }
        return state
    }
    static func publish(_ state: Self?) {
        guard let defaults = UserDefaults(suiteName: group) else { return }
        if let state, let data = try? JSONEncoder().encode(state) { defaults.set(data, forKey: key) }
        else { defaults.removeObject(forKey: key) }
        WidgetCenter.shared.reloadTimelines(ofKind: "DiaryAttendanceWidget")
    }
}
