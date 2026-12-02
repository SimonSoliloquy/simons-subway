import UIKit
import Capacitor

/// The app's web view, with the app's own plugin (SubwayNativePlugin.swift) registered.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(SubwayNativePlugin())
    }
}
