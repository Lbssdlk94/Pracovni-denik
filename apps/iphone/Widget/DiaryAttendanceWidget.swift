import WidgetKit
import SwiftUI
import AppIntents

struct DiaryWidgetEntry: TimelineEntry {
    let date: Date
    let state: String
    var snapshot: DiaryWidgetState? = nil
}
struct DiaryWidgetProvider: TimelineProvider {
    func placeholder(in context: Context) -> DiaryWidgetEntry { .init(date: Date(), state: "Docházka") }
    func getSnapshot(in context: Context, completion: @escaping (DiaryWidgetEntry) -> Void) { completion(entry()) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<DiaryWidgetEntry>) -> Void) {
        let current = entry()
        let expiry = current.snapshot?.checkedAt.addingTimeInterval(900) ?? Date().addingTimeInterval(900)
        let next = DiaryWidgetEntry(date: expiry, state: "Stav neověřen")
        completion(Timeline(entries: current.snapshot == nil ? [current] : [current, next], policy: .after(expiry)))
    }
    private func entry() -> DiaryWidgetEntry {
        let snapshot = DiaryWidgetState.read()
        return .init(date: Date(), state: snapshot.map { $0.working ? "V práci" : "Mimo práci" } ?? "Stav neověřen", snapshot: snapshot)
    }
}
struct DiaryAttendanceWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: DiaryWidgetEntry
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label("Pracovní deník", systemImage: "drop.fill").font(.caption.bold()).foregroundStyle(.blue)
            Text(entry.state).font(.headline)
            if let snapshot = entry.snapshot { Text(snapshot.checkedAt, style: .time).font(.caption2).foregroundStyle(.secondary) }
            if family == .systemSmall {
                action("Příchod", "play.circle.fill", "arrival", .green)
                action("Odchod", "stop.circle.fill", "departure", .red)
            } else {
                HStack {
                    action("Příchod", "play.circle.fill", "arrival", .green)
                    action("Odchod", "stop.circle.fill", "departure", .red)
                }
                HStack {
                    action("Na cestě", "car.fill", "travel", .blue)
                    action("Práce probíhá", "wrench.fill", "start", .orange)
                }
            }
        }.containerBackground(.fill.tertiary, for: .widget)
            .widgetURL(URL(string: entry.snapshot?.working == true ? "pracovnidenik://widget/departure" : "pracovnidenik://widget/arrival"))
    }
    private func action(_ title: String, _ symbol: String, _ route: String, _ color: Color) -> some View {
        Group {
            if (route == "arrival" || route == "departure"), entry.snapshot?.canPunch == true {
                Button(intent: DiaryPunchIntent(arrival: route == "arrival")) {
                    actionLabel(title, symbol, color)
                }.buttonStyle(.plain).disabled(entry.snapshot?.working == (route == "arrival"))
            } else if let id=entry.snapshot?.jobID, (route=="travel" && entry.snapshot?.canTravel==true || route=="start" && entry.snapshot?.canStart==true) {
                Button(intent:DiaryJobIntent(jobID:id,travel:route=="travel")) {actionLabel(title,symbol,color)}.buttonStyle(.plain)
            } else {
                Link(destination: URL(string: "pracovnidenik://widget/" + route)!) {
                    actionLabel(title, symbol, color)
                }
            }
        }.accessibilityLabel(title)
    }
    private func actionLabel(_ title: String, _ symbol: String, _ color: Color) -> some View {
        Label(title, systemImage: symbol).font(.caption.bold()).foregroundStyle(color)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(6).background(color.opacity(0.10), in: RoundedRectangle(cornerRadius: 8))
    }
}
@main
struct DiaryAttendanceWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "DiaryAttendanceWidget", provider: DiaryWidgetProvider()) { entry in
            DiaryAttendanceWidgetView(entry: entry)
        }.configurationDisplayName("Pracovní docházka")
            .description("Příchod, odchod, výjezd a zahájení práce na jedno klepnutí, pokud je zakázka jednoznačná.")
            .supportedFamilies([.systemSmall, .systemMedium])
    }
}
