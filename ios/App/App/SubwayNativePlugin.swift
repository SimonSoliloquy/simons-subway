// The app's own Capacitor plugin (src/native.js calls it as "SubwayNative"):
// - startRide / updateRide / endRide: the "My train" Live Activity on the lock screen and in the
//   Dynamic Island. It counts down to the rider's stop on its own, so it needs no push server.
// - setWidgetStation: the saved station's next trains, for the home-screen widget.
// - takePendingLink and the "link" event: links from Siri / Shortcuts (SubwayIntents.swift).
import Foundation
import Capacitor
import WidgetKit
#if canImport(ActivityKit)
import ActivityKit
#endif

@objc(SubwayNativePlugin)
public class SubwayNativePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SubwayNativePlugin"
    public let jsName = "SubwayNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "startRide", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateRide", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "endRide", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setWidgetStation", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takePendingLink", returnType: CAPPluginReturnPromise),
    ]

    override public func load() {
        NotificationCenter.default.addObserver(forName: PendingLink.didChange, object: nil, queue: .main) { [weak self] _ in
            guard let self = self, let url = PendingLink.take() else { return }
            self.notifyListeners("link", data: ["url": url], retainUntilConsumed: true)
        }
    }

    // MARK: Live Activity

    @objc func startRide(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { return call.resolve(["supported": false]) }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return call.resolve(["supported": false]) }
        let attributes = RideAttributes(
            route: call.getString("route") ?? "",
            color: call.getString("color") ?? "#333333",
            textColor: call.getString("textColor") ?? "#ffffff",
            headsign: call.getString("headsign") ?? ""
        )
        Task {
            // one ride at a time: a new ride replaces any earlier one
            for activity in Activity<RideAttributes>.activities {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
            do {
                let state = Self.state(call)
                _ = try Activity.request(attributes: attributes, content: ActivityContent(state: state, staleDate: Self.stale(state)), pushType: nil)
                call.resolve(["supported": true])
            } catch {
                call.reject("Could not start the Live Activity: \(error.localizedDescription)")
            }
        }
    }

    @objc func updateRide(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { return call.resolve() }
        let state = Self.state(call)
        Task {
            guard let activity = Activity<RideAttributes>.activities.first else {
                // the system ended it (or it was never started): start it again
                return self.startRide(call)
            }
            if activity.attributes.route != (call.getString("route") ?? activity.attributes.route) {
                return self.startRide(call)
            }
            await activity.update(ActivityContent(state: state, staleDate: Self.stale(state)))
            call.resolve()
        }
    }

    @objc func endRide(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { return call.resolve() }
        let status = call.getString("status") ?? ""
        Task {
            for activity in Activity<RideAttributes>.activities {
                var state = activity.content.state
                state.ended = true
                if !status.isEmpty { state.status = status }
                // the final card stays on the lock screen for a few minutes, then goes
                await activity.end(ActivityContent(state: state, staleDate: nil), dismissalPolicy: .after(Date().addingTimeInterval(5 * 60)))
            }
            call.resolve()
        }
    }

    @available(iOS 16.2, *)
    private static func state(_ call: CAPPluginCall) -> RideAttributes.ContentState {
        RideAttributes.ContentState(
            status: call.getString("status") ?? "",
            nextStop: call.getString("nextStop") ?? "",
            destName: call.getString("destName") ?? "",
            toLast: call.getBool("toLast") ?? false,
            arrival: call.getDouble("arrival") ?? 0,
            stopsLeft: call.getInt("stopsLeft") ?? 0,
            ended: false
        )
    }

    /// Without the app refreshing it, the card is out of date a couple of minutes after the arrival.
    @available(iOS 16.2, *)
    private static func stale(_ state: RideAttributes.ContentState) -> Date? {
        state.arrival > 0 ? Date(timeIntervalSince1970: state.arrival + 120) : Date().addingTimeInterval(15 * 60)
    }

    // MARK: Station widget

    @objc func setWidgetStation(_ call: CAPPluginCall) {
        let defaults = SubwayShared.defaults
        if let station = call.getObject("station"),
           let data = try? JSONSerialization.data(withJSONObject: station) {
            defaults.set(data, forKey: SubwayShared.widgetStationKey)
        } else {
            defaults.removeObject(forKey: SubwayShared.widgetStationKey)
        }
        WidgetCenter.shared.reloadTimelines(ofKind: "StationWidget")
        call.resolve()
    }

    // MARK: Links from Siri and Shortcuts

    @objc func takePendingLink(_ call: CAPPluginCall) {
        if let url = PendingLink.take() { call.resolve(["url": url]) } else { call.resolve([:]) }
    }
}

/// A link an App Intent asked the app to open (Siri, Shortcuts, Spotlight); the page takes it.
enum PendingLink {
    static let didChange = Notification.Name("SubwayPendingLinkDidChange")
    private static let key = "pendingLink"

    static func set(_ url: String) {
        UserDefaults.standard.set(url, forKey: key)
        NotificationCenter.default.post(name: didChange, object: nil)
    }

    static func take() -> String? {
        guard let url = UserDefaults.standard.string(forKey: key) else { return nil }
        UserDefaults.standard.removeObject(forKey: key)
        return url
    }
}
