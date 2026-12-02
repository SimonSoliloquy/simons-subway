// Siri, Shortcuts and Spotlight: "Nearest station in Simon's Subway", "Show my train in Simon's
// Subway", "Next trains at Union Sq in Simon's Subway". Each opens the app at the right place by
// handing the page a simonssubway:// link (PendingLink in SubwayNativePlugin.swift).
import AppIntents
import Foundation

@available(iOS 16.0, *)
struct StationEntity: AppEntity {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Station"
    static var defaultQuery = StationQuery()

    var id: String
    var name: String
    var routes: String

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(name)", subtitle: "\(routes)")
    }
}

@available(iOS 16.0, *)
struct StationQuery: EntityStringQuery {
    func entities(for identifiers: [String]) async throws -> [StationEntity] {
        StationList.all.filter { identifiers.contains($0.id) }
    }
    func entities(matching string: String) async throws -> [StationEntity] {
        let q = StationList.fold(string)
        return StationList.all.filter { StationList.fold($0.name).contains(q) }
    }
    func suggestedEntities() async throws -> [StationEntity] { StationList.all }
}

/// Every station complex on the map, read from the map data bundled with the app.
@available(iOS 16.0, *)
enum StationList {
    static let all: [StationEntity] = load()

    static func fold(_ s: String) -> String {
        s.lowercased().folding(options: .diacriticInsensitive, locale: nil)
            .replacingOccurrences(of: "street", with: "st").replacingOccurrences(of: "square", with: "sq")
    }

    private static func load() -> [StationEntity] {
        guard let url = Bundle.main.url(forResource: "subway", withExtension: "json", subdirectory: "public/data"),
              let data = try? Data(contentsOf: url),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let stations = json["stations"] as? [String: [Any]] else { return [] }
        var byComplex: [String: StationEntity] = [:]
        for (id, s) in stations.sorted(by: { $0.key < $1.key }) {
            guard s.count > 4, let name = s[0] as? String, let routes = s[3] as? [String], !routes.isEmpty else { continue }
            let complex = "\(s[4])"
            if var e = byComplex[complex] {
                let more = routes.filter { !e.routes.split(separator: " ").map(String.init).contains($0) }
                if !more.isEmpty { e.routes += " " + more.joined(separator: " ") }
                byComplex[complex] = e
            } else {
                byComplex[complex] = StationEntity(id: id, name: name, routes: routes.joined(separator: " "))
            }
        }
        return byComplex.values.sorted { $0.name < $1.name }
    }
}

@available(iOS 16.0, *)
struct ShowStationIntent: AppIntent {
    static var title: LocalizedStringResource = "Show Station"
    static var description = IntentDescription("Shows a station's next trains on the live map.")
    static var openAppWhenRun = true

    @Parameter(title: "Station") var station: StationEntity

    @MainActor func perform() async throws -> some IntentResult {
        PendingLink.set("simonssubway://station/\(station.id)")
        return .result()
    }
}

@available(iOS 16.0, *)
struct NearestStationIntent: AppIntent {
    static var title: LocalizedStringResource = "Nearest Station"
    static var description = IntentDescription("Shows the next trains at the station nearest to you.")
    static var openAppWhenRun = true

    @MainActor func perform() async throws -> some IntentResult {
        PendingLink.set("simonssubway://nearest")
        return .result()
    }
}

@available(iOS 16.0, *)
struct ShowMyTrainIntent: AppIntent {
    static var title: LocalizedStringResource = "Show My Train"
    static var description = IntentDescription("Shows the train you are riding on the live map.")
    static var openAppWhenRun = true

    @MainActor func perform() async throws -> some IntentResult {
        PendingLink.set("simonssubway://ride")
        return .result()
    }
}

@available(iOS 16.0, *)
struct SubwayShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: NearestStationIntent(), phrases: [
            "Nearest station in \(.applicationName)",
            "Next trains near me in \(.applicationName)",
        ])
        AppShortcut(intent: ShowMyTrainIntent(), phrases: [
            "Show my train in \(.applicationName)",
            "Where is my train in \(.applicationName)",
        ])
        AppShortcut(intent: ShowStationIntent(), phrases: [
            "Show \(\.$station) in \(.applicationName)",
            "Next trains at \(\.$station) in \(.applicationName)",
        ])
    }
}
