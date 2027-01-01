import AppKit

/// The measured visual contract for the Web editor's left Pages/Layers aside.
public enum NativeLayerAsideVisualTokens {
    public static let panelWidth: CGFloat = 240
    public static let sectionHeaderHeight: CGFloat = 40
    public static let pageTabsHeight: CGFloat = 180
    public static let pageRowHeight: CGFloat = 24
    public static let pagesLayersResizerHeight: CGFloat = 8
    public static let layerRowHeight: CGFloat = 32
    public static let selectionHeight: CGFloat = 24
    public static let rowGap: CGFloat = 4
    public static let indentationPerLevel: CGFloat = 24
    public static let iconSize: CGFloat = 16
    public static let sectionHorizontalPadding: CGFloat = 8
    public static let pageTabsHorizontalPadding: CGFloat = 8

    public static let panelBackground = NSColor(calibratedWhite: 44 / 255, alpha: 1)
    public static let divider = NSColor(calibratedWhite: 68 / 255, alpha: 1)
    public static let text = NSColor.white
    public static let secondaryText = NSColor.white.withAlphaComponent(0.698)
    public static let icon = NSColor.white.withAlphaComponent(0.4)
    public static let hoverBackground = NSColor.white.withAlphaComponent(0.05)
    public static let selectedBackground = NSColor(calibratedRed: 57 / 255, green: 67 / 255, blue: 96 / 255, alpha: 1)
    public static let selectedDescendantBackground = NSColor(calibratedRed: 50 / 255, green: 57 / 255, blue: 77 / 255, alpha: 1)
    public static let accentText = NSColor(calibratedRed: 209 / 255, green: 168 / 255, blue: 255 / 255, alpha: 1)
    public static let hiddenText = NSColor.white.withAlphaComponent(0.46)
    public static let focus = NSColor(calibratedRed: 12 / 255, green: 140 / 255, blue: 233 / 255, alpha: 1)
}

/// Native, virtualized Pages/Layers aside. The document source remains a compact
/// snapshot provider; AppKit only materializes page buttons and visible outline rows.
public final class NativeLayerOutlineController: NSObject {
    public let view: NSView
    public let searchField: NSSearchField
    public let scrollView: NSScrollView
    public let outlineView: NSOutlineView
    public let pagesHeaderView: NSView
    public let pageTabsScrollView: NSScrollView
    public let pageTabsStackView: NSStackView
    public let pagesLayersResizer: NSView
    public let layersHeaderView: NSView

    public var onSelectionChanged: ((NativeLayerIdentifier?) -> Void)?
    public var onVisibilityToggle: ((NativeLayerIdentifier, Bool) -> Void)?
    public var onLockToggle: ((NativeLayerIdentifier, Bool) -> Void)?
    public var onPageSelectionChanged: ((NativeLayerIdentifier) -> Void)?
    public var onFindRequested: (() -> Void)?

    public private(set) var searchQuery = ""
    public private(set) var selectedPageIdentifier: NativeLayerIdentifier?
    public private(set) var provider: (any NativeLayerOutlineSnapshotProviding)?

    private var projection: NativeLayerOutlineProjection?
    private var automaticFilterExpansionBudget = 1_024
    private var pageButtons: [NativeLayerIdentifier: NativeLayerPageButton] = [:]
    private let pagesTitleLabel = NSTextField(labelWithString: "Pages")
    private let layersTitleLabel = NSTextField(labelWithString: "Layers")

    private static let columnIdentifier = NSUserInterfaceItemIdentifier("FigmigNativeLayerColumn")
    private static let cellIdentifier = NSUserInterfaceItemIdentifier("FigmigNativeLayerCell")

    public init(provider: (any NativeLayerOutlineSnapshotProviding)? = nil) {
        let searchField = NSSearchField(frame: .zero)
        let outlineView = NSOutlineView(frame: .zero)
        let scrollView = NSScrollView(frame: .zero)
        let view = NSView(frame: .zero)
        let pagesHeaderView = NSView(frame: .zero)
        let pageTabsScrollView = NSScrollView(frame: .zero)
        let pageTabsStackView = NSStackView(frame: .zero)
        let pagesLayersResizer = NSView(frame: .zero)
        let layersHeaderView = NSView(frame: .zero)

        self.searchField = searchField
        self.outlineView = outlineView
        self.scrollView = scrollView
        self.view = view
        self.pagesHeaderView = pagesHeaderView
        self.pageTabsScrollView = pageTabsScrollView
        self.pageTabsStackView = pageTabsStackView
        self.pagesLayersResizer = pagesLayersResizer
        self.layersHeaderView = layersHeaderView
        self.provider = provider
        super.init()
        configureViewHierarchy()
        rebuildProjectionAndReload(expandingFilterResults: false)
    }

    /// Replaces the source atomically; existing outline rows remain virtualized.
    public func setProvider(_ provider: (any NativeLayerOutlineSnapshotProviding)?) {
        self.provider = provider
        rebuildProjectionAndReload(expandingFilterResults: !searchQuery.isEmpty)
    }

    /// Filters by layer title and keeps matching rows' ancestor paths visible.
    public func setSearchQuery(_ query: String) {
        let normalized = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard normalized != searchQuery else { return }
        searchQuery = normalized
        if searchField.stringValue != normalized {
            searchField.stringValue = normalized
        }
        rebuildProjectionAndReload(expandingFilterResults: !normalized.isEmpty)
    }

    public func setAutomaticFilterExpansionBudget(_ budget: Int) {
        automaticFilterExpansionBudget = max(0, budget)
    }

    public func reload() {
        rebuildProjectionAndReload(expandingFilterResults: !searchQuery.isEmpty)
    }

    public func setSelectedPage(_ identifier: NativeLayerIdentifier) {
        guard pageButtons[identifier] != nil else { return }
        selectedPageIdentifier = identifier
        pageButtons.values.forEach { $0.isActiveState = $0.pageIdentifier == identifier }
        outlineView.reloadData()
        onPageSelectionChanged?(identifier)
    }

    public func collapseAllLayers() {
        guard let provider else { return }
        for root in provider.rootLayerIdentifiers {
            outlineView.collapseItem(number(for: root), collapseChildren: true)
        }
    }

    private func configureViewHierarchy() {
        view.translatesAutoresizingMaskIntoConstraints = false
        view.wantsLayer = true
        view.layer?.backgroundColor = NativeLayerAsideVisualTokens.panelBackground.cgColor

        configurePagesHeader()
        configurePageTabs()
        configureLayersHeader()
        configureOutline()

        // Search remains an API-compatible filter ingress but is not inserted into the
        // resting hierarchy: the Web aside exposes Find as a 24px header action.
        searchField.delegate = self
        searchField.isHidden = true

        let contentStack = NSStackView(
            views: [pagesHeaderView, pageTabsScrollView, pagesLayersResizer, layersHeaderView, scrollView]
        )
        contentStack.orientation = .vertical
        contentStack.alignment = .width
        contentStack.spacing = 0
        contentStack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(contentStack)
        NSLayoutConstraint.activate([
            contentStack.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            contentStack.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            contentStack.topAnchor.constraint(equalTo: view.topAnchor),
            contentStack.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            pagesHeaderView.heightAnchor.constraint(equalToConstant: NativeLayerAsideVisualTokens.sectionHeaderHeight),
            pageTabsScrollView.heightAnchor.constraint(equalToConstant: NativeLayerAsideVisualTokens.pageTabsHeight),
            pagesLayersResizer.heightAnchor.constraint(equalToConstant: NativeLayerAsideVisualTokens.pagesLayersResizerHeight),
            layersHeaderView.heightAnchor.constraint(equalToConstant: NativeLayerAsideVisualTokens.sectionHeaderHeight),
        ])
    }

    private func configurePagesHeader() {
        pagesHeaderView.wantsLayer = true
        pagesHeaderView.layer?.backgroundColor = NativeLayerAsideVisualTokens.panelBackground.cgColor

        let title = sectionTitleGroup(label: pagesTitleLabel, chevron: "chevron.down")
        let actions = NSStackView(views: [
            makeIconButton(symbol: "magnifyingglass", label: "Find", action: #selector(findRequested)),
            makeIconButton(symbol: "plus", label: "Add new page", action: #selector(addPageRequested)),
        ])
        actions.orientation = .horizontal
        actions.spacing = 4
        actions.translatesAutoresizingMaskIntoConstraints = false
        pagesHeaderView.addSubview(title)
        pagesHeaderView.addSubview(actions)
        NSLayoutConstraint.activate([
            title.leadingAnchor.constraint(equalTo: pagesHeaderView.leadingAnchor, constant: NativeLayerAsideVisualTokens.sectionHorizontalPadding),
            title.centerYAnchor.constraint(equalTo: pagesHeaderView.centerYAnchor),
            actions.trailingAnchor.constraint(equalTo: pagesHeaderView.trailingAnchor, constant: -NativeLayerAsideVisualTokens.sectionHorizontalPadding),
            actions.centerYAnchor.constraint(equalTo: pagesHeaderView.centerYAnchor),
        ])
    }

    private func configurePageTabs() {
        pageTabsScrollView.translatesAutoresizingMaskIntoConstraints = false
        pageTabsScrollView.borderType = .noBorder
        pageTabsScrollView.drawsBackground = false
        pageTabsScrollView.hasVerticalScroller = true
        pageTabsScrollView.hasHorizontalScroller = false
        pageTabsScrollView.autohidesScrollers = true
        pageTabsScrollView.scrollerStyle = .overlay

        pageTabsStackView.orientation = .vertical
        pageTabsStackView.alignment = .width
        pageTabsStackView.spacing = 0
        pageTabsStackView.edgeInsets = NSEdgeInsets(
            top: 0,
            left: NativeLayerAsideVisualTokens.pageTabsHorizontalPadding,
            bottom: 0,
            right: NativeLayerAsideVisualTokens.pageTabsHorizontalPadding
        )
        pageTabsStackView.translatesAutoresizingMaskIntoConstraints = false
        pageTabsScrollView.documentView = pageTabsStackView
        pagesLayersResizer.wantsLayer = true
        pagesLayersResizer.layer?.backgroundColor = NativeLayerAsideVisualTokens.divider.cgColor
        pagesLayersResizer.alphaValue = 0.35
    }

    private func configureLayersHeader() {
        layersHeaderView.wantsLayer = true
        layersHeaderView.layer?.backgroundColor = NativeLayerAsideVisualTokens.panelBackground.cgColor

        let title = sectionTitleGroup(label: layersTitleLabel, chevron: "chevron.down")
        let collapseButton = makeIconButton(symbol: "rectangle.compress.vertical", label: "Collapse layers", action: #selector(collapseLayersRequested))
        layersHeaderView.addSubview(title)
        layersHeaderView.addSubview(collapseButton)
        NSLayoutConstraint.activate([
            title.leadingAnchor.constraint(equalTo: layersHeaderView.leadingAnchor, constant: NativeLayerAsideVisualTokens.sectionHorizontalPadding),
            title.centerYAnchor.constraint(equalTo: layersHeaderView.centerYAnchor),
            collapseButton.trailingAnchor.constraint(equalTo: layersHeaderView.trailingAnchor, constant: -NativeLayerAsideVisualTokens.sectionHorizontalPadding),
            collapseButton.centerYAnchor.constraint(equalTo: layersHeaderView.centerYAnchor),
        ])
    }

    private func configureOutline() {
        let column = NSTableColumn(identifier: Self.columnIdentifier)
        column.title = "Layers"
        column.resizingMask = .autoresizingMask
        outlineView.addTableColumn(column)
        outlineView.outlineTableColumn = column
        outlineView.headerView = nil
        outlineView.rowSizeStyle = .custom
        outlineView.rowHeight = NativeLayerAsideVisualTokens.layerRowHeight
        outlineView.indentationPerLevel = NativeLayerAsideVisualTokens.indentationPerLevel
        outlineView.indentationMarkerFollowsCell = false
        outlineView.usesAlternatingRowBackgroundColors = false
        outlineView.backgroundColor = .clear
        outlineView.focusRingType = .none
        outlineView.selectionHighlightStyle = .none
        outlineView.intercellSpacing = NSSize(width: 0, height: 0)
        outlineView.dataSource = self
        outlineView.delegate = self

        scrollView.documentView = outlineView
        scrollView.translatesAutoresizingMaskIntoConstraints = false
        scrollView.borderType = .noBorder
        scrollView.drawsBackground = false
        scrollView.hasVerticalScroller = true
        scrollView.hasHorizontalScroller = false
        scrollView.autohidesScrollers = true
        scrollView.scrollerStyle = .overlay
    }

    private func sectionTitleGroup(label: NSTextField, chevron: String) -> NSStackView {
        label.font = NSFont.systemFont(ofSize: 11, weight: .semibold)
        label.textColor = NativeLayerAsideVisualTokens.text
        label.lineBreakMode = .byTruncatingTail
        let chevronView = NSImageView(image: NativeWebIconCatalog.image(NativeWebIconCatalog.chevronDown, size: NSSize(width: 16, height: 16)))
        chevronView.imageScaling = .scaleProportionallyDown
        chevronView.contentTintColor = NSColor(calibratedWhite: 168 / 255, alpha: 1)
        chevronView.translatesAutoresizingMaskIntoConstraints = false
        let group = NSStackView(views: [chevronView, label])
        group.orientation = .horizontal
        group.alignment = .centerY
        group.spacing = 0
        group.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            chevronView.widthAnchor.constraint(equalToConstant: NativeLayerAsideVisualTokens.iconSize),
            chevronView.heightAnchor.constraint(equalToConstant: NativeLayerAsideVisualTokens.iconSize),
        ])
        return group
    }

    private func makeIconButton(symbol: String, label: String, action: Selector) -> NSButton {
        let button = NSButton(frame: .zero)
        let svg = label == "Find" ? NativeWebIconCatalog.search
            : label == "Add new page" ? NativeWebIconCatalog.plus
            : NativeWebIconCatalog.collapseLayers
        button.image = NativeWebIconCatalog.image(svg, description: label)
        button.imagePosition = .imageOnly
        button.bezelStyle = .regularSquare
        button.isBordered = false
        button.setAccessibilityLabel(label)
        button.toolTip = label
        button.target = self
        button.action = action
        button.translatesAutoresizingMaskIntoConstraints = false
        button.contentTintColor = NativeLayerAsideVisualTokens.text
        button.wantsLayer = true
        button.layer?.cornerRadius = 5
        NSLayoutConstraint.activate([
            button.widthAnchor.constraint(equalToConstant: 24),
            button.heightAnchor.constraint(equalToConstant: 24),
        ])
        return button
    }

    @objc private func findRequested() {
        onFindRequested?()
    }

    @objc private func addPageRequested() {}

    @objc private func collapseLayersRequested() {
        collapseAllLayers()
    }

    private func rebuildProjectionAndReload(expandingFilterResults: Bool) {
        rebuildPageTabs()
        guard let provider else {
            projection = nil
            outlineView.reloadData()
            return
        }
        projection = NativeLayerOutlineProjection(provider: provider, query: searchQuery)
        outlineView.reloadData()

        if expandingFilterResults {
            expandFilterResults(withBudget: automaticFilterExpansionBudget)
        } else if searchQuery.isEmpty {
            // Pages live in the upper list, so the outline's roots are the
            // selected page's children. Recreate the target's open branch two
            // levels deep without materializing offscreen rows.
            for root in childIdentifiers(of: nil) where !childIdentifiers(of: root).isEmpty {
                outlineView.expandItem(number(for: root), expandChildren: false)
                for child in childIdentifiers(of: root) where !childIdentifiers(of: child).isEmpty {
                    outlineView.expandItem(number(for: child), expandChildren: false)
                }
            }
        }
    }

    private func rebuildPageTabs() {
        pageButtons.values.forEach { $0.removeFromSuperview() }
        pageButtons.removeAll(keepingCapacity: true)
        let roots = provider?.rootLayerIdentifiers ?? []
        if selectedPageIdentifier == nil || !roots.contains(selectedPageIdentifier!) {
            selectedPageIdentifier = roots.first
        }
        for identifier in roots {
            guard let row = provider?.layerRow(for: identifier) else { continue }
            let button = NativeLayerPageButton(pageIdentifier: identifier)
            button.title = row.title
            button.isActiveState = identifier == selectedPageIdentifier
            button.target = self
            button.action = #selector(pageButtonActivated(_:))
            pageButtons[identifier] = button
            pageTabsStackView.addArrangedSubview(button)
        }
    }

    @objc private func pageButtonActivated(_ sender: NativeLayerPageButton) {
        setSelectedPage(sender.pageIdentifier)
    }

    private func childIdentifiers(of identifier: NativeLayerIdentifier?) -> [NativeLayerIdentifier] {
        guard let provider, let projection else { return [] }
        if identifier == nil, let selectedPageIdentifier {
            let pageChildren = provider.childLayerIdentifiers(of: selectedPageIdentifier).filter(projection.contains)
            if !pageChildren.isEmpty { return pageChildren }
        }
        return projection.childIdentifiers(of: identifier, provider: provider)
    }

    private func expandFilterResults(withBudget budget: Int) {
        guard budget > 0, let projection else { return }
        var remaining = budget
        var pending = projection.rootIdentifiers
        while !pending.isEmpty, remaining > 0 {
            let identifier = pending.removeFirst()
            let children = childIdentifiers(of: identifier)
            guard !children.isEmpty else { continue }
            outlineView.expandItem(number(for: identifier), expandChildren: false)
            remaining -= 1
            pending.append(contentsOf: children)
        }
    }

    private func identifier(for item: Any?) -> NativeLayerIdentifier? {
        guard let number = item as? NSNumber else { return nil }
        return NativeLayerIdentifier(number.uint64Value)
    }

    private func number(for identifier: NativeLayerIdentifier) -> NSNumber {
        NSNumber(value: identifier.rawValue)
    }

    private func syncVisibleCellSelection() {
        for rowIndex in 0 ..< outlineView.numberOfRows {
            guard let cell = outlineView.view(atColumn: 0, row: rowIndex, makeIfNecessary: false) as? NativeLayerOutlineCell else { continue }
            cell.setSelected(outlineView.isRowSelected(rowIndex))
        }
    }
}

extension NativeLayerOutlineController: NSOutlineViewDataSource {
    public func outlineView(_ outlineView: NSOutlineView, numberOfChildrenOfItem item: Any?) -> Int {
        childIdentifiers(of: identifier(for: item)).count
    }

    public func outlineView(_ outlineView: NSOutlineView, child index: Int, ofItem item: Any?) -> Any {
        number(for: childIdentifiers(of: identifier(for: item))[index])
    }

    public func outlineView(_ outlineView: NSOutlineView, isItemExpandable item: Any) -> Bool {
        !childIdentifiers(of: identifier(for: item)).isEmpty
    }
}

extension NativeLayerOutlineController: NSOutlineViewDelegate {
    public func outlineViewSelectionDidChange(_ notification: Notification) {
        syncVisibleCellSelection()
        let row = outlineView.selectedRow
        guard row >= 0 else {
            onSelectionChanged?(nil)
            return
        }
        onSelectionChanged?(identifier(for: outlineView.item(atRow: row)))
    }

    public func outlineView(_ outlineView: NSOutlineView, rowViewForItem item: Any) -> NSTableRowView? {
        NativeLayerOutlineRowView()
    }

    public func outlineView(
        _ outlineView: NSOutlineView,
        viewFor tableColumn: NSTableColumn?,
        item: Any
    ) -> NSView? {
        guard let identifier = identifier(for: item), let row = provider?.layerRow(for: identifier) else {
            return nil
        }
        let cell = (outlineView.makeView(withIdentifier: Self.cellIdentifier, owner: self) as? NativeLayerOutlineCell)
            ?? NativeLayerOutlineCell(identifier: Self.cellIdentifier)
        cell.configure(
            row: row,
            visibilityChanged: { [weak self] isVisible in
                self?.onVisibilityToggle?(identifier, isVisible)
            },
            lockChanged: { [weak self] isLocked in
                self?.onLockToggle?(identifier, isLocked)
            }
        )
        cell.setSelected(outlineView.isRowSelected(outlineView.row(forItem: item)))
        return cell
    }
}

extension NativeLayerOutlineController: NSSearchFieldDelegate {
    public func controlTextDidChange(_ obj: Notification) {
        setSearchQuery(searchField.stringValue)
    }
}

private final class NativeLayerPageButton: NSButton {
    let pageIdentifier: NativeLayerIdentifier
    var isActiveState = false { didSet { updateAppearance() } }
    private var isHovering = false { didSet { updateAppearance() } }

    init(pageIdentifier: NativeLayerIdentifier) {
        self.pageIdentifier = pageIdentifier
        super.init(frame: .zero)
        isBordered = false
        bezelStyle = .regularSquare
        alignment = .left
        font = NSFont.systemFont(ofSize: 11, weight: .regular)
        translatesAutoresizingMaskIntoConstraints = false
        wantsLayer = true
        layer?.cornerRadius = 5
        toolTip = "Select page"
        setAccessibilityLabel("Page")
        NSLayoutConstraint.activate([
            heightAnchor.constraint(equalToConstant: NativeLayerAsideVisualTokens.pageRowHeight),
        ])
        updateAppearance()
    }

    required init?(coder: NSCoder) {
        nil
    }

    override func updateTrackingAreas() {
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(
            rect: bounds,
            options: [.mouseEnteredAndExited, .activeInKeyWindow, .inVisibleRect],
            owner: self,
            userInfo: nil
        ))
        super.updateTrackingAreas()
    }

    override func mouseEntered(with event: NSEvent) {
        isHovering = true
    }

    override func mouseExited(with event: NSEvent) {
        isHovering = false
    }

    private func updateAppearance() {
        layer?.backgroundColor = (isActiveState || isHovering
            ? NSColor(calibratedWhite: 56 / 255, alpha: 1)
            : NativeLayerAsideVisualTokens.panelBackground).cgColor
        contentTintColor = NativeLayerAsideVisualTokens.text
        font = NSFont.systemFont(ofSize: 11, weight: isActiveState ? .semibold : .regular)
    }
}

private final class NativeLayerOutlineRowView: NSTableRowView {
    private var isHovering = false { didSet { needsDisplay = true } }

    override func updateTrackingAreas() {
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(
            rect: bounds,
            options: [.mouseEnteredAndExited, .activeInKeyWindow, .inVisibleRect],
            owner: self,
            userInfo: nil
        ))
        super.updateTrackingAreas()
    }

    override func mouseEntered(with event: NSEvent) {
        isHovering = true
    }

    override func mouseExited(with event: NSEvent) {
        isHovering = false
    }

    override func drawBackground(in dirtyRect: NSRect) {
        let color: NSColor? = isSelected
            ? NativeLayerAsideVisualTokens.selectedBackground
            : isHovering ? NativeLayerAsideVisualTokens.hoverBackground : nil
        guard let color else { return }
        color.setFill()
        NSBezierPath(
            roundedRect: NSRect(
                x: isSelected ? 0 : 8,
                y: NativeLayerAsideVisualTokens.rowGap,
                width: bounds.width - (isSelected ? -8 : 8),
                height: NativeLayerAsideVisualTokens.selectionHeight,
            ),
            xRadius: 5,
            yRadius: 5
        ).fill()
    }

    override func drawSelection(in dirtyRect: NSRect) {}
}

private final class NativeLayerOutlineCell: NSTableCellView {
    private let iconView = NSImageView(frame: .zero)
    private let titleField = NSTextField(labelWithString: "")
    private let visibilityButton = NSButton(frame: .zero)
    private let lockButton = NSButton(frame: .zero)
    private var visibilityChanged: ((Bool) -> Void)?
    private var lockChanged: ((Bool) -> Void)?
    private var forceVisibilityVisible = false
    private var forceLockVisible = false
    private var isHovering = false { didSet { updateControlVisibility() } }
    private var currentRow: NativeLayerRowSnapshot?

    private static let iconCache: [NativeLayerKind: NSImage] = {
        let frame = svg16("<path fill=\"currentColor\" d=\"M5.5 3a.5.5 0 0 1 .5.5V5h4V3.5a.5.5 0 0 1 1 0V5h1.5a.5.5 0 0 1 0 1H11v4h1.5a.5.5 0 0 1 0 1H11v1.5a.5.5 0 0 1-1 0V11H6v1.5a.5.5 0 0 1-1 0V11H3.5a.5.5 0 0 1 0-1H5V6H3.5a.5.5 0 0 1 0-1H5V3.5a.5.5 0 0 1 .5-.5m4.5 7V6H6v4z\"/>")
        let section = svg16("<path fill=\"currentColor\" d=\"M4 4v2h8V4zm0-1a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1zm0 7v2h4v-2zm0-1a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1z\"/>")
        let text = svg16("<path fill=\"currentColor\" d=\"M3 3.5a.5.5 0 0 1 .5-.5h9a.5.5 0 0 1 .5.5V5a.5.5 0 0 1-1 0V4H8.5v8h1a.5.5 0 0 1 0 1h-3a.5.5 0 0 1 0-1h1V4H4v1a.5.5 0 0 1-1 0z\"/>")
        let diamond = svg16("<path fill=\"currentColor\" d=\"m3 8 5-5 5 5-5 5z\"/>")
        return [.page: frame, .frame: frame, .group: section, .component: diamond, .instance: diamond, .text: text, .vector: frame, .image: frame, .boolean: section, .section: section, .unknown: frame]
    }()

    private static func svg16(_ body: String) -> NSImage {
        let markup = "<svg width=\"16\" height=\"16\" fill=\"none\" viewBox=\"0 0 16 16\">\(body)</svg>"
        let image = markup.data(using: .utf8).flatMap(NSImage.init(data:)) ?? NSImage(size: NSSize(width: 16, height: 16))
        image.size = NSSize(width: 16, height: 16)
        image.isTemplate = true
        return image
    }

    init(identifier: NSUserInterfaceItemIdentifier) {
        super.init(frame: .zero)
        self.identifier = identifier
        wantsLayer = true

        iconView.translatesAutoresizingMaskIntoConstraints = false
        iconView.imageScaling = .scaleProportionallyDown
        titleField.translatesAutoresizingMaskIntoConstraints = false
        titleField.font = NSFont.systemFont(ofSize: 11, weight: .regular)
        titleField.lineBreakMode = .byTruncatingTail
        titleField.maximumNumberOfLines = 1
        titleField.backgroundColor = .clear
        titleField.isBordered = false

        configureControl(visibilityButton, symbol: "eye", label: "Toggle layer visibility", action: #selector(toggleVisibility(_:)))
        configureControl(lockButton, symbol: "lock", label: "Toggle layer lock", action: #selector(toggleLock(_:)))
        visibilityButton.isHidden = true
        lockButton.isHidden = true

        addSubview(iconView)
        addSubview(titleField)
        addSubview(visibilityButton)
        addSubview(lockButton)
        textField = titleField
        NSLayoutConstraint.activate([
            iconView.leadingAnchor.constraint(equalTo: leadingAnchor),
            iconView.centerYAnchor.constraint(equalTo: centerYAnchor),
            iconView.widthAnchor.constraint(equalToConstant: NativeLayerAsideVisualTokens.iconSize),
            iconView.heightAnchor.constraint(equalToConstant: NativeLayerAsideVisualTokens.iconSize),
            lockButton.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -4),
            lockButton.centerYAnchor.constraint(equalTo: centerYAnchor),
            lockButton.widthAnchor.constraint(equalToConstant: 24),
            lockButton.heightAnchor.constraint(equalToConstant: 24),
            visibilityButton.trailingAnchor.constraint(equalTo: lockButton.leadingAnchor),
            visibilityButton.centerYAnchor.constraint(equalTo: centerYAnchor),
            visibilityButton.widthAnchor.constraint(equalToConstant: 24),
            visibilityButton.heightAnchor.constraint(equalToConstant: 24),
            titleField.leadingAnchor.constraint(equalTo: iconView.trailingAnchor, constant: 4),
            titleField.trailingAnchor.constraint(lessThanOrEqualTo: visibilityButton.leadingAnchor, constant: -4),
            titleField.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])
    }

    required init?(coder: NSCoder) {
        nil
    }

    func configure(
        row: NativeLayerRowSnapshot,
        visibilityChanged: @escaping (Bool) -> Void,
        lockChanged: @escaping (Bool) -> Void
    ) {
        currentRow = row
        titleField.stringValue = row.title
        iconView.image = Self.iconCache[row.kind]
        forceVisibilityVisible = !row.isVisible
        forceLockVisible = row.isLocked
        self.visibilityChanged = visibilityChanged
        self.lockChanged = lockChanged
        visibilityButton.image = Self.svg16("<path fill=\"currentColor\" d=\"M3.035 8.07 3.01 8l.026-.07C3.3 7.29 5.1 5 8 5s4.7 2.29 4.965 2.93L12.99 8l-.026.07C12.7 8.71 10.9 11 8 11S3.3 8.71 3.035 8.07M2 8c0-1 2.5-4 6-4s6 3 6 4-2.5 4-6 4-6-3-6-4m6 1a1 1 0 1 0 0-2 1 1 0 0 0 0 2\"/>")
        lockButton.image = Self.svg16("<path fill=\"currentColor\" d=\"M5 5a3 3 0 0 1 6 0v2.025c.57.116 1 .62 1 1.225v3.5c0 .69-.56 1.25-1.25 1.25h-5.5C4.56 13 4 12.44 4 11.75v-3.5C4 7.56 4.56 7 5.25 7H10V5a2 2 0 1 0-4 0 .5.5 0 0 1-1 0m.25 3a.25.25 0 0 0-.25.25v3.5c0 .138.112.25.25.25h5.5a.25.25 0 0 0 .25-.25v-3.5a.25.25 0 0 0-.25-.25z\"/>")
        updateControlVisibility()
        setSelected(false)
    }

    func setSelected(_ selected: Bool) {
        let accent = currentRow?.kind == .component || currentRow?.kind == .instance
        let color: NSColor
        if selected || accent {
            color = accent ? NativeLayerAsideVisualTokens.accentText : NativeLayerAsideVisualTokens.text
        } else if currentRow?.isVisible == false {
            color = NativeLayerAsideVisualTokens.hiddenText
        } else if currentRow?.kind == .page {
            color = NativeLayerAsideVisualTokens.text
        } else {
            color = NativeLayerAsideVisualTokens.text.withAlphaComponent(0.78)
        }
        titleField.textColor = color
        iconView.contentTintColor = selected || accent ? color : NativeLayerAsideVisualTokens.icon
    }

    override func updateTrackingAreas() {
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(
            rect: bounds,
            options: [.mouseEnteredAndExited, .activeInKeyWindow, .inVisibleRect],
            owner: self,
            userInfo: nil
        ))
        super.updateTrackingAreas()
    }

    override func mouseEntered(with event: NSEvent) {
        isHovering = true
    }

    override func mouseExited(with event: NSEvent) {
        isHovering = false
    }

    @objc private func toggleVisibility(_ sender: NSButton) {
        visibilityChanged?(currentRow?.isVisible == false)
    }

    @objc private func toggleLock(_ sender: NSButton) {
        lockChanged?(currentRow?.isLocked == false)
    }

    private func configureControl(_ button: NSButton, symbol: String, label: String, action: Selector) {
        button.image = label.contains("visibility") ? Self.svg16("<path fill=\"currentColor\" d=\"M3.035 8.07 3.01 8l.026-.07C3.3 7.29 5.1 5 8 5s4.7 2.29 4.965 2.93L12.99 8l-.026.07C12.7 8.71 10.9 11 8 11S3.3 8.71 3.035 8.07M2 8c0-1 2.5-4 6-4s6 3 6 4-2.5 4-6 4-6-3-6-4\"/>") : Self.svg16("<path fill=\"currentColor\" d=\"M5 5a3 3 0 0 1 6 0v2.025c.57.116 1 .62 1 1.225v3.5c0 .69-.56 1.25-1.25 1.25h-5.5C4.56 13 4 12.44 4 11.75v-3.5C4 7.56 4.56 7 5.25 7H10V5a2 2 0 1 0-4 0 .5.5 0 0 1-1 0\"/>")
        button.imagePosition = .imageOnly
        button.bezelStyle = .regularSquare
        button.isBordered = false
        button.target = self
        button.action = action
        button.setAccessibilityLabel(label)
        button.toolTip = label
        button.contentTintColor = NativeLayerAsideVisualTokens.text
        button.translatesAutoresizingMaskIntoConstraints = false
    }

    private func updateControlVisibility() {
        visibilityButton.isHidden = !(isHovering || forceVisibilityVisible)
        lockButton.isHidden = !(isHovering || forceLockVisible)
    }
}
