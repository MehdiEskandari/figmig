import AppKit

public enum NativeWorkspaceLayout {
    public static let headerHeight: CGFloat = 0
    public static let statusHeight: CGFloat = 0
    public static let leftRailWidth: CGFloat = 57
    public static let leftSidebarWidth: CGFloat = 240
    public static let leftPaneWidth: CGFloat = leftRailWidth + leftSidebarWidth + dividerThickness
    public static let rightPaneWidth: CGFloat = 241
    public static let fileHeaderHeight: CGFloat = 64
    public static let floatingToolbarWidth: CGFloat = 512
    public static let floatingToolbarHeight: CGFloat = 48
    public static let floatingToolbarBottomInset: CGFloat = 12
    public static let minimumCanvasWidth: CGFloat = 320
    public static let minimumCanvasHeight: CGFloat = 220
    public static let dividerThickness: CGFloat = 1
}

public enum NativeWorkspacePane: CaseIterable { case left, right }

@MainActor
public final class NativeWorkspaceController: NSViewController {
    public let canvasView: NSView
    public let canvasContainer = NSView(frame: .zero)
    public let leftPaneContainer = NSView(frame: .zero)
    public let rightPaneContainer = NSView(frame: .zero)
    public let headerView = NSView(frame: .zero)
    public let statusBarView = NSView(frame: .zero)
    public let leftRailView = NSView(frame: .zero)
    public let leftSidebarView = NSView(frame: .zero)
    public let fileHeaderView = NSView(frame: .zero)
    public let leftPaneContentHost = NSView(frame: .zero)
    public let rightPaneContentHost = NSView(frame: .zero)

    public private(set) var leftPaneCollapsed = false
    public private(set) var rightPaneCollapsed = false
    public var onPaneVisibilityChanged: ((NativeWorkspacePane, Bool) -> Void)?

    private let workspaceTitleLabel = NSTextField(labelWithString: "Videos in prototypes playground (Community)")
    private lazy var leftWidth = leftPaneContainer.widthAnchor.constraint(equalToConstant: NativeWorkspaceLayout.leftPaneWidth)
    private lazy var rightWidth = rightPaneContainer.widthAnchor.constraint(equalToConstant: NativeWorkspaceLayout.rightPaneWidth)
    private weak var floatingToolbarView: NSView?

    public init(canvasView: NSView, leftPaneView: NSView? = nil, rightPaneView: NSView? = nil) {
        self.canvasView = canvasView
        super.init(nibName: nil, bundle: nil)
        if let leftPaneView { install(contentView: leftPaneView, in: .left) }
        if let rightPaneView { install(contentView: rightPaneView, in: .right) }
    }

    @available(*, unavailable) required init?(coder: NSCoder) { nil }

    public override func loadView() {
        view = NSView(frame: .zero)
        view.wantsLayer = true
        view.layer?.backgroundColor = NativeWebChromeTokens.canvas.cgColor
        configureLeftChrome()
        configureCanvas()
        configureRightPane()
        installLayout()
    }

    public func install(contentView: NSView, in pane: NativeWorkspacePane) {
        let host = pane == .left ? leftPaneContentHost : rightPaneContentHost
        host.subviews.forEach { $0.removeFromSuperview() }
        contentView.translatesAutoresizingMaskIntoConstraints = false
        host.addSubview(contentView)
        NSLayoutConstraint.activate([
            contentView.leadingAnchor.constraint(equalTo: host.leadingAnchor),
            contentView.trailingAnchor.constraint(equalTo: host.trailingAnchor),
            contentView.topAnchor.constraint(equalTo: host.topAnchor),
            contentView.bottomAnchor.constraint(equalTo: host.bottomAnchor),
        ])
    }

    public func setPaneCollapsed(_ pane: NativeWorkspacePane, collapsed: Bool) {
        switch pane {
        case .left:
            guard leftPaneCollapsed != collapsed else { return }
            leftPaneCollapsed = collapsed
            leftPaneContainer.isHidden = collapsed
            leftWidth.constant = collapsed ? 0 : NativeWorkspaceLayout.leftPaneWidth
        case .right:
            guard rightPaneCollapsed != collapsed else { return }
            rightPaneCollapsed = collapsed
            rightPaneContainer.isHidden = collapsed
            rightWidth.constant = collapsed ? 0 : NativeWorkspaceLayout.rightPaneWidth
        }
        onPaneVisibilityChanged?(pane, !collapsed)
    }

    public func togglePane(_ pane: NativeWorkspacePane) {
        setPaneCollapsed(pane, collapsed: pane == .left ? !leftPaneCollapsed : !rightPaneCollapsed)
    }

    public func setWorkspaceTitle(_ title: String) { workspaceTitleLabel.stringValue = title }
    public func setStatusText(_ text: String) {}

    public func installFloatingToolbar(_ toolbarView: NSView) {
        floatingToolbarView?.removeFromSuperview()
        floatingToolbarView = toolbarView
        toolbarView.translatesAutoresizingMaskIntoConstraints = false
        toolbarView.wantsLayer = true
        toolbarView.layer?.zPosition = 100
        canvasContainer.addSubview(toolbarView, positioned: .above, relativeTo: canvasView)
        NSLayoutConstraint.activate([
            toolbarView.widthAnchor.constraint(equalToConstant: NativeWorkspaceLayout.floatingToolbarWidth),
            toolbarView.heightAnchor.constraint(equalToConstant: NativeWorkspaceLayout.floatingToolbarHeight),
            toolbarView.centerXAnchor.constraint(equalTo: canvasContainer.centerXAnchor),
            toolbarView.bottomAnchor.constraint(equalTo: canvasContainer.bottomAnchor, constant: -NativeWorkspaceLayout.floatingToolbarBottomInset),
        ])
    }

    private func configureLeftChrome() {
        leftPaneContainer.wantsLayer = true
        leftPaneContainer.layer?.backgroundColor = NativeWebChromeTokens.panel.cgColor
        leftRailView.wantsLayer = true
        leftRailView.layer?.backgroundColor = NativeWebChromeTokens.panel.cgColor
        leftRailView.layer?.borderWidth = 0
        leftSidebarView.wantsLayer = true
        leftSidebarView.layer?.backgroundColor = NativeWebChromeTokens.panel.cgColor
        configureRailItems()
        configureFileHeader()

        [leftRailView, leftSidebarView, fileHeaderView, leftPaneContentHost].forEach { $0.translatesAutoresizingMaskIntoConstraints = false }
        leftPaneContainer.addSubview(leftRailView)
        leftPaneContainer.addSubview(leftSidebarView)
        leftSidebarView.addSubview(fileHeaderView)
        leftSidebarView.addSubview(leftPaneContentHost)
        let divider = NSView(frame: .zero)
        divider.translatesAutoresizingMaskIntoConstraints = false
        divider.wantsLayer = true
        divider.layer?.backgroundColor = NativeWebChromeTokens.divider.cgColor
        leftPaneContainer.addSubview(divider)
        NSLayoutConstraint.activate([
            leftRailView.leadingAnchor.constraint(equalTo: leftPaneContainer.leadingAnchor),
            leftRailView.topAnchor.constraint(equalTo: leftPaneContainer.topAnchor),
            leftRailView.bottomAnchor.constraint(equalTo: leftPaneContainer.bottomAnchor),
            leftRailView.widthAnchor.constraint(equalToConstant: NativeWorkspaceLayout.leftRailWidth),
            leftSidebarView.leadingAnchor.constraint(equalTo: leftRailView.trailingAnchor),
            leftSidebarView.topAnchor.constraint(equalTo: leftPaneContainer.topAnchor),
            leftSidebarView.bottomAnchor.constraint(equalTo: leftPaneContainer.bottomAnchor),
            leftSidebarView.widthAnchor.constraint(equalToConstant: NativeWorkspaceLayout.leftSidebarWidth),
            divider.leadingAnchor.constraint(equalTo: leftSidebarView.trailingAnchor),
            divider.topAnchor.constraint(equalTo: leftPaneContainer.topAnchor),
            divider.bottomAnchor.constraint(equalTo: leftPaneContainer.bottomAnchor),
            divider.widthAnchor.constraint(equalToConstant: 1),
            fileHeaderView.leadingAnchor.constraint(equalTo: leftSidebarView.leadingAnchor),
            fileHeaderView.trailingAnchor.constraint(equalTo: leftSidebarView.trailingAnchor),
            fileHeaderView.topAnchor.constraint(equalTo: leftSidebarView.topAnchor),
            fileHeaderView.heightAnchor.constraint(equalToConstant: NativeWorkspaceLayout.fileHeaderHeight),
            leftPaneContentHost.leadingAnchor.constraint(equalTo: leftSidebarView.leadingAnchor),
            leftPaneContentHost.trailingAnchor.constraint(equalTo: leftSidebarView.trailingAnchor),
            leftPaneContentHost.topAnchor.constraint(equalTo: fileHeaderView.bottomAnchor),
            leftPaneContentHost.bottomAnchor.constraint(equalTo: leftSidebarView.bottomAnchor),
        ])
    }

    private func configureRailItems() {
        let main = railButton(title: "", icon: NativeWebIconCatalog.main, selected: false, height: 40)
        main.setAccessibilityLabel("Main menu")
        let separator = NSView(frame: .zero)
        separator.wantsLayer = true
        separator.layer?.backgroundColor = NativeWebChromeTokens.divider.cgColor
        separator.translatesAutoresizingMaskIntoConstraints = false
        separator.heightAnchor.constraint(equalToConstant: 1).isActive = true
        separator.widthAnchor.constraint(equalToConstant: 24).isActive = true
        let items = [
            railButton(title: "File", icon: NativeWebIconCatalog.file, selected: true),
            railButton(title: "Agents", icon: NativeWebIconCatalog.agents),
            railButton(title: "Assets", icon: NativeWebIconCatalog.assets),
            railButton(title: "Tools", icon: NativeWebIconCatalog.tools),
        ]
        let secondSeparator = NSView(frame: .zero)
        secondSeparator.wantsLayer = true
        secondSeparator.layer?.backgroundColor = NativeWebChromeTokens.divider.cgColor
        secondSeparator.translatesAutoresizingMaskIntoConstraints = false
        secondSeparator.heightAnchor.constraint(equalToConstant: 1).isActive = true
        secondSeparator.widthAnchor.constraint(equalToConstant: 24).isActive = true
        let variables = railButton(title: "Variables", icon: NativeWebIconCatalog.variables)
        let stack = NSStackView(views: [main, separator] + items + [secondSeparator, variables])
        stack.orientation = .vertical
        stack.alignment = .centerX
        stack.spacing = 0
        stack.translatesAutoresizingMaskIntoConstraints = false
        leftRailView.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: leftRailView.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: leftRailView.trailingAnchor),
            stack.topAnchor.constraint(equalTo: leftRailView.topAnchor, constant: 8),
        ])
    }

    private func railButton(title: String, icon: String, selected: Bool = false, height: CGFloat = 56) -> NativeHoverButton {
        let button = NativeHoverButton(title: title, target: nil, action: nil)
        button.translatesAutoresizingMaskIntoConstraints = false
        button.isBordered = false
        button.image = NativeWebIconCatalog.image(icon, description: title)
        button.imagePosition = title.isEmpty ? .imageOnly : .imageAbove
        button.imageScaling = .scaleProportionallyDown
        button.font = NativeWebChromeTokens.font(size: 9, weight: .semibold)
        button.contentTintColor = selected ? NativeWebChromeTokens.selectedRailIcon : .white
        button.selected = selected
        button.selectedBackground = NativeWebChromeTokens.selectedRail
        button.restingBackground = .clear
        button.hoverBackground = NativeWebChromeTokens.surface
        button.radius = 5
        button.setAccessibilityRole(.button)
        button.setAccessibilityLabel(title.isEmpty ? "Main menu" : title)
        NSLayoutConstraint.activate([
            button.widthAnchor.constraint(equalToConstant: title.isEmpty ? 32 : 40),
            button.heightAnchor.constraint(equalToConstant: height),
        ])
        return button
    }

    private func configureFileHeader() {
        fileHeaderView.wantsLayer = true
        fileHeaderView.layer?.backgroundColor = NativeWebChromeTokens.panel.cgColor
        workspaceTitleLabel.font = NativeWebChromeTokens.font(size: 11, weight: .semibold)
        workspaceTitleLabel.textColor = .white
        workspaceTitleLabel.lineBreakMode = .byTruncatingTail
        workspaceTitleLabel.translatesAutoresizingMaskIntoConstraints = false
        let chevron = NSImageView(image: NativeWebIconCatalog.image(NativeWebIconCatalog.chevronDown, size: NSSize(width: 16, height: 16)))
        chevron.contentTintColor = NativeWebChromeTokens.secondaryText
        chevron.translatesAutoresizingMaskIntoConstraints = false
        let minimize = NSButton(title: "◫", target: nil, action: nil)
        minimize.isBordered = false
        minimize.font = NativeWebChromeTokens.font(size: 13)
        minimize.contentTintColor = .white
        minimize.translatesAutoresizingMaskIntoConstraints = false
        let drafts = NSTextField(labelWithString: "Drafts")
        drafts.font = NativeWebChromeTokens.font()
        drafts.textColor = NativeWebChromeTokens.secondaryText
        let free = NSTextField(labelWithString: "Free")
        free.font = NativeWebChromeTokens.font(size: 9, weight: .medium)
        free.textColor = NativeWebChromeTokens.selectedRailIcon
        free.wantsLayer = true
        free.layer?.backgroundColor = NativeWebChromeTokens.selectedRail.cgColor
        free.layer?.cornerRadius = 3
        let meta = NSStackView(views: [drafts, free])
        meta.orientation = .horizontal
        meta.alignment = .centerY
        meta.spacing = 4
        meta.translatesAutoresizingMaskIntoConstraints = false
        fileHeaderView.addSubview(workspaceTitleLabel)
        fileHeaderView.addSubview(chevron)
        fileHeaderView.addSubview(minimize)
        fileHeaderView.addSubview(meta)
        NSLayoutConstraint.activate([
            workspaceTitleLabel.leadingAnchor.constraint(equalTo: fileHeaderView.leadingAnchor, constant: 12),
            workspaceTitleLabel.topAnchor.constraint(equalTo: fileHeaderView.topAnchor, constant: 10),
            workspaceTitleLabel.trailingAnchor.constraint(lessThanOrEqualTo: chevron.leadingAnchor, constant: -4),
            chevron.centerYAnchor.constraint(equalTo: workspaceTitleLabel.centerYAnchor),
            chevron.widthAnchor.constraint(equalToConstant: 16), chevron.heightAnchor.constraint(equalToConstant: 16),
            minimize.trailingAnchor.constraint(equalTo: fileHeaderView.trailingAnchor, constant: -8),
            minimize.centerYAnchor.constraint(equalTo: workspaceTitleLabel.centerYAnchor),
            minimize.widthAnchor.constraint(equalToConstant: 24), minimize.heightAnchor.constraint(equalToConstant: 24),
            meta.leadingAnchor.constraint(equalTo: fileHeaderView.leadingAnchor, constant: 12),
            meta.topAnchor.constraint(equalTo: fileHeaderView.topAnchor, constant: 38),
        ])
    }

    private func configureCanvas() {
        canvasContainer.wantsLayer = true
        canvasContainer.layer?.backgroundColor = NativeWebChromeTokens.canvas.cgColor
        canvasView.translatesAutoresizingMaskIntoConstraints = false
        canvasContainer.addSubview(canvasView)
        NSLayoutConstraint.activate([
            canvasView.leadingAnchor.constraint(equalTo: canvasContainer.leadingAnchor),
            canvasView.trailingAnchor.constraint(equalTo: canvasContainer.trailingAnchor),
            canvasView.topAnchor.constraint(equalTo: canvasContainer.topAnchor),
            canvasView.bottomAnchor.constraint(equalTo: canvasContainer.bottomAnchor),
        ])
    }

    private func configureRightPane() {
        rightPaneContainer.wantsLayer = true
        rightPaneContainer.layer?.backgroundColor = NativeWebChromeTokens.panel.cgColor
        rightPaneContentHost.translatesAutoresizingMaskIntoConstraints = false
        rightPaneContainer.addSubview(rightPaneContentHost)
        NSLayoutConstraint.activate([
            rightPaneContentHost.leadingAnchor.constraint(equalTo: rightPaneContainer.leadingAnchor),
            rightPaneContentHost.trailingAnchor.constraint(equalTo: rightPaneContainer.trailingAnchor),
            rightPaneContentHost.topAnchor.constraint(equalTo: rightPaneContainer.topAnchor),
            rightPaneContentHost.bottomAnchor.constraint(equalTo: rightPaneContainer.bottomAnchor),
        ])
    }

    private func installLayout() {
        [headerView, statusBarView, leftPaneContainer, canvasContainer, rightPaneContainer].forEach { $0.translatesAutoresizingMaskIntoConstraints = false }
        view.addSubview(leftPaneContainer)
        view.addSubview(canvasContainer)
        view.addSubview(rightPaneContainer)
        NSLayoutConstraint.activate([
            leftPaneContainer.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            leftPaneContainer.topAnchor.constraint(equalTo: view.topAnchor),
            leftPaneContainer.bottomAnchor.constraint(equalTo: view.bottomAnchor), leftWidth,
            rightPaneContainer.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            rightPaneContainer.topAnchor.constraint(equalTo: view.topAnchor),
            rightPaneContainer.bottomAnchor.constraint(equalTo: view.bottomAnchor), rightWidth,
            canvasContainer.leadingAnchor.constraint(equalTo: leftPaneContainer.trailingAnchor),
            canvasContainer.trailingAnchor.constraint(equalTo: rightPaneContainer.leadingAnchor),
            canvasContainer.topAnchor.constraint(equalTo: view.topAnchor),
            canvasContainer.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            canvasContainer.widthAnchor.constraint(greaterThanOrEqualToConstant: NativeWorkspaceLayout.minimumCanvasWidth),
        ])
    }
}
