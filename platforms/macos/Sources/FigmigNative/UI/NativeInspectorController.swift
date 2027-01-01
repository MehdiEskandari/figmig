import AppKit

public enum NativeInspectorTab: String, Sendable { case design, prototype }

public enum NativeInspectorVisualSpec {
    public static let width: CGFloat = 241
    public static let toolbarHeight: CGFloat = 48
    public static let tabsRowHeight: CGFloat = 32
    public static let tabHeight: CGFloat = 24
    public static let sectionRowHeight: CGFloat = 32
    public static let controlHeight: CGFloat = 24
    public static let sectionHorizontalPadding: CGFloat = 16
    public static let pageSectionHeight: CGFloat = 85
    public static let styleRowHeight: CGFloat = 26
    public static let panelBackground = NativeWebChromeTokens.panel
    public static let panelSurface = NativeWebChromeTokens.surface
    public static let panelText = NSColor.white
    public static let panelTextSecondary = NativeWebChromeTokens.secondaryText
    public static let panelTextMuted = NativeWebChromeTokens.mutedText
    public static let panelBorder = NSColor.black.withAlphaComponent(0.28)
    public static let panelBorderSoft = NSColor.white.withAlphaComponent(0.06)
}

/// Native static first-pass of the page-selected Design inspector. The retained
/// table remains as a typed-model compatibility surface, but visible chrome is
/// the measured Web hierarchy below rather than generic platform controls.
public final class NativeInspectorController: NSObject, NSTableViewDataSource {
    public let view = NSView(frame: .zero)
    public let scrollView = NSScrollView(frame: .zero)
    public let tableView = NSTableView(frame: .zero)
    public let designTabButton = NativeHoverButton(title: "Design", target: nil, action: nil)
    public let prototypeTabButton = NativeHoverButton(title: "Prototype", target: nil, action: nil)
    public let zoomButton = NativeHoverButton(title: "7%", target: nil, action: nil)
    public let shareButton = NativeHoverButton(title: "Share", target: nil, action: nil)

    public var onEdit: ((NativeInspectorEdit) -> Void)?
    public var onSelectionChanged: ((String?) -> Void)?
    public var onTabChanged: ((NativeInspectorTab) -> Void)?
    public private(set) var selectedTab: NativeInspectorTab = .design
    public private(set) var snapshot: NativeInspectorSnapshot

    private let headerView = NSView(frame: .zero)
    private let toolbarView = NSView(frame: .zero)
    private let tabsRowView = NSView(frame: .zero)
    private let contentView = NativeFlippedInspectorContentView(frame: .zero)
    private var collapsedSectionIDs = Set<String>()
    private var visibleRows: [NativeInspectorRowSnapshot] = []

    public init(snapshot: NativeInspectorSnapshot = NativeInspectorSnapshot(generation: 0, rows: [])) {
        self.snapshot = snapshot
        super.init()
        rebuildVisibleRows()
        configureTableCompatibility()
        configureHierarchy()
    }

    public func setSnapshot(_ snapshot: NativeInspectorSnapshot) {
        self.snapshot = snapshot
        rebuildVisibleRows()
        tableView.reloadData()
    }

    public func setActiveTab(_ tab: NativeInspectorTab) {
        guard selectedTab != tab else { return }
        selectedTab = tab
        updateTabs()
        onTabChanged?(tab)
    }

    public func setSectionExpanded(_ identifier: String, expanded: Bool) {
        if expanded { collapsedSectionIDs.remove(identifier) } else { collapsedSectionIDs.insert(identifier) }
        rebuildVisibleRows()
        tableView.reloadData()
    }

    public func isSectionExpanded(_ identifier: String) -> Bool { !collapsedSectionIDs.contains(identifier) }
    public func numberOfRows(in tableView: NSTableView) -> Int { visibleRows.count }

    private func configureTableCompatibility() {
        let column = NSTableColumn(identifier: NSUserInterfaceItemIdentifier("FigmigNativeInspectorColumn"))
        tableView.addTableColumn(column)
        tableView.headerView = nil
        tableView.dataSource = self
    }

    private func configureHierarchy() {
        view.translatesAutoresizingMaskIntoConstraints = false
        view.wantsLayer = true
        view.layer?.backgroundColor = NativeInspectorVisualSpec.panelBackground.cgColor
        view.setAccessibilityElement(true)
        view.setAccessibilityRole(.group)
        view.setAccessibilityLabel("Inspector")
        [headerView, toolbarView, tabsRowView, scrollView].forEach { $0.translatesAutoresizingMaskIntoConstraints = false }
        headerView.wantsLayer = true
        headerView.layer?.backgroundColor = NativeInspectorVisualSpec.panelBackground.cgColor
        configureToolbar()
        configureTabs()
        headerView.addSubview(toolbarView)
        headerView.addSubview(tabsRowView)
        view.addSubview(headerView)

        scrollView.borderType = .noBorder
        scrollView.drawsBackground = true
        scrollView.backgroundColor = NativeInspectorVisualSpec.panelBackground
        scrollView.hasVerticalScroller = true
        scrollView.autohidesScrollers = true
        scrollView.scrollerStyle = .overlay
        contentView.translatesAutoresizingMaskIntoConstraints = false
        contentView.wantsLayer = true
        contentView.layer?.backgroundColor = NativeInspectorVisualSpec.panelBackground.cgColor
        scrollView.documentView = contentView
        view.addSubview(scrollView)
        configureInspectorContent()

        let leftBorder = NSView(frame: .zero)
        leftBorder.translatesAutoresizingMaskIntoConstraints = false
        leftBorder.wantsLayer = true
        leftBorder.layer?.backgroundColor = NativeInspectorVisualSpec.panelBorder.cgColor
        view.addSubview(leftBorder)
        NSLayoutConstraint.activate([
            headerView.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 1),
            headerView.trailingAnchor.constraint(equalTo: view.trailingAnchor), headerView.topAnchor.constraint(equalTo: view.topAnchor),
            headerView.heightAnchor.constraint(equalToConstant: 80),
            toolbarView.leadingAnchor.constraint(equalTo: headerView.leadingAnchor), toolbarView.trailingAnchor.constraint(equalTo: headerView.trailingAnchor),
            toolbarView.topAnchor.constraint(equalTo: headerView.topAnchor), toolbarView.heightAnchor.constraint(equalToConstant: 48),
            tabsRowView.leadingAnchor.constraint(equalTo: headerView.leadingAnchor), tabsRowView.trailingAnchor.constraint(equalTo: headerView.trailingAnchor),
            tabsRowView.topAnchor.constraint(equalTo: toolbarView.bottomAnchor), tabsRowView.heightAnchor.constraint(equalToConstant: 32),
            scrollView.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 1), scrollView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            scrollView.topAnchor.constraint(equalTo: headerView.bottomAnchor, constant: 1), scrollView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            leftBorder.leadingAnchor.constraint(equalTo: view.leadingAnchor), leftBorder.topAnchor.constraint(equalTo: view.topAnchor),
            leftBorder.bottomAnchor.constraint(equalTo: view.bottomAnchor), leftBorder.widthAnchor.constraint(equalToConstant: 1),
            contentView.widthAnchor.constraint(equalTo: scrollView.contentView.widthAnchor),
        ])
    }

    private func configureToolbar() {
        toolbarView.wantsLayer = true
        toolbarView.layer?.backgroundColor = NativeInspectorVisualSpec.panelBackground.cgColor
        let avatar = NSTextField(labelWithString: "M")
        avatar.alignment = .center
        avatar.font = NativeWebChromeTokens.font(size: 9, weight: .semibold)
        avatar.textColor = .white
        avatar.wantsLayer = true
        avatar.layer?.backgroundColor = NSColor(calibratedRed: 0.29, green: 0.72, blue: 0.48, alpha: 1).cgColor
        avatar.layer?.cornerRadius = 12
        avatar.translatesAutoresizingMaskIntoConstraints = false
        let profileChevron = iconButton(NativeWebIconCatalog.chevronDown, label: "Profile menu", width: 16, iconSize: 16)
        let profile = NSStackView(views: [avatar, profileChevron])
        profile.orientation = .horizontal; profile.alignment = .centerY; profile.spacing = 2; profile.translatesAutoresizingMaskIntoConstraints = false
        let present = iconButton(NativeWebIconCatalog.present, label: "Present", width: 40)
        let presentChevron = iconButton(NativeWebIconCatalog.chevronDown, label: "Prototype view", width: 16)
        let presentGroup = NSStackView(views: [present, presentChevron])
        presentGroup.orientation = .horizontal; presentGroup.alignment = .centerY; presentGroup.spacing = 1
        shareButton.font = NativeWebChromeTokens.font(size: 11, weight: .medium)
        shareButton.isBordered = false; shareButton.contentTintColor = .white
        shareButton.restingBackground = NativeWebChromeTokens.accent; shareButton.hoverBackground = NativeWebChromeTokens.accent.highlight(withLevel: 0.08) ?? NativeWebChromeTokens.accent
        shareButton.radius = 5; shareButton.translatesAutoresizingMaskIntoConstraints = false
        let actions = NSStackView(views: [presentGroup, shareButton])
        actions.orientation = .horizontal; actions.alignment = .centerY; actions.spacing = 8; actions.translatesAutoresizingMaskIntoConstraints = false
        toolbarView.addSubview(profile); toolbarView.addSubview(actions)
        NSLayoutConstraint.activate([
            profile.leadingAnchor.constraint(equalTo: toolbarView.leadingAnchor, constant: 8), profile.centerYAnchor.constraint(equalTo: toolbarView.centerYAnchor),
            avatar.widthAnchor.constraint(equalToConstant: 24), avatar.heightAnchor.constraint(equalToConstant: 24),
            actions.trailingAnchor.constraint(equalTo: toolbarView.trailingAnchor, constant: -4), actions.centerYAnchor.constraint(equalTo: toolbarView.centerYAnchor),
            present.widthAnchor.constraint(equalToConstant: 40), present.heightAnchor.constraint(equalToConstant: 32),
            presentChevron.widthAnchor.constraint(equalToConstant: 16), presentChevron.heightAnchor.constraint(equalToConstant: 32),
            shareButton.widthAnchor.constraint(equalToConstant: 54), shareButton.heightAnchor.constraint(equalToConstant: 32),
        ])
    }

    private func configureTabs() {
        for button in [designTabButton, prototypeTabButton] {
            button.isBordered = false; button.font = NativeWebChromeTokens.font(size: 11, weight: .medium)
            button.contentTintColor = .white; button.radius = 6; button.translatesAutoresizingMaskIntoConstraints = false
        }
        designTabButton.target = self; designTabButton.action = #selector(selectDesign)
        prototypeTabButton.target = self; prototypeTabButton.action = #selector(selectPrototype)
        designTabButton.widthAnchor.constraint(equalToConstant: 53).isActive = true
        prototypeTabButton.widthAnchor.constraint(equalToConstant: 68).isActive = true
        let tabs = NSStackView(views: [designTabButton, prototypeTabButton])
        tabs.orientation = .horizontal; tabs.alignment = .centerY; tabs.spacing = 4; tabs.translatesAutoresizingMaskIntoConstraints = false
        zoomButton.isBordered = false; zoomButton.font = NativeWebChromeTokens.font(size: 11, weight: .medium)
        zoomButton.contentTintColor = .white; zoomButton.radius = 6; zoomButton.translatesAutoresizingMaskIntoConstraints = false
        tabsRowView.addSubview(tabs); tabsRowView.addSubview(zoomButton)
        NSLayoutConstraint.activate([
            tabs.leadingAnchor.constraint(equalTo: tabsRowView.leadingAnchor, constant: 8), tabs.centerYAnchor.constraint(equalTo: tabsRowView.centerYAnchor),
            designTabButton.heightAnchor.constraint(equalToConstant: 24), prototypeTabButton.heightAnchor.constraint(equalToConstant: 24),
            zoomButton.trailingAnchor.constraint(equalTo: tabsRowView.trailingAnchor, constant: -8), zoomButton.centerYAnchor.constraint(equalTo: tabsRowView.centerYAnchor),
            zoomButton.widthAnchor.constraint(equalToConstant: 52), zoomButton.heightAnchor.constraint(equalToConstant: 24),
        ])
        updateTabs()
    }

    private func configureInspectorContent() {
        let stack = NSStackView(frame: .zero)
        stack.orientation = .vertical; stack.alignment = .width; stack.spacing = 0; stack.translatesAutoresizingMaskIntoConstraints = false
        contentView.addSubview(stack)
        stack.addArrangedSubview(pageSection())
        stack.addArrangedSubview(separator())
        stack.addArrangedSubview(headerRow("Styles", action: "+", height: 48, weight: .semibold))
        stack.addArrangedSubview(headerRow("Text styles", action: "+", height: 32))
        stack.addArrangedSubview(folderRow("Body"))
        stack.addArrangedSubview(textStyleRow("Button", meta: "· 18/150"))
        stack.addArrangedSubview(textStyleRow("H1 - playground", meta: "· 72/72"))
        stack.addArrangedSubview(headerRow("Color styles", action: "+", height: 40))
        stack.addArrangedSubview(folderRow("Accent colors"))
        stack.addArrangedSubview(folderRow("Background"))
        ["Black   · 1/6", "Black   · 2/6", "Black   · 3/6", "Black   · 4/6", "Black   · 5/6", "Black   · 6/6", "Black 40%", "Black 8", "Black 80%"].forEach { stack.addArrangedSubview(colorStyleRow($0, color: .black)) }
        stack.addArrangedSubview(colorStyleRow("Blue", color: NSColor(calibratedRed: 0.30, green: 0.31, blue: 1, alpha: 1)))
        stack.addArrangedSubview(colorStyleRow("creating", color: NSColor(calibratedRed: 1, green: 0.72, blue: 0.12, alpha: 1)))
        stack.addArrangedSubview(folderRow("Dark"))
        stack.addArrangedSubview(colorStyleRow("green", color: NSColor(calibratedRed: 0.27, green: 0.84, blue: 0.60, alpha: 1)))
        stack.addArrangedSubview(colorStyleRow("Product Blue", color: NSColor(calibratedRed: 0.05, green: 0.68, blue: 0.93, alpha: 1)))
        stack.addArrangedSubview(folderRow("UI"))
        ["White   · 1/3", "White   · 2/3", "White   · 3/3"].forEach { stack.addArrangedSubview(colorStyleRow($0, color: .white)) }
        stack.addArrangedSubview(folderRow("video brand"))
        stack.addArrangedSubview(folderRow("updated brand"))
        stack.addArrangedSubview(headerRow("Effect styles", action: "+", height: 40))
        stack.addArrangedSubview(headerRow("Layout guide styles", action: "+", height: 40))
        stack.addArrangedSubview(headerRow("Export", action: "+", height: 40, weight: .semibold))
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: contentView.leadingAnchor), stack.trailingAnchor.constraint(equalTo: contentView.trailingAnchor),
            stack.topAnchor.constraint(equalTo: contentView.topAnchor), stack.bottomAnchor.constraint(equalTo: contentView.bottomAnchor),
            contentView.heightAnchor.constraint(equalTo: stack.heightAnchor),
        ])
    }

    private func pageSection() -> NSView {
        let root = NSView(frame: .zero); root.translatesAutoresizingMaskIntoConstraints = false
        let header = headerRow("Page", action: "⌁", height: 40, weight: .semibold)
        let swatch = NSView(frame: .zero); swatch.wantsLayer = true; swatch.layer?.backgroundColor = NativeWebChromeTokens.canvas.cgColor; swatch.layer?.cornerRadius = 3; swatch.translatesAutoresizingMaskIntoConstraints = false
        let value = NSTextField(labelWithString: "444444                 100    %"); value.font = NativeWebChromeTokens.font(); value.textColor = .white; value.translatesAutoresizingMaskIntoConstraints = false
        let field = NSView(frame: .zero); field.wantsLayer = true; field.layer?.backgroundColor = NativeWebChromeTokens.surface.cgColor; field.layer?.cornerRadius = 5; field.translatesAutoresizingMaskIntoConstraints = false
        field.addSubview(swatch); field.addSubview(value)
        let eye = iconButton(NativeWebIconCatalog.eye, label: "Hide page background", width: 24)
        root.addSubview(header); root.addSubview(field); root.addSubview(eye)
        NSLayoutConstraint.activate([
            root.heightAnchor.constraint(equalToConstant: 85), header.leadingAnchor.constraint(equalTo: root.leadingAnchor), header.trailingAnchor.constraint(equalTo: root.trailingAnchor), header.topAnchor.constraint(equalTo: root.topAnchor),
            field.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: 16), field.topAnchor.constraint(equalTo: header.bottomAnchor), field.widthAnchor.constraint(equalToConstant: 184), field.heightAnchor.constraint(equalToConstant: 24),
            swatch.leadingAnchor.constraint(equalTo: field.leadingAnchor, constant: 6), swatch.centerYAnchor.constraint(equalTo: field.centerYAnchor), swatch.widthAnchor.constraint(equalToConstant: 16), swatch.heightAnchor.constraint(equalToConstant: 16),
            value.leadingAnchor.constraint(equalTo: swatch.trailingAnchor, constant: 6), value.centerYAnchor.constraint(equalTo: field.centerYAnchor),
            eye.leadingAnchor.constraint(equalTo: field.trailingAnchor, constant: 8), eye.centerYAnchor.constraint(equalTo: field.centerYAnchor), eye.widthAnchor.constraint(equalToConstant: 24), eye.heightAnchor.constraint(equalToConstant: 24),
        ])
        return root
    }

    private func headerRow(_ title: String, action: String, height: CGFloat, weight: NSFont.Weight = .regular) -> NSView {
        let row = NSView(frame: .zero); row.translatesAutoresizingMaskIntoConstraints = false
        let label = NSTextField(labelWithString: title); label.font = NativeWebChromeTokens.font(weight: weight); label.textColor = .white; label.translatesAutoresizingMaskIntoConstraints = false
        let actionLabel = NSTextField(labelWithString: action); actionLabel.font = NativeWebChromeTokens.font(size: 16, weight: .light); actionLabel.textColor = .white; actionLabel.alignment = .center; actionLabel.translatesAutoresizingMaskIntoConstraints = false
        row.addSubview(label); row.addSubview(actionLabel)
        NSLayoutConstraint.activate([row.heightAnchor.constraint(equalToConstant: height), label.leadingAnchor.constraint(equalTo: row.leadingAnchor, constant: 16), label.centerYAnchor.constraint(equalTo: row.centerYAnchor), actionLabel.trailingAnchor.constraint(equalTo: row.trailingAnchor, constant: -8), actionLabel.centerYAnchor.constraint(equalTo: row.centerYAnchor), actionLabel.widthAnchor.constraint(equalToConstant: 24)])
        return row
    }

    private func folderRow(_ title: String) -> NSView { textRow("›", title, meta: nil, dot: nil, height: 26) }
    private func textStyleRow(_ title: String, meta: String) -> NSView { textRow("T", title, meta: meta, dot: nil, height: 26) }
    private func colorStyleRow(_ title: String, color: NSColor) -> NSView { textRow("", title, meta: nil, dot: color, height: 26) }

    private func textRow(_ icon: String, _ title: String, meta: String?, dot: NSColor?, height: CGFloat) -> NSView {
        let row = NSView(frame: .zero); row.translatesAutoresizingMaskIntoConstraints = false
        let iconLabel = NSTextField(labelWithString: icon); iconLabel.font = NativeWebChromeTokens.font(size: 11); iconLabel.textColor = icon == "T" ? .white : NativeWebChromeTokens.secondaryText; iconLabel.alignment = .center; iconLabel.translatesAutoresizingMaskIntoConstraints = false
        if let dot { iconLabel.stringValue = ""; iconLabel.wantsLayer = true; iconLabel.layer?.backgroundColor = dot.cgColor; iconLabel.layer?.cornerRadius = 8 }
        let titleLabel = NSTextField(labelWithString: title); titleLabel.font = NativeWebChromeTokens.font(); titleLabel.textColor = .white; titleLabel.translatesAutoresizingMaskIntoConstraints = false
        let metaLabel = NSTextField(labelWithString: meta ?? ""); metaLabel.font = NativeWebChromeTokens.font(); metaLabel.textColor = NativeWebChromeTokens.mutedText; metaLabel.translatesAutoresizingMaskIntoConstraints = false
        row.addSubview(iconLabel); row.addSubview(titleLabel); row.addSubview(metaLabel)
        NSLayoutConstraint.activate([row.heightAnchor.constraint(equalToConstant: height), iconLabel.leadingAnchor.constraint(equalTo: row.leadingAnchor, constant: 16), iconLabel.centerYAnchor.constraint(equalTo: row.centerYAnchor), iconLabel.widthAnchor.constraint(equalToConstant: 16), iconLabel.heightAnchor.constraint(equalToConstant: 16), titleLabel.leadingAnchor.constraint(equalTo: iconLabel.trailingAnchor, constant: 8), titleLabel.centerYAnchor.constraint(equalTo: row.centerYAnchor), metaLabel.leadingAnchor.constraint(equalTo: titleLabel.trailingAnchor, constant: 6), metaLabel.centerYAnchor.constraint(equalTo: row.centerYAnchor)])
        return row
    }

    private func separator() -> NSView { let v = NSView(frame: .zero); v.wantsLayer = true; v.layer?.backgroundColor = NativeInspectorVisualSpec.panelBorder.cgColor; v.translatesAutoresizingMaskIntoConstraints = false; v.heightAnchor.constraint(equalToConstant: 1).isActive = true; return v }

    private func iconButton(_ svg: String, label: String, width: CGFloat, iconSize: CGFloat = 24) -> NativeHoverButton {
        let button = NativeHoverButton(title: "", target: nil, action: nil)
        button.isBordered = false; button.imagePosition = .imageOnly; button.imageScaling = .scaleProportionallyDown
        button.image = NativeWebIconCatalog.image(svg, description: label, size: NSSize(width: iconSize, height: iconSize)); button.contentTintColor = .white
        button.hoverBackground = NativeWebChromeTokens.surface; button.radius = 6; button.setAccessibilityLabel(label); button.translatesAutoresizingMaskIntoConstraints = false
        button.widthAnchor.constraint(equalToConstant: width).isActive = true
        return button
    }

    private func rebuildVisibleRows() {
        visibleRows.removeAll(keepingCapacity: true)
        var expanded = true
        for row in snapshot.rows {
            if case let .section(identifier, _) = row { expanded = isSectionExpanded(identifier); visibleRows.append(row) }
            else if expanded { visibleRows.append(row) }
        }
    }

    private func updateTabs() {
        designTabButton.restingBackground = selectedTab == .design ? NativeInspectorVisualSpec.panelSurface : .clear
        prototypeTabButton.restingBackground = selectedTab == .prototype ? NativeInspectorVisualSpec.panelSurface : .clear
        designTabButton.selected = selectedTab == .design
        prototypeTabButton.selected = selectedTab == .prototype
        designTabButton.selectedBackground = NativeInspectorVisualSpec.panelSurface
        prototypeTabButton.selectedBackground = NativeInspectorVisualSpec.panelSurface
        designTabButton.setAccessibilitySelected(selectedTab == .design)
        prototypeTabButton.setAccessibilitySelected(selectedTab == .prototype)
    }

    @objc private func selectDesign() { setActiveTab(.design) }
    @objc private func selectPrototype() { setActiveTab(.prototype) }
}

private final class NativeFlippedInspectorContentView: NSView {
    override var isFlipped: Bool { true }
}
