// "My train" on the lock screen and in the Dynamic Island. The countdown to the rider's stop runs
// on the phone (Text(timerInterval:)), so it keeps ticking with the app closed; the app moves it
// whenever it sees fresher times.
import ActivityKit
import WidgetKit
import SwiftUI

@available(iOSApplicationExtension 16.2, *)
struct RideLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: RideAttributes.self) { context in
            RideLockScreenView(attributes: context.attributes, state: context.state)
                .activityBackgroundTint(Color.black.opacity(0.85))
                .activitySystemActionForegroundColor(.white)
                .widgetURL(URL(string: "simonssubway://ride"))
        } dynamicIsland: { context in
            let a = context.attributes, s = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) {
                        RouteBullet(route: a.route, color: a.color, textColor: a.textColor, size: 28)
                        Text("to \(a.headsign)").font(.caption).lineLimit(2).foregroundColor(.white)
                    }
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Countdown(state: s).font(.title3.monospacedDigit().weight(.semibold)).foregroundColor(.yellow)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(s.status).font(.subheadline).lineLimit(1).foregroundColor(.white)
                        Text(destLine(s)).font(.caption).lineLimit(1).foregroundColor(.gray)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            } compactLeading: {
                RouteBullet(route: a.route, color: a.color, textColor: a.textColor, size: 20)
            } compactTrailing: {
                Countdown(state: s).font(.caption.monospacedDigit()).frame(maxWidth: 52).foregroundColor(.yellow)
            } minimal: {
                RouteBullet(route: a.route, color: a.color, textColor: a.textColor, size: 20)
            }
            .widgetURL(URL(string: "simonssubway://ride"))
        }
    }
}

@available(iOSApplicationExtension 16.2, *)
struct RideLockScreenView: View {
    let attributes: RideAttributes
    let state: RideAttributes.ContentState

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            RouteBullet(route: attributes.route, color: attributes.color, textColor: attributes.textColor, size: 40)
            VStack(alignment: .leading, spacing: 3) {
                Text("to \(attributes.headsign)").font(.headline).lineLimit(1).foregroundColor(.white)
                Text(state.status).font(.subheadline).lineLimit(1).foregroundColor(.white.opacity(0.9))
                Text(destLine(state)).font(.caption).lineLimit(1).foregroundColor(.white.opacity(0.7))
            }
            Spacer(minLength: 4)
            if !state.ended && state.arrival > 0 {
                VStack(alignment: .trailing, spacing: 0) {
                    Countdown(state: state).font(.title2.monospacedDigit().weight(.bold)).foregroundColor(.yellow)
                    Text(state.toLast ? "to last stop" : "to your stop").font(.caption2).foregroundColor(.white.opacity(0.7))
                }
            }
        }
        .padding(14)
    }
}

/// Minutes and seconds to the rider's stop, counted down on the phone.
@available(iOSApplicationExtension 16.2, *)
struct Countdown: View {
    let state: RideAttributes.ContentState
    var body: some View {
        let end = Date(timeIntervalSince1970: state.arrival)
        if state.ended || state.arrival <= 0 {
            Text(state.ended ? "✓" : "—")
        } else if end > Date() {
            Text(timerInterval: Date()...end, countsDown: true, showsHours: false).multilineTextAlignment(.trailing)
        } else {
            Text("now")
        }
    }
}

/// The second line: only what stays true while the app is asleep (the due time, not "next stop").
@available(iOSApplicationExtension 16.2, *)
private func destLine(_ s: RideAttributes.ContentState) -> String {
    if s.ended { return "Ride ended" }
    guard s.arrival > 0 else { return "" }
    return "Due \(Date(timeIntervalSince1970: s.arrival).formatted(date: .omitted, time: .shortened))"
}
