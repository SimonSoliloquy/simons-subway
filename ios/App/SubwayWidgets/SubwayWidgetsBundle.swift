import WidgetKit
import SwiftUI

@main
struct SubwayWidgetsBundle: WidgetBundle {
    var body: some Widget {
        // the extension targets iOS 16.2, where both are available
        StationWidget()
        RideLiveActivity()
    }
}
