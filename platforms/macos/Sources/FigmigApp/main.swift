import AppKit
import FigmigNative

MainActor.assumeIsolated {
    let application = NSApplication.shared
    let applicationDelegate = FigmigAppDelegate()
    application.delegate = applicationDelegate
    application.setActivationPolicy(.regular)
    application.run()
}
