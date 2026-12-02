// Shared by the app and the SubwayWidgets extension: the "My train" Live Activity's data, the
// station widget's data, and where both live (the App Group both targets belong to).
import Foundation
import SwiftUI
#if canImport(ActivityKit)
import ActivityKit
#endif

enum SubwayShared {
    static let appGroup = "group.com.simonsoliloquy.subway"
    static let widgetStationKey = "widgetStation"
    static var defaults: UserDefaults { UserDefaults(suiteName: appGroup) ?? .standard }
}

#if canImport(ActivityKit)
/// "My train": one ride on one train. The route never changes during a ride; the rest does.
@available(iOS 16.1, *)
struct RideAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        var status: String        // "Next: 72 St", "Next stop 96 St", "Arrived at 96 St"
        var nextStop: String
        var destName: String      // the rider's stop, or the last stop when none is chosen
        var toLast: Bool          // destName is the train's last stop
        var arrival: Double       // unix seconds at destName (0: unknown)
        var stopsLeft: Int
        var ended: Bool
    }
    var route: String
    var color: String             // "#dc4d4a"
    var textColor: String
    var headsign: String          // "Van Cortlandt Park-242 St"
}
#endif

/// The saved station's next trains, written by the app whenever it has fresh data.
struct WidgetStation: Codable {
    struct Arrival: Codable, Hashable {
        var route: String
        var color: String
        var textColor: String
        var headsign: String
        var dir: String           // "N" | "S"
        var arr: Double           // unix seconds
    }
    var id: String
    var name: String
    var updated: Double
    var arrivals: [Arrival]

    static func load() -> WidgetStation? {
        guard let data = SubwayShared.defaults.data(forKey: SubwayShared.widgetStationKey) else { return nil }
        return try? JSONDecoder().decode(WidgetStation.self, from: data)
    }
}

extension Color {
    /// "#rrggbb" (anything else is a dark grey).
    init(hex: String) {
        let s = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        var v: UInt64 = 0x333333
        if s.count == 6 { Scanner(string: s).scanHexInt64(&v) }
        self.init(red: Double((v >> 16) & 0xff) / 255, green: Double((v >> 8) & 0xff) / 255, blue: Double(v & 0xff) / 255)
    }
}

/// A route bullet as on the MTA map: a circle in the line colour with the route letter or number.
/// Express variants (6X, 7X, FX) are drawn as their route with a diamond, like the map's legend.
struct RouteBullet: View {
    var route: String
    var color: String
    var textColor: String
    var size: CGFloat = 22

    var body: some View {
        let express = route.count == 2 && route.hasSuffix("X")
        let label = express ? String(route.prefix(1)) : (route == "GS" || route == "FS" || route == "H" ? "S" : route)
        ZStack {
            if express {
                Rectangle().fill(Color(hex: color)).frame(width: size * 0.78, height: size * 0.78).rotationEffect(.degrees(45))
            } else {
                Circle().fill(Color(hex: color))
            }
            Text(label)
                .font(.system(size: size * 0.6, weight: .bold, design: .rounded))
                .foregroundColor(Color(hex: textColor))
                .minimumScaleFactor(0.5)
        }
        .frame(width: size, height: size)
    }
}
