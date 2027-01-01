import AppKit
import Foundation

/// Retained AppKit implementation of the current Figmig `.quick-toolbar`.
/// It owns only toolbar chrome and emits semantic command IDs to the editor.
@MainActor
public final class NativeToolPaletteController: NSViewController, NSMenuDelegate {
    public let stackView: NSStackView
    public private(set) var selectedTool: NativeEditorTool
    public private(set) var openGroupID: String?

    public weak var delegate: NativeToolPaletteDelegate?
    public var onToolSelected: ((NativeEditorTool) -> Void)?
    public var onCommandSelected: ((NativeToolbarCommandID) -> Void)?

    private let groups: [NativeToolbarGroup]
    private let standaloneCommands: [NativeToolbarCommand]
    private var primaryButtons: [NativeToolbarCommandID: NativeToolbarButton] = [:]
    private var flyoutButtons: [String: NativeToolbarButton] = [:]
    private var commandByID: [NativeToolbarCommandID: NativeToolbarCommand] = [:]
    private var menuItemByID: [NativeToolbarCommandID: NativeToolbarMenuItem] = [:]

    public init(
        selectedTool: NativeEditorTool = .move,
        groups: [NativeToolbarGroup] = NativeToolbarCommandCatalog.groups,
        standaloneCommands: [NativeToolbarCommand] = NativeToolbarCommandCatalog.standaloneCommands
    ) {
        precondition(groups.flatMap(\.menuItems).contains(where: { $0.tool == selectedTool }) || standaloneCommands.contains(where: { $0.tool == selectedTool }))
        self.selectedTool = selectedTool
        self.groups = groups
        self.standaloneCommands = standaloneCommands
        self.stackView = NSStackView(frame: .zero)
        super.init(nibName: nil, bundle: nil)
        groups.flatMap(\.menuItems).forEach { menuItemByID[$0.id] = $0 }
        (groups.map(\.primary) + standaloneCommands).forEach { commandByID[$0.id] = $0 }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    public override func loadView() {
        let rootView = NSView(frame: .zero)
        rootView.wantsLayer = true
        rootView.layer?.backgroundColor = NSColor(calibratedWhite: 0.1725, alpha: 1).cgColor
        rootView.layer?.cornerRadius = 13
        rootView.layer?.masksToBounds = false
        rootView.layer?.shadowColor = NSColor.black.cgColor
        rootView.layer?.shadowOpacity = 0.35
        rootView.layer?.shadowRadius = 4
        rootView.layer?.shadowOffset = CGSize(width: 0, height: -1)
        rootView.setAccessibilityElement(true)
        rootView.setAccessibilityRole(.toolbar)
        rootView.setAccessibilityLabel("Editor")

        stackView.orientation = .horizontal
        stackView.alignment = .centerY
        stackView.spacing = 8
        stackView.edgeInsets = NSEdgeInsets(top: 8, left: 8, bottom: 8, right: 8)
        stackView.translatesAutoresizingMaskIntoConstraints = false
        rootView.addSubview(stackView)
        NSLayoutConstraint.activate([
            stackView.leadingAnchor.constraint(equalTo: rootView.leadingAnchor),
            stackView.trailingAnchor.constraint(equalTo: rootView.trailingAnchor),
            stackView.topAnchor.constraint(equalTo: rootView.topAnchor),
            stackView.bottomAnchor.constraint(equalTo: rootView.bottomAnchor),
            rootView.heightAnchor.constraint(equalToConstant: 48),
        ])

        for group in groups {
            let groupView = NSStackView(frame: .zero)
            groupView.orientation = .horizontal
            groupView.alignment = .centerY
            groupView.spacing = 1
            groupView.setAccessibilityElement(true)
            groupView.setAccessibilityRole(.group)
            groupView.setAccessibilityLabel(group.label)

            let primary = makeButton(for: group.primary, kind: .primary)
            primaryButtons[group.primary.id] = primary
            groupView.addArrangedSubview(primary)

            let flyout = makeButton(
                for: NativeToolbarCommand(
                    id: group.primary.id,
                    tool: group.primary.tool,
                    title: group.flyoutLabel,
                    accessibilityLabel: group.flyoutLabel,
                    accessibilityHelp: "Open \(group.flyoutLabel).",
                    shortcut: nil,
                    iconSVG: NativeToolbarIconCatalog.chevron
                ),
                kind: .flyout(group.id)
            )
            flyoutButtons[group.id] = flyout
            groupView.addArrangedSubview(flyout)
            stackView.addArrangedSubview(groupView)
        }

        for command in standaloneCommands {
            let button = makeButton(for: command, kind: .primary)
            primaryButtons[command.id] = button
            stackView.addArrangedSubview(button)
        }

        let divider = NSView(frame: .zero)
        divider.wantsLayer = true
        divider.layer?.backgroundColor = NSColor.white.withAlphaComponent(0.12).cgColor
        divider.translatesAutoresizingMaskIntoConstraints = false
        divider.widthAnchor.constraint(equalToConstant: 1).isActive = true
        divider.heightAnchor.constraint(equalToConstant: 32).isActive = true
        stackView.addArrangedSubview(divider)
        stackView.addArrangedSubview(makeModeSwitcher())

        view = rootView
        updateButtonStates()
    }

    private func makeModeSwitcher() -> NSView {
        let group = NSStackView(frame: .zero)
        group.orientation = .horizontal
        group.alignment = .centerY
        group.spacing = 0
        group.wantsLayer = true
        group.layer?.backgroundColor = NativeWebChromeTokens.surface.cgColor
        group.layer?.cornerRadius = 5
        let modes = [
            ("Draw", NativeWebIconCatalog.modeDraw, false),
            ("Design", NativeWebIconCatalog.modeDesign, true),
            ("Motion", NativeWebIconCatalog.modeMotion, false),
            ("Dev Mode", NativeWebIconCatalog.modeDev, false),
        ]
        for (label, icon, selected) in modes {
            let button = NativeHoverButton(title: "", target: nil, action: nil)
            button.isBordered = false
            button.image = NativeWebIconCatalog.image(icon, description: label)
            button.imagePosition = .imageOnly
            button.contentTintColor = selected ? .white : NativeWebChromeTokens.secondaryText
            button.restingBackground = selected ? NativeWebChromeTokens.menu : .clear
            button.hoverBackground = NativeWebChromeTokens.menu
            button.radius = 5
            button.setAccessibilityLabel(label)
            button.translatesAutoresizingMaskIntoConstraints = false
            button.widthAnchor.constraint(equalToConstant: 32).isActive = true
            button.heightAnchor.constraint(equalToConstant: 32).isActive = true
            group.addArrangedSubview(button)
        }
        return group
    }

    public func selectTool(_ tool: NativeEditorTool, notify: Bool = true) {
        guard NativeEditorTool.allCases.contains(tool) else { return }
        let changed = selectedTool != tool
        selectedTool = tool
        updateButtonStates()
        guard notify, changed else { return }
        delegate?.toolPalette(self, didSelect: tool)
        onToolSelected?(tool)
        if let commandID = selectionCommandID(for: tool) {
            onCommandSelected?(commandID)
        }
    }

    public func button(for tool: NativeEditorTool) -> NSButton? {
        commandFor(tool: tool).flatMap { primaryButtons[$0.id] }
    }

    public func button(for commandID: NativeToolbarCommandID) -> NSButton? {
        primaryButtons[commandID] ?? flyoutButtons.first(where: { groupID, _ in
            groups.first(where: { $0.id == groupID })?.primary.id == commandID
        })?.value
    }

    public func setCommandEnabled(_ enabled: Bool, commandID: NativeToolbarCommandID) {
        primaryButtons[commandID]?.isEnabled = enabled
        for button in flyoutButtons.values where button.identifier?.rawValue == commandID.rawValue {
            button.isEnabled = enabled
        }
    }

    @objc private func buttonActivated(_ sender: NativeToolbarButton) {
        guard let commandID = sender.commandID else { return }
        if sender.buttonKind.isFlyout {
            guard let groupID = sender.groupID,
                  let group = groups.first(where: { $0.id == groupID }) else { return }
            showMenu(for: group, from: sender)
            return
        }
        guard let command = commandByID[commandID] else { return }
        if let tool = command.tool {
            selectTool(tool)
        } else {
            onCommandSelected?(command.id)
        }
    }

    @objc private func menuItemActivated(_ sender: NSMenuItem) {
        guard let rawID = sender.representedObject as? String,
              let commandID = NativeToolbarCommandID(rawValue: rawID),
              let item = menuItemByID[commandID] else { return }
        selectTool(item.tool)
    }

    public func menuDidEndTracking(_ menu: NSMenu) {
        openGroupID = nil
        updateButtonStates()
    }

    private func showMenu(for group: NativeToolbarGroup, from button: NSButton) {
        let menu = NSMenu(title: group.flyoutLabel)
        menu.autoenablesItems = false
        menu.delegate = self
        for item in group.menuItems {
            let menuItem = NSMenuItem(
                title: item.title,
                action: #selector(menuItemActivated(_:)),
                keyEquivalent: item.shortcut?.key ?? ""
            )
            menuItem.target = self
            menuItem.representedObject = item.id.rawValue
            menuItem.toolTip = item.accessibilityLabel
            menuItem.state = item.tool == selectedTool ? .on : .off
            menuItem.image = image(from: item.iconSVG, accessibilityDescription: item.accessibilityLabel, size: NSSize(width: 16, height: 16))
            menuItem.keyEquivalentModifierMask = item.shortcut?.modifiers ?? []
            menu.addItem(menuItem)
        }
        openGroupID = group.id
        updateButtonStates()
        menu.popUp(
            positioning: nil,
            at: NSPoint(x: button.bounds.minX, y: button.bounds.minY - 6),
            in: button
        )
    }

    private func makeButton(for command: NativeToolbarCommand, kind: NativeToolbarButton.Kind) -> NativeToolbarButton {
        let button = NativeToolbarButton(frame: .zero)
        button.buttonKind = kind
        button.commandID = command.id
        button.identifier = NSUserInterfaceItemIdentifier(command.id.rawValue)
        button.image = image(from: command.iconSVG, accessibilityDescription: command.accessibilityLabel, size: NSSize(width: 24, height: 24))
        button.imagePosition = .imageOnly
        button.imageScaling = .scaleProportionallyDown
        button.isBordered = false
        button.setButtonType(.momentaryPushIn)
        button.toolTip = command.accessibilityHelp
        button.setAccessibilityRole(.button)
        button.setAccessibilityLabel(command.accessibilityLabel)
        button.setAccessibilityHelp(command.accessibilityHelp)
        button.keyEquivalent = command.shortcut?.key ?? ""
        button.keyEquivalentModifierMask = command.shortcut?.modifiers ?? []
        button.target = self
        button.action = #selector(buttonActivated(_:))
        button.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            button.widthAnchor.constraint(equalToConstant: kind.isFlyout ? 16 : 32),
            button.heightAnchor.constraint(equalToConstant: 32),
        ])
        return button
    }

    private func updateButtonStates() {
        for (commandID, button) in primaryButtons {
            let selected = commandByID[commandID]?.tool == selectedTool
                || groups.first(where: { $0.primary.id == commandID })?.menuItems.contains(where: { $0.tool == selectedTool }) == true
            button.isPaletteSelected = selected
            button.setAccessibilityValue(selected ? "Selected" : nil)
        }
        for (groupID, button) in flyoutButtons {
            button.isMenuOpen = openGroupID == groupID
        }
    }

    private func commandFor(tool: NativeEditorTool) -> NativeToolbarCommand? {
        commandByID.values.first(where: { $0.tool == tool })
            ?? groups.first(where: { $0.menuItems.contains(where: { $0.tool == tool }) })?.primary
    }

    private func selectionCommandID(for tool: NativeEditorTool) -> NativeToolbarCommandID? {
        if let command = commandByID.values.first(where: { $0.tool == tool }) {
            return command.id
        }
        return groups
            .flatMap(\.menuItems)
            .first(where: { $0.tool == tool })?
            .id
    }

    private func image(from svg: String, accessibilityDescription: String, size: NSSize) -> NSImage? {
        if let data = svg.data(using: .utf8), let image = NSImage(data: data) {
            image.size = size
            image.isTemplate = true
            return image
        }
        // Canonical toolbar SVGs are the only accepted visual source. A bad
        // asset stays visibly empty instead of silently drifting to SF Symbols.
        return nil
    }
}

private final class NativeToolbarButton: NSButton {
    enum Kind: Equatable {
        case primary
        case flyout(String)

        var isFlyout: Bool {
            if case .flyout = self { return true }
            return false
        }
    }

    var buttonKind: Kind = .primary { didSet { needsDisplay = true } }
    var commandID: NativeToolbarCommandID?
    var isPaletteSelected = false { didSet { needsDisplay = true } }
    var isMenuOpen = false { didSet { needsDisplay = true } }
    private var isHovered = false { didSet { needsDisplay = true } }
    var groupID: String? {
        if case let .flyout(value) = buttonKind { return value }
        return nil
    }

    override var acceptsFirstResponder: Bool { true }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeInKeyWindow, .inVisibleRect], owner: self, userInfo: nil))
    }

    override func mouseEntered(with event: NSEvent) {
        isHovered = true
        super.mouseEntered(with: event)
    }

    override func mouseExited(with event: NSEvent) {
        isHovered = false
        super.mouseExited(with: event)
    }

    override func draw(_ dirtyRect: NSRect) {
        let color: NSColor?
        if isPaletteSelected { color = NSColor(calibratedRed: 0.047, green: 0.549, blue: 0.914, alpha: 1) }
        else if isMenuOpen { color = NSColor(calibratedWhite: 0.267, alpha: 1) }
        else if isHovered || isHighlighted { color = NSColor(calibratedWhite: 0.22, alpha: 1) }
        else { color = nil }
        if let color {
            color.setFill()
            NSBezierPath(roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), xRadius: 5, yRadius: 5).fill()
        }
        super.draw(dirtyRect)
        if keyboardFocusRingNeedsDisplay {
            NSColor(calibratedRed: 0.051, green: 0.6, blue: 1, alpha: 1).setStroke()
            NSBezierPath(roundedRect: bounds.insetBy(dx: 1, dy: 1), xRadius: 5, yRadius: 5).stroke()
        }
    }

    private var keyboardFocusRingNeedsDisplay: Bool {
        window?.firstResponder === self && window?.isMainWindow == true
    }
}
