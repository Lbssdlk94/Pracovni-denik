import WidgetKit
import SwiftUI
import AppIntents

struct DiaryWidgetEntry: TimelineEntry {
    let date: Date
    let state: String
}
struct DiaryWidgetProvider: TimelineProvider {
    func placeholder(in context: Context) -> DiaryWidgetEntry { .init(date: Date(), state: "Docházka") }
    func getSnapshot(in context: Context, completion: @escaping (DiaryWidgetEntry) -> Void) { completion(entry()) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<DiaryWidgetEntry>) -> Void) {
        completion(Timeline(entries: [entry()], policy: .after(Date().addingTimeInterval(900))))
    }
    private func entry() -> DiaryWidgetEntry {
        .init(date: Date(), state: "Ověřit aktuální stav")
    }
}
struct DiaryAttendanceWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: DiaryWidgetEntry
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label("Pracovní deník", systemImage: "drop.fill").font(.caption.bold()).foregroundStyle(.blue)
            Text("Docházka").font(.headline)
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
    }
    private func action(_ title: String, _ symbol: String, _ route: String, _ color: Color) -> some View {
        Link(destination: URL(string: "pracovnidenik://widget/" + route)!) {
            Label(title, systemImage: symbol).font(.caption.bold()).foregroundStyle(color)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(6).background(color.opacity(0.10), in: RoundedRectangle(cornerRadius: 8))
        }.accessibilityLabel(title)
    }
}
@main
struct DiaryAttendanceWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "DiaryAttendanceWidget", provider: DiaryWidgetProvider()) { entry in
            DiaryAttendanceWidgetView(entry: entry)
        }.configurationDisplayName("Pracovní docházka")
            .description("Rychlé otevření příchodu, odchodu a dnešních zakázek.")
            .supportedFamilies([.systemSmall, .systemMedium])
    }
}
