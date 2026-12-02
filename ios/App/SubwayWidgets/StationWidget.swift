// The home-screen (and lock-screen) widget: the next trains at the station saved with
// "Show on widget" in the app. The app leaves the arrivals in the App Group whenever it has fresh
// data; the widget counts them down minute by minute and drops each train once it has come. It
// makes no network requests of its own, so it shows nothing newer than the app's last look.
import WidgetKit
import SwiftUI

struct StationEntry: TimelineEntry {
    let date: Date
    let station: WidgetStation?
}

struct StationProvider: TimelineProvider {
    func placeholder(in context: Context) -> StationEntry { StationEntry(date: Date(), station: .sample) }

    func getSnapshot(in context: Context, completion: @escaping (StationEntry) -> Void) {
        completion(StationEntry(date: Date(), station: WidgetStation.load() ?? .sample))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<StationEntry>) -> Void) {
        let station = WidgetStation.load()
        let now = Date()
        // one entry a minute for the next hour, so the minutes count down and passed trains drop
        let entries = (0..<60).map { StationEntry(date: now.addingTimeInterval(Double($0) * 60), station: station) }
        completion(Timeline(entries: entries, policy: .atEnd))
    }
}

struct StationWidgetView: View {
    @Environment(\.widgetFamily) var family
    let entry: StationEntry

    var body: some View {
        content
            .widgetURL(URL(string: entry.station.map { "simonssubway://station/\($0.id)" } ?? "simonssubway://nearest"))
            .modifier(WidgetBackground())
    }

    @ViewBuilder var content: some View {
        if let station = entry.station {
            let now = entry.date.timeIntervalSince1970
            let fresh = now - station.updated < 3 * 3600
            let upcoming = fresh ? station.arrivals.filter { $0.arr >= now - 20 }.sorted { $0.arr < $1.arr } : []
            switch family {
            case .accessoryRectangular:
                VStack(alignment: .leading, spacing: 1) {
                    Text(station.name).font(.headline).lineLimit(1)
                    ForEach(upcoming.prefix(2), id: \.self) { a in
                        Text("\(a.route) \(a.headsign) · \(minutes(a.arr, now))").font(.caption).lineLimit(1)
                    }
                    if upcoming.isEmpty { Text("Open the app to refresh").font(.caption) }
                }
            case .systemMedium, .systemLarge:
                VStack(alignment: .leading, spacing: 6) {
                    Text(station.name).font(.headline).lineLimit(1)
                    HStack(alignment: .top, spacing: 12) {
                        column("Northbound", upcoming.filter { $0.dir == "N" }, now: now, rows: family == .systemLarge ? 8 : 3)
                        column("Southbound", upcoming.filter { $0.dir == "S" }, now: now, rows: family == .systemLarge ? 8 : 3)
                    }
                    Spacer(minLength: 0)
                    footer(station, upcoming, now: now)
                }
            default:
                VStack(alignment: .leading, spacing: 5) {
                    Text(station.name).font(.headline).lineLimit(2).minimumScaleFactor(0.8)
                    ForEach(upcoming.prefix(3), id: \.self) { a in row(a, now: now) }
                    Spacer(minLength: 0)
                    footer(station, upcoming, now: now)
                }
            }
        } else {
            VStack(alignment: .leading, spacing: 6) {
                Text("Simon's Subway").font(.headline)
                Text("Open a station in the app and tap “Show on widget”.").font(.caption).foregroundColor(.secondary)
            }
        }
    }

    func column(_ title: String, _ list: [WidgetStation.Arrival], now: Double, rows: Int) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(title).font(.caption2.weight(.semibold)).foregroundColor(.secondary)
            ForEach(list.prefix(rows), id: \.self) { a in row(a, now: now) }
            if list.isEmpty { Text("—").font(.caption).foregroundColor(.secondary) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    func row(_ a: WidgetStation.Arrival, now: Double) -> some View {
        HStack(spacing: 6) {
            RouteBullet(route: a.route, color: a.color, textColor: a.textColor, size: 18)
            Text(a.headsign).font(.caption).lineLimit(1)
            Spacer(minLength: 2)
            Text(minutes(a.arr, now)).font(.caption.monospacedDigit().weight(.semibold))
        }
    }

    func footer(_ station: WidgetStation, _ upcoming: [WidgetStation.Arrival], now: Double) -> some View {
        Text(upcoming.isEmpty ? "Open the app to refresh" : "As of \(Date(timeIntervalSince1970: station.updated), style: .time)")
            .font(.caption2).foregroundColor(.secondary)
    }

    func minutes(_ arr: Double, _ now: Double) -> String {
        let d = arr - now
        return d < 30 ? "now" : "\(max(1, Int(d / 60))) min"
    }
}

/// iOS 17 wants a container background; iOS 16 draws its own.
struct WidgetBackground: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOSApplicationExtension 17.0, *) {
            content.containerBackground(.fill.tertiary, for: .widget)
        } else {
            content.padding()
        }
    }
}

struct StationWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "StationWidget", provider: StationProvider()) { entry in
            StationWidgetView(entry: entry)
        }
        .configurationDisplayName("Next trains")
        .description("The next trains at the station you choose in the app.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryRectangular])
    }
}

extension WidgetStation {
    static var sample: WidgetStation {
        let now = Date().timeIntervalSince1970
        return WidgetStation(id: "R20", name: "14 St-Union Sq", updated: now, arrivals: [
            .init(route: "4", color: "#459b5e", textColor: "#ffffff", headsign: "Woodlawn", dir: "N", arr: now + 120),
            .init(route: "Q", color: "#f8d64f", textColor: "#000000", headsign: "96 St", dir: "N", arr: now + 300),
            .init(route: "L", color: "#939597", textColor: "#ffffff", headsign: "Canarsie", dir: "S", arr: now + 240),
            .init(route: "6", color: "#459b5e", textColor: "#ffffff", headsign: "Brooklyn Bridge", dir: "S", arr: now + 420),
        ])
    }
}
