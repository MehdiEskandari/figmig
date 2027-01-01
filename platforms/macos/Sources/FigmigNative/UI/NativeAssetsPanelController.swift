@preconcurrency import AppKit

private extension NSPasteboard.PasteboardType {
    static let nativeAssetID = NSPasteboard.PasteboardType("com.figmig.native-asset-id")
}

private final class NativeAssetsTableView: NSTableView {
    var onReturn: (() -> Void)?

    override func keyDown(with event: NSEvent) {
        if event.keyCode == 36 || event.keyCode == 76 {
            onReturn?()
            return
        }
        super.keyDown(with: event)
    }
}

private final class NativeAssetCellView: NSTableCellView {
    private let titleLabel = NSTextField(labelWithString: "")
    private let subtitleLabel = NSTextField(labelWithString: "")

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        wantsLayer = true

        titleLabel.font = .systemFont(ofSize: 13, weight: .medium)
        titleLabel.textColor = .labelColor
        titleLabel.lineBreakMode = .byTruncatingTail
        titleLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

        subtitleLabel.font = .systemFont(ofSize: 11)
        subtitleLabel.textColor = .secondaryLabelColor
        subtitleLabel.lineBreakMode = .byTruncatingTail
        subtitleLabel.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

        let stack = NSStackView(views: [titleLabel, subtitleLabel])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 2
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 12),
            stack.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -12),
            stack.centerYAnchor.constraint(equalTo: centerYAnchor),
        ])

        setAccessibilityElement(true)
        setAccessibilityRole(.cell)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    func configure(with item: NativeAssetDescriptor) {
        titleLabel.stringValue = item.name
        subtitleLabel.stringValue = [item.kind.accessibilityDescription, item.subtitle]
            .compactMap { $0 }
            .joined(separator: " · ")
        setAccessibilityLabel(
            [item.name, item.kind.accessibilityDescription, item.subtitle]
                .compactMap { $0 }
                .joined(separator: ", ")
        )
    }
}

/// Native AppKit assets/components browser. Its only outbound effects are
/// search, activation, and drag-intent callbacks; it has no document or
/// rendering dependency.
@MainActor
public final class NativeAssetsPanelController: NSViewController,
    @MainActor NSSearchFieldDelegate,
    @MainActor NSTableViewDataSource,
    @MainActor NSTableViewDelegate,
    @MainActor NSDraggingSource
{
    public let searchField = NSSearchField(frame: .zero)
    public private(set) var tableView: NSTableView!

    public var onSearchChanged: ((String) -> Void)?
    public var onAssetActivated: ((NativeAssetID) -> Void)?
    public var onAssetDragIntent: ((NativeAssetID, NativeAssetDragIntent) -> Void)?

    public private(set) var snapshot: NativeAssetSnapshot
    public private(set) var displayedItems: [NativeAssetDescriptor] = []

    private let scrollView = NSScrollView(frame: .zero)
    private let tableColumn = NSTableColumn(identifier: NSUserInterfaceItemIdentifier("NativeAssetColumn"))
    private var draggingAssetID: NativeAssetID?
    private var isApplyingSnapshot = false

    public init(snapshot: NativeAssetSnapshot = .empty) {
        self.snapshot = snapshot
        super.init(nibName: nil, bundle: nil)
        displayedItems = snapshot.items
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    public override func loadView() {
        let root = NSView(frame: .zero)
        root.wantsLayer = true
        root.layer?.backgroundColor = NSColor(calibratedWhite: 0.13, alpha: 1).cgColor
        root.setAccessibilityElement(true)
        root.setAccessibilityRole(.group)
        root.setAccessibilityLabel("Assets and components")

        searchField.translatesAutoresizingMaskIntoConstraints = false
        searchField.placeholderString = "Search assets and components"
        searchField.toolTip = "Search assets and components"
        searchField.sendsSearchStringImmediately = true
        searchField.delegate = self
        searchField.setAccessibilityLabel("Search assets and components")

        let table = NativeAssetsTableView(frame: .zero)
        tableView = table
        table.translatesAutoresizingMaskIntoConstraints = false
        table.delegate = self
        table.dataSource = self
        table.headerView = nil
        table.rowHeight = 44
        table.intercellSpacing = NSSize(width: 0, height: 0)
        table.gridStyleMask = []
        table.usesAlternatingRowBackgroundColors = false
        table.selectionHighlightStyle = .regular
        table.allowsEmptySelection = true
        table.allowsMultipleSelection = false
        table.doubleAction = #selector(activateFromTable(_:))
        table.target = self
        table.setAccessibilityElement(true)
        table.setAccessibilityRole(.list)
        table.setAccessibilityLabel("Assets and components")
        table.setDraggingSourceOperationMask(.copy, forLocal: false)
        table.onReturn = { [weak self] in self?.activateSelectedAsset() }

        tableColumn.title = ""
        tableColumn.resizingMask = .autoresizingMask
        tableColumn.minWidth = 120
        table.addTableColumn(tableColumn)

        scrollView.translatesAutoresizingMaskIntoConstraints = false
        scrollView.documentView = table
        scrollView.hasVerticalScroller = true
        scrollView.hasHorizontalScroller = false
        scrollView.autohidesScrollers = true
        scrollView.drawsBackground = false
        scrollView.setAccessibilityLabel("Asset list")

        root.addSubview(searchField)
        root.addSubview(scrollView)
        NSLayoutConstraint.activate([
            searchField.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: 10),
            searchField.trailingAnchor.constraint(equalTo: root.trailingAnchor, constant: -10),
            searchField.topAnchor.constraint(equalTo: root.topAnchor, constant: 10),

            scrollView.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            scrollView.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            scrollView.topAnchor.constraint(equalTo: searchField.bottomAnchor, constant: 8),
            scrollView.bottomAnchor.constraint(equalTo: root.bottomAnchor),
        ])
        view = root
        table.reloadData()
    }

    /// Applies a new immutable model snapshot. Stable-order changes use
    /// NSTableView's insert/delete/reload row APIs; if relative order changed,
    /// the table is reloaded once and the same ID-based view state is restored.
    public func apply(snapshot newSnapshot: NativeAssetSnapshot) {
        let oldItems = displayedItems
        let viewState = isViewLoaded ? captureViewState() : nil
        snapshot = newSnapshot
        displayedItems = filteredItems(for: newSnapshot.items, query: searchField.stringValue)

        guard isViewLoaded, !isApplyingSnapshot else { return }
        isApplyingSnapshot = true
        applyTableChanges(from: oldItems, to: displayedItems)
        restoreViewState(viewState)
        isApplyingSnapshot = false
    }

    public func setSearchQuery(_ query: String) {
        if searchField.stringValue != query {
            searchField.stringValue = query
        }
        updateSearchResults(notify: true)
    }

    public var selectedAssetIDs: Set<NativeAssetID> {
        guard let tableView else { return [] }
        return Set(tableView.selectedRowIndexes.compactMap { row in
            guard displayedItems.indices.contains(row) else { return nil }
            return displayedItems[row].id
        })
    }

    public func selectAsset(id: NativeAssetID) {
        guard let row = displayedItems.firstIndex(where: { $0.id == id }) else { return }
        tableView.selectRowIndexes(IndexSet(integer: row), byExtendingSelection: false)
        tableView.scrollRowToVisible(row)
    }

    public func activateSelectedAsset() {
        guard let row = tableView?.selectedRow,
              displayedItems.indices.contains(row) else { return }
        onAssetActivated?(displayedItems[row].id)
    }

    public func controlTextDidChange(_ obj: Notification) {
        updateSearchResults(notify: true)
    }

    public func numberOfRows(in tableView: NSTableView) -> Int {
        displayedItems.count
    }

    public func tableView(
        _ tableView: NSTableView,
        viewFor tableColumn: NSTableColumn?,
        row: Int
    ) -> NSView? {
        guard displayedItems.indices.contains(row) else { return nil }
        let identifier = NSUserInterfaceItemIdentifier("NativeAssetCell")
        let cell = (tableView.makeView(withIdentifier: identifier, owner: self) as? NativeAssetCellView)
            ?? NativeAssetCellView(frame: .zero)
        cell.identifier = identifier
        cell.configure(with: displayedItems[row])
        return cell
    }

    public func tableView(_ tableView: NSTableView, writeRowsWith rowIndexes: IndexSet, to pboard: NSPasteboard) -> Bool {
        guard let row = rowIndexes.first, displayedItems.indices.contains(row) else { return false }
        let item = displayedItems[row]
        let pasteboardItem = NSPasteboardItem()
        pasteboardItem.setString(item.id.rawValue, forType: .nativeAssetID)
        pasteboardItem.setString(item.name, forType: .string)
        pboard.clearContents()
        pboard.writeObjects([pasteboardItem])
        draggingAssetID = item.id
        onAssetDragIntent?(item.id, .began)
        return true
    }

    public func draggingSession(
        _ session: NSDraggingSession,
        sourceOperationMaskFor context: NSDraggingContext
    ) -> NSDragOperation {
        .copy
    }

    public func draggingSession(
        _ session: NSDraggingSession,
        endedAt screenPoint: NSPoint,
        operation: NSDragOperation
    ) {
        guard let id = draggingAssetID else { return }
        draggingAssetID = nil
        onAssetDragIntent?(id, .ended(cancelled: operation == []))
    }

    @objc private func activateFromTable(_ sender: NSTableView) {
        activateSelectedAsset()
    }

    private func updateSearchResults(notify: Bool) {
        let oldItems = displayedItems
        let viewState = isViewLoaded ? captureViewState() : nil
        displayedItems = filteredItems(for: snapshot.items, query: searchField.stringValue)
        if isViewLoaded, !isApplyingSnapshot {
            isApplyingSnapshot = true
            applyTableChanges(from: oldItems, to: displayedItems)
            restoreViewState(viewState)
            isApplyingSnapshot = false
        }
        if notify {
            onSearchChanged?(searchField.stringValue)
        }
    }

    private func filteredItems(
        for items: [NativeAssetDescriptor],
        query: String
    ) -> [NativeAssetDescriptor] {
        let normalizedQuery = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !normalizedQuery.isEmpty else { return items }
        return items.filter {
            $0.searchableText.range(of: normalizedQuery, options: [.caseInsensitive, .diacriticInsensitive]) != nil
        }
    }

    private func applyTableChanges(
        from oldItems: [NativeAssetDescriptor],
        to newItems: [NativeAssetDescriptor]
    ) {
        guard oldItems != newItems else { return }
        guard !oldItems.isEmpty else {
            tableView.reloadData()
            return
        }

        let oldIDs = oldItems.map(\.id)
        let newIDs = newItems.map(\.id)
        let oldSet = Set(oldIDs)
        let newSet = Set(newIDs)
        let oldCommonOrder = oldIDs.filter { newSet.contains($0) }
        let newCommonOrder = newIDs.filter { oldSet.contains($0) }

        guard oldCommonOrder == newCommonOrder else {
            tableView.reloadData()
            return
        }

        let deleted = IndexSet(oldIDs.enumerated().compactMap { index, id in
            newSet.contains(id) ? nil : index
        })
        let inserted = IndexSet(newIDs.enumerated().compactMap { index, id in
            oldSet.contains(id) ? nil : index
        })

        if !deleted.isEmpty || !inserted.isEmpty {
            tableView.beginUpdates()
            if !deleted.isEmpty {
                tableView.removeRows(at: deleted, withAnimation: [])
            }
            if !inserted.isEmpty {
                tableView.insertRows(at: inserted, withAnimation: [])
            }
            tableView.endUpdates()
        }

        let changedRows = IndexSet(newItems.enumerated().compactMap { index, item in
            guard let oldIndex = oldItems.firstIndex(where: { $0.id == item.id }) else { return nil }
            return oldItems[oldIndex] == item ? nil : index
        })
        if !changedRows.isEmpty {
            tableView.reloadData(forRowIndexes: changedRows, columnIndexes: IndexSet(integer: 0))
        }
    }

    private struct ViewState {
        let selectedIDs: Set<NativeAssetID>
        let anchorID: NativeAssetID?
        let anchorOffset: CGFloat
        let scrollOriginY: CGFloat
    }

    private func captureViewState() -> ViewState {
        let selectedIDs = selectedAssetIDs
        let visibleRect = tableView.visibleRect
        let visibleRows = tableView.rows(in: visibleRect)
        let topRow = visibleRows.location == NSNotFound ? NSNotFound : visibleRows.location
        let anchorID = displayedItems.indices.contains(topRow) ? displayedItems[topRow].id : nil
        let anchorOffset = displayedItems.indices.contains(topRow)
            ? visibleRect.minY - tableView.rect(ofRow: topRow).minY
            : 0
        let scrollOriginY = tableView.enclosingScrollView?.contentView.bounds.origin.y ?? visibleRect.minY
        return ViewState(
            selectedIDs: selectedIDs,
            anchorID: anchorID,
            anchorOffset: anchorOffset,
            scrollOriginY: scrollOriginY
        )
    }

    private func restoreViewState(_ state: ViewState?) {
        guard let state else { return }
        let rowsToSelect = IndexSet(displayedItems.enumerated().compactMap { index, item in
            state.selectedIDs.contains(item.id) ? index : nil
        })
        tableView.selectRowIndexes(rowsToSelect, byExtendingSelection: false)

        tableView.layoutSubtreeIfNeeded()
        guard let clipView = tableView.enclosingScrollView?.contentView else { return }
        let targetY: CGFloat
        if let anchorID = state.anchorID,
           let row = displayedItems.firstIndex(where: { $0.id == anchorID }) {
            targetY = tableView.rect(ofRow: row).minY + state.anchorOffset
        } else {
            targetY = state.scrollOriginY
        }
        let documentHeight = max(0, tableView.bounds.height - clipView.bounds.height)
        let clampedY = min(max(0, targetY), documentHeight)
        clipView.setBoundsOrigin(NSPoint(x: clipView.bounds.origin.x, y: clampedY))
        tableView.enclosingScrollView?.reflectScrolledClipView(clipView)
    }
}
