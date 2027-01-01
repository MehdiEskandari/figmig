import AppKit

@MainActor
public final class FigmigAppDelegate: NSObject, NSApplicationDelegate {
    private var windowController: NSWindowController?
    private var canvasView: MetalCanvasView?
    private var workspaceController: NativeWorkspaceController?
    private var layerOutlineController: NativeLayerOutlineController?
    private var inspectorController: NativeInspectorController?
    private var toolPaletteController: NativeToolPaletteController?

    public override init() {
        super.init()
    }

    public func applicationDidFinishLaunching(_ notification: Notification) {
        NSWindow.allowsAutomaticWindowTabbing = false
        buildMainMenu()
        do {
            try createMainWindow()
            NSApp.activate(ignoringOtherApps: true)
        } catch {
            let alert = NSAlert(error: error)
            alert.runModal()
            NSApp.terminate(nil)
        }
    }

    public func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        true
    }

    public func applicationShouldHandleReopen(
        _ sender: NSApplication,
        hasVisibleWindows flag: Bool
    ) -> Bool {
        if !flag { windowController?.showWindow(nil) }
        return true
    }

    @objc private func fitDocument(_ sender: Any?) {
        canvasView?.fitDocument()
    }

    @objc private func zoomIn(_ sender: Any?) {
        canvasView?.zoomBy(1.5)
    }

    @objc private func zoomOut(_ sender: Any?) {
        canvasView?.zoomBy(1 / 1.5)
    }

    private func createMainWindow() throws {
        let environment = ProcessInfo.processInfo.environment
        let core: NativeDocumentCore
        if let manifestPath = environment["FIGMIG_MAC_MANIFEST"], !manifestPath.isEmpty {
            core = try NativeDocumentCore(manifestURL: URL(fileURLWithPath: manifestPath))
        } else {
            let configuredCount = environment["FIGMIG_MAC_NODE_COUNT"].flatMap(Int.init)
            let nodeCount = min(max(configuredCount ?? 100_000, 1), 2_000_000)
            core = NativeDocumentCore(syntheticNodeCount: nodeCount, seed: 0xF16A_1C)
        }
        let renderer = try MetalSceneRenderer()
        let scene = NativeEditorScene(core: core, renderer: renderer)
        let canvas = MetalCanvasView(frame: .zero, editorScene: scene)
        try scene.prepareTextResources { [weak canvas] result in
            if case let .failure(error) = result {
                Swift.print("Figmig native text preparation failed: \(error.localizedDescription)")
            }
            canvas?.requestFrame()
        }
        try scene.prepareVectorResources { [weak canvas] result in
            if case let .failure(error) = result {
                Swift.print("Figmig native vector preparation failed: \(error.localizedDescription)")
            }
            canvas?.requestFrame()
        }
        try scene.prepareImageResources { [weak canvas] result in
            if case let .failure(error) = result {
                Swift.print("Figmig native image preparation failed: \(error.localizedDescription)")
            }
            canvas?.requestFrame()
        }
        let layers = NativeLayerOutlineController(provider: makeReviewLayerSnapshot())
        let inspector = NativeInspectorController(snapshot: makeReviewInspectorSnapshot())
        let toolbar = NativeToolPaletteController()
        let workspace = NativeWorkspaceController(
            canvasView: canvas,
            leftPaneView: layers.view,
            rightPaneView: inspector.view
        )
        workspace.installFloatingToolbar(toolbar.view)

        let visibleFrame = NSScreen.main?.visibleFrame
            ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let size = NSSize(
            width: min(1675, max(960, visibleFrame.width - 24)),
            height: min(950, max(640, visibleFrame.height - 24))
        )
        let window = NSWindow(
            contentRect: NSRect(origin: .zero, size: size),
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "Figmig"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.styleMask.insert(.fullSizeContentView)
        window.standardWindowButton(.closeButton)?.isHidden = true
        window.standardWindowButton(.miniaturizeButton)?.isHidden = true
        window.standardWindowButton(.zoomButton)?.isHidden = true
        window.tabbingMode = .disallowed
        window.minSize = NSSize(width: 840, height: 520)
        window.backgroundColor = .black
        window.isReleasedWhenClosed = false
        window.contentViewController = workspace
        window.center()

        canvas.frameStatusHandler = { [weak window] status in
            let cullMilliseconds = Double(status.cullNanoseconds) / 1_000_000
            let encodeMilliseconds = Double(status.cpuEncodeNanoseconds) / 1_000_000
            let timing = String(
                format: "cull %.2f ms · encode %.2f ms",
                cullMilliseconds,
                encodeMilliseconds
            )
            let selection = status.selectedID.map { " · selected \($0)" } ?? ""
            window?.title = "Figmig · \(status.logicalNodeCount) nodes · "
                + "\(status.visibleItemCount) shapes · \(status.textGlyphCount) glyphs"
                + " · \(status.vectorTriangleCount) vector triangles"
                + " · \(status.imageInstanceCount) images/\(status.imageTextureCount) textures"
                + " · \(status.paintRunCount) paint runs"
                + "\(selection) · \(timing)"
        }

        let controller = NSWindowController(window: window)
        windowController = controller
        canvasView = canvas
        workspaceController = workspace
        layerOutlineController = layers
        inspectorController = inspector
        toolPaletteController = toolbar
        controller.showWindow(nil)
    }

    private func makeReviewLayerSnapshot() -> NativeLayerOutlineSnapshot {
        let pages = (0 ..< 7).map { NativeLayerIdentifier(UInt64(10_000_001 + $0)) }
        let frame = NativeLayerIdentifier(1)
        let video = NativeLayerIdentifier(2)
        let contents = NativeLayerIdentifier(3)
        let contentsInner = NativeLayerIdentifier(4)
        let contentsText = NativeLayerIdentifier(5)
        let menu = NativeLayerIdentifier(6)
        let tour = NativeLayerIdentifier(7)
        let next = NativeLayerIdentifier(8)
        let more = (9 ... 20).map { NativeLayerIdentifier(UInt64($0)) }
        return NativeLayerOutlineSnapshot(
            generation: 1,
            rootLayerIdentifiers: pages,
            rows: [
                NativeLayerRowSnapshot(identifier: pages[0], title: "💻 Landing page", kind: .page),
                NativeLayerRowSnapshot(identifier: pages[1], title: "🖼 Frame interactions", kind: .page),
                NativeLayerRowSnapshot(identifier: pages[2], title: "🤳 Social media drag interactions", kind: .page),
                NativeLayerRowSnapshot(identifier: pages[3], title: "💫 Expand video", kind: .page),
                NativeLayerRowSnapshot(identifier: pages[4], title: "🎶 Music and audio", kind: .page),
                NativeLayerRowSnapshot(identifier: pages[5], title: "👍 Video thumbnail", kind: .page),
                NativeLayerRowSnapshot(identifier: pages[6], title: "🌅 Product gallery", kind: .page),
                NativeLayerRowSnapshot(identifier: frame, parentIdentifier: pages[0], title: "JobVision — Mobile Jobs Home", kind: .frame),
                NativeLayerRowSnapshot(identifier: video, parentIdentifier: pages[0], title: "Video in prototypes", kind: .frame),
                NativeLayerRowSnapshot(identifier: contents, parentIdentifier: pages[0], title: "Table of contents", kind: .frame),
                NativeLayerRowSnapshot(identifier: contentsInner, parentIdentifier: contents, title: "Table of contents", kind: .section),
                NativeLayerRowSnapshot(identifier: contentsText, parentIdentifier: contentsInner, title: "Table of contents", kind: .text),
                NativeLayerRowSnapshot(identifier: menu, parentIdentifier: contentsInner, title: "menu", kind: .section),
                NativeLayerRowSnapshot(identifier: tour, parentIdentifier: pages[0], title: "tour", kind: .frame, isLocked: true),
                NativeLayerRowSnapshot(identifier: next, parentIdentifier: pages[0], title: "Press N for next frame", kind: .component, isLocked: true),
                NativeLayerRowSnapshot(identifier: more[0], parentIdentifier: pages[0], title: "Adding video", kind: .frame),
                NativeLayerRowSnapshot(identifier: more[1], parentIdentifier: pages[0], title: "Who can upload videos?", kind: .frame),
                NativeLayerRowSnapshot(identifier: more[2], parentIdentifier: pages[0], title: "Video considerations", kind: .frame),
                NativeLayerRowSnapshot(identifier: more[3], parentIdentifier: pages[0], title: "Adding and placing video in Figmig", kind: .frame),
                NativeLayerRowSnapshot(identifier: more[4], parentIdentifier: pages[0], title: "Autoplay, looping, and audio", kind: .frame),
                NativeLayerRowSnapshot(identifier: more[5], parentIdentifier: pages[0], title: "Preview video in the design panel", kind: .frame),
                NativeLayerRowSnapshot(identifier: more[6], parentIdentifier: pages[0], title: "Interacting with video", kind: .frame),
                NativeLayerRowSnapshot(identifier: more[7], parentIdentifier: pages[0], title: "Video actions", kind: .frame),
                NativeLayerRowSnapshot(identifier: more[8], parentIdentifier: pages[0], title: "Object events trigger video in same frame", kind: .frame),
                NativeLayerRowSnapshot(identifier: more[9], parentIdentifier: pages[0], title: "Video event triggers", kind: .frame),
                NativeLayerRowSnapshot(identifier: more[10], parentIdentifier: pages[0], title: "Triggering actions with interactive components", kind: .frame),
                NativeLayerRowSnapshot(identifier: more[11], parentIdentifier: pages[0], title: "Interactions across frames", kind: .frame),
            ]
        )
    }

    private func makeReviewInspectorSnapshot() -> NativeInspectorSnapshot {
        NativeInspectorSnapshot(
            generation: 1,
            sections: [
                NativeInspectorSectionSnapshot(
                    identifier: "position",
                    title: "Position",
                    properties: [
                        NativeInspectorPropertyRowSnapshot(identifier: "x", label: "X", value: .number(120, unit: nil)),
                        NativeInspectorPropertyRowSnapshot(identifier: "y", label: "Y", value: .number(80, unit: nil)),
                    ]
                ),
                NativeInspectorSectionSnapshot(
                    identifier: "layout",
                    title: "Layout",
                    properties: [
                        NativeInspectorPropertyRowSnapshot(identifier: "width", label: "W", value: .number(320, unit: nil)),
                        NativeInspectorPropertyRowSnapshot(identifier: "height", label: "H", value: .number(180, unit: nil)),
                    ]
                ),
                NativeInspectorSectionSnapshot(
                    identifier: "appearance",
                    title: "Appearance",
                    properties: [
                        NativeInspectorPropertyRowSnapshot(identifier: "visible", label: "Visible", value: .boolean(true)),
                        NativeInspectorPropertyRowSnapshot(
                            identifier: "fill",
                            label: "Fill",
                            value: .color(NativeInspectorColor(red: 0.047, green: 0.549, blue: 0.914))
                        ),
                    ]
                ),
            ]
        )
    }

    private func buildMainMenu() {
        let mainMenu = NSMenu()
        NSApp.mainMenu = mainMenu

        let appItem = NSMenuItem()
        mainMenu.addItem(appItem)
        let appMenu = NSMenu(title: "Figmig")
        appItem.submenu = appMenu
        appMenu.addItem(withTitle: "About Figmig", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit Figmig", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")

        let viewItem = NSMenuItem()
        mainMenu.addItem(viewItem)
        let viewMenu = NSMenu(title: "View")
        viewItem.submenu = viewMenu
        let zoomInItem = NSMenuItem(title: "Zoom In", action: #selector(zoomIn(_:)), keyEquivalent: "=")
        zoomInItem.target = self
        viewMenu.addItem(zoomInItem)
        let zoomOutItem = NSMenuItem(title: "Zoom Out", action: #selector(zoomOut(_:)), keyEquivalent: "-")
        zoomOutItem.target = self
        viewMenu.addItem(zoomOutItem)
        viewMenu.addItem(.separator())
        let fitItem = NSMenuItem(title: "Fit Document", action: #selector(fitDocument(_:)), keyEquivalent: "0")
        fitItem.target = self
        viewMenu.addItem(fitItem)
        viewMenu.addItem(.separator())
        viewMenu.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")

        let windowItem = NSMenuItem()
        mainMenu.addItem(windowItem)
        let windowMenu = NSMenu(title: "Window")
        windowItem.submenu = windowMenu
        windowMenu.addItem(withTitle: "Minimize", action: #selector(NSWindow.miniaturize(_:)), keyEquivalent: "m")
        NSApp.windowsMenu = windowMenu
    }
}
