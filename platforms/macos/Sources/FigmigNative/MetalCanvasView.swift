import AppKit
import Metal
import QuartzCore

final class MetalCanvasView: NSView, CAMetalDisplayLinkDelegate {
    override var isFlipped: Bool { true }
    override var acceptsFirstResponder: Bool { true }

    private let editorScene: NativeEditorScene
    private var metalDisplayLink: CAMetalDisplayLink?
    private var frameRequested = true
    private var continuousRendering = false
    private var lastDragLocation: NSPoint?
    private var reportedFrameCounter = 0
    var frameStatusHandler: ((NativeEditorFrameStatus) -> Void)?

    private var metalLayer: CAMetalLayer {
        guard let layer = layer as? CAMetalLayer else {
            fatalError("MetalCanvasView must be backed by CAMetalLayer")
        }
        return layer
    }

    init(frame frameRect: NSRect, editorScene: NativeEditorScene) {
        self.editorScene = editorScene
        super.init(frame: frameRect)
        wantsLayer = true
        configureMetalLayer()
        configureDisplayLink()
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func makeBackingLayer() -> CALayer {
        CAMetalLayer()
    }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        updateDrawableSize()
        window?.acceptsMouseMovedEvents = true
        window?.makeFirstResponder(self)
        requestFrame()
    }

    override func setFrameSize(_ newSize: NSSize) {
        super.setFrameSize(newSize)
        updateDrawableSize()
        requestFrame()
    }

    override func viewDidChangeBackingProperties() {
        super.viewDidChangeBackingProperties()
        updateDrawableSize()
        requestFrame()
    }

    func requestFrame(continuous: Bool = false) {
        frameRequested = true
        continuousRendering = continuousRendering || continuous
        metalDisplayLink?.isPaused = false
    }

    func stopContinuousRendering() {
        continuousRendering = false
        requestFrame()
    }

    func fitDocument() {
        editorScene.fitDocument()
        requestFrame()
    }

    func zoomBy(_ multiplier: Float) {
        editorScene.zoom(
            multiplier: multiplier,
            aroundScreenX: Float(bounds.midX),
            screenY: Float(bounds.midY)
        )
        requestFrame()
    }

    func metalDisplayLink(_ link: CAMetalDisplayLink, needsUpdate update: CAMetalDisplayLink.Update) {
        guard frameRequested || continuousRendering else {
            link.isPaused = true
            return
        }
        frameRequested = false
        editorScene.prepareSceneIfNeeded()

        do {
            let encoded = try editorScene.renderer.encodeFrame(
                texture: update.drawable.texture,
                camera: editorScene.camera,
                backingScale: Float(metalLayer.contentsScale)
            )
            encoded.commandBuffer.commit()
            update.drawable.present()
            reportedFrameCounter += 1
            if !continuousRendering || reportedFrameCounter == 1 || reportedFrameCounter % 30 == 0 {
                frameStatusHandler?(editorScene.status(cpuEncodeNanoseconds: encoded.cpuEncodeNanoseconds))
            }
        } catch {
            continuousRendering = false
            link.isPaused = true
            Swift.print("Figmig Metal frame failed: \(error.localizedDescription)")
        }
    }

    override func mouseDown(with event: NSEvent) {
        let point = convert(event.locationInWindow, from: nil)
        _ = editorScene.select(screenX: Float(point.x), screenY: Float(point.y))
        requestFrame()
    }

    override func rightMouseDown(with event: NSEvent) {
        lastDragLocation = convert(event.locationInWindow, from: nil)
        requestFrame(continuous: true)
    }

    override func rightMouseDragged(with event: NSEvent) {
        let location = convert(event.locationInWindow, from: nil)
        if let previous = lastDragLocation {
            editorScene.pan(
                screenDeltaX: Float(location.x - previous.x),
                screenDeltaY: Float(location.y - previous.y)
            )
        }
        lastDragLocation = location
        requestFrame(continuous: true)
    }

    override func rightMouseUp(with event: NSEvent) {
        lastDragLocation = nil
        stopContinuousRendering()
    }

    override func scrollWheel(with event: NSEvent) {
        if event.modifierFlags.contains(.control) || event.modifierFlags.contains(.command) {
            let point = convert(event.locationInWindow, from: nil)
            let multiplier = exp(Float(-event.scrollingDeltaY) * 0.012)
            editorScene.zoom(multiplier: multiplier, aroundScreenX: Float(point.x), screenY: Float(point.y))
        } else {
            editorScene.pan(
                screenDeltaX: Float(event.scrollingDeltaX),
                screenDeltaY: Float(event.scrollingDeltaY)
            )
        }
        requestFrame(continuous: event.phase != .ended && event.momentumPhase != .ended)
        if event.phase == .ended || event.momentumPhase == .ended {
            stopContinuousRendering()
        }
    }

    override func magnify(with event: NSEvent) {
        let point = convert(event.locationInWindow, from: nil)
        editorScene.zoom(
            multiplier: max(0.1, 1 + Float(event.magnification)),
            aroundScreenX: Float(point.x),
            screenY: Float(point.y)
        )
        requestFrame(continuous: event.phase != .ended)
        if event.phase == .ended {
            stopContinuousRendering()
        }
    }

    deinit {
        metalDisplayLink?.invalidate()
    }

    private func configureMetalLayer() {
        metalLayer.device = editorScene.renderer.device
        metalLayer.pixelFormat = MetalSceneRenderer.pixelFormat
        metalLayer.framebufferOnly = true
        metalLayer.isOpaque = true
        metalLayer.maximumDrawableCount = 3
        metalLayer.allowsNextDrawableTimeout = true
        metalLayer.contentsGravity = .resize
    }

    private func configureDisplayLink() {
        let displayLink = CAMetalDisplayLink(metalLayer: metalLayer)
        displayLink.delegate = self
        displayLink.preferredFrameLatency = 1
        displayLink.preferredFrameRateRange = CAFrameRateRange(
            minimum: 30,
            maximum: 120,
            preferred: 120
        )
        displayLink.add(to: .main, forMode: .common)
        displayLink.isPaused = false
        metalDisplayLink = displayLink
    }

    private func updateDrawableSize() {
        let scale = window?.backingScaleFactor ?? NSScreen.main?.backingScaleFactor ?? 1
        metalLayer.contentsScale = scale
        metalLayer.drawableSize = CGSize(
            width: max(bounds.width * scale, 1),
            height: max(bounds.height * scale, 1)
        )
        editorScene.resizeViewport(width: Float(bounds.width), height: Float(bounds.height))
    }
}
