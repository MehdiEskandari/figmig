import AppKit
import Foundation

/// Tools exposed by the current Figmig web toolbar. `hand` is a Move flyout
/// item rather than an additional top-level button.
public enum NativeEditorTool: String, CaseIterable, Identifiable {
    case move
    case frame
    case shape
    case pen
    case text
    case comment
    case hand

    public var id: String { rawValue }
}

/// Stable IDs mirror the toolbar's semantic commands, not its CSS class names.
public enum NativeToolbarCommandID: String, CaseIterable, Identifiable {
    case move = "figmig.toolbar.move"
    case hand = "figmig.toolbar.hand"
    case scale = "figmig.toolbar.scale"
    case frame = "figmig.toolbar.frame"
    case section = "figmig.toolbar.section"
    case slice = "figmig.toolbar.slice"
    case shape = "figmig.toolbar.shape"
    case rectangle = "figmig.toolbar.rectangle"
    case line = "figmig.toolbar.line"
    case arrow = "figmig.toolbar.arrow"
    case ellipse = "figmig.toolbar.ellipse"
    case polygon = "figmig.toolbar.polygon"
    case star = "figmig.toolbar.star"
    case image = "figmig.toolbar.image"
    case pen = "figmig.toolbar.pen"
    case pencil = "figmig.toolbar.pencil"
    case text = "figmig.toolbar.text"
    case textOnPath = "figmig.toolbar.text-on-path"
    case comment = "figmig.toolbar.comment"
    case actions = "figmig.toolbar.actions"

    public var id: String { rawValue }
}

public struct NativeKeyboardShortcut: Equatable {
    public let key: String
    public let modifierRawValue: UInt

    public init(key: String, modifiers: NSEvent.ModifierFlags = []) {
        self.key = key
        self.modifierRawValue = modifiers.rawValue
    }

    public var modifiers: NSEvent.ModifierFlags {
        NSEvent.ModifierFlags(rawValue: modifierRawValue)
    }

    public var displayValue: String {
        var result = ""
        if modifiers.contains(.control) { result += "⌃" }
        if modifiers.contains(.option) { result += "⌥" }
        if modifiers.contains(.shift) { result += "⇧" }
        if modifiers.contains(.command) { result += "⌘" }
        return result + key.uppercased()
    }
}

public struct NativeToolbarCommand: Equatable, Identifiable {
    public let id: NativeToolbarCommandID
    public let tool: NativeEditorTool?
    public let title: String
    public let accessibilityLabel: String
    public let accessibilityHelp: String
    public let shortcut: NativeKeyboardShortcut?
    public let iconSVG: String

    public init(
        id: NativeToolbarCommandID,
        tool: NativeEditorTool?,
        title: String,
        accessibilityLabel: String,
        accessibilityHelp: String,
        shortcut: NativeKeyboardShortcut?,
        iconSVG: String
    ) {
        self.id = id
        self.tool = tool
        self.title = title
        self.accessibilityLabel = accessibilityLabel
        self.accessibilityHelp = accessibilityHelp
        self.shortcut = shortcut
        self.iconSVG = iconSVG
    }
}

public struct NativeToolbarMenuItem: Equatable, Identifiable {
    public let id: NativeToolbarCommandID
    public let tool: NativeEditorTool
    public let title: String
    public let accessibilityLabel: String
    public let shortcut: NativeKeyboardShortcut?
    public let iconSVG: String

    public init(
        id: NativeToolbarCommandID,
        tool: NativeEditorTool,
        title: String,
        accessibilityLabel: String,
        shortcut: NativeKeyboardShortcut?,
        iconSVG: String
    ) {
        self.id = id
        self.tool = tool
        self.title = title
        self.accessibilityLabel = accessibilityLabel
        self.shortcut = shortcut
        self.iconSVG = iconSVG
    }
}

public struct NativeToolbarGroup: Equatable, Identifiable {
    public let id: String
    public let label: String
    public let primary: NativeToolbarCommand
    public let flyoutLabel: String
    public let menuItems: [NativeToolbarMenuItem]

    public init(
        id: String,
        label: String,
        primary: NativeToolbarCommand,
        flyoutLabel: String,
        menuItems: [NativeToolbarMenuItem]
    ) {
        self.id = id
        self.label = label
        self.primary = primary
        self.flyoutLabel = flyoutLabel
        self.menuItems = menuItems
    }
}

@MainActor
public protocol NativeToolPaletteDelegate: AnyObject {
    func toolPalette(
        _ palette: NativeToolPaletteController,
        didSelect tool: NativeEditorTool
    )
}

/// Exact SVG path data copied from the current `.quick-toolbar` markup.
/// SVG is the first rendering path; AppKit's symbol fallback is only used on
/// systems that cannot decode an SVG image payload.
public enum NativeToolbarIconCatalog {
    private static func svg(_ body: String) -> String {
        "<svg width=\"24\" height=\"24\" fill=\"none\" viewBox=\"0 0 24 24\">\(body)</svg>"
    }

    public static let chevron = svg("<path fill=\"currentColor\" d=\"M9.146 11.146a.5.5 0 0 1 .708 0l1.646 1.647 1.646-1.647a.5.5 0 0 1 .708.708l-2 2a.5.5 0 0 1-.708 0l-2-2a.5.5 0 0 1 0-.708\"></path>")
    public static let move = svg("<path fill=\"currentColor\" d=\"M4.586 4.586a2 2 0 0 1 2.005-.497l.14.05 13 5.107a2 2 0 0 1 1.267 1.779v.159a2 2 0 0 1-1.26 1.782l-.15.053-5.024 1.545-1.545 5.024a2 2 0 0 1-1.677 1.398l-.158.012a2 2 0 0 1-1.938-1.267l-5.107-13a2 2 0 0 1 .447-2.145m1.78.484a1 1 0 0 0-1.073.223l-.097.112a1 1 0 0 0-.127.96l5.108 13a1 1 0 0 0 .811.628l.158.006a1 1 0 0 0 .859-.558l.058-.147 1.7-5.53 5.531-1.701a1 1 0 0 0 .687-.76l.018-.157a1 1 0 0 0-.492-.9l-.142-.069z\"></path>")
    public static let hand = svg("<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M12 6.5v4a.5.5 0 0 0 1 0v-3a.5.5 0 0 1 1 0v3a.5.5 0 0 0 1 0v-2a.5.5 0 0 1 1 0v4.272l.002.097.002.03-.002.016c-.095 1.35-.514 2.358-1.147 3.021-.619.648-1.536 1.064-2.847 1.064q-.258 0-.493-.012c-2-.097-3.577-1.723-4.963-3.836a6 6 0 0 1-.153-.242c-.217-.374-.345-.632-.388-.823l-.01-.07a.2.2 0 0 1 .08-.053.2.2 0 0 1 .094-.004c.106.014.28.085.469.262l.08.068.673.508A1 1 0 0 0 9 12V7.5a.5.5 0 0 1 1 0v3a.5.5 0 0 0 1 0v-4a.5.5 0 0 1 1 0m5 2v4.272l.002.072c.002.048.005.095-.002.141C16.786 16.01 15.087 18 12.008 18q-.282 0-.541-.013c-2.536-.123-4.36-2.164-5.752-4.287a7 7 0 0 1-.18-.286c-.423-.727-.831-1.533-.236-2.11.493-.478 1.147-.424 1.701-.068q.172.11.327.256L8 12V7.5a1.5 1.5 0 0 1 2.053-1.395 1.5 1.5 0 0 1 2.894 0q.26-.103.553-.105A1.5 1.5 0 0 1 15 7.105q.26-.103.553-.105A1.5 1.5 0 0 1 17 8.5\" clip-rule=\"evenodd\"></path>")
    public static let frame = svg("<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M7.5 4a.5.5 0 0 0-.5.5V7H4.5a.5.5 0 0 0 0 1H7v8H4.5a.5.5 0 0 0 0 1H7v2.5a.5.5 0 0 0 1 0V17h8v2.5a.5.5 0 0 0 1 0V17h2.5a.5.5 0 0 0 0-1H17V8h2.5a.5.5 0 0 0 0-1H17V4.5a.5.5 0 0 0-1 0V7H8V4.5a.5.5 0 0 0-.5-.5M16 8H8v8h8z\" clip-rule=\"evenodd\"></path>")
    public static let section = svg("<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M13 7h3a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1v-6h5.25a.75.75 0 0 0 .75-.75zm-1 0H8a1 1 0 0 0-1 1v1h5zm.25-1H16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8q0-.104.01-.204A2 2 0 0 1 8 6z\" clip-rule=\"evenodd\"></path>")
    public static let slice = svg("<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M17.166 7.78a.96.96 0 0 0-1.375-.02L12 11.55v2.711l5.146-5.146a.96.96 0 0 0 .02-1.334m-5.175 7.905 5.862-5.862a1.958 1.958 0 0 0-2.77-2.77l-3.937 3.937-6.156 6.156a.5.5 0 0 0 .354.854h4.125a2.53 2.53 0 0 0 2.522-2.315M11 12.55 6.55 17h2.92A1.53 1.53 0 0 0 11 15.469z\" clip-rule=\"evenodd\"></path>")
    public static let scale = svg("<path fill=\"currentColor\" d=\"M14.5 9a.5.5 0 0 1 .5.5v3a.5.5 0 0 1-1 0v-1.793l-2.148 2.147c.093.196.148.415.148.646v3a1.5 1.5 0 0 1-1.5 1.5h-3A1.5 1.5 0 0 1 6 16.5v-3A1.5 1.5 0 0 1 7.5 12h3c.231 0 .449.054.645.148L13.293 10H11.5a.5.5 0 0 1 0-1zM16 6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2a.5.5 0 0 1 0-1h2a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v2a.5.5 0 0 1-1 0V8a2 2 0 0 1 2-2zm-8.5 7a.5.5 0 0 0-.5.5v3a.5.5 0 0 0 .5.5h3a.5.5 0 0 0 .5-.5v-3a.5.5 0 0 0-.5-.5z\"></path>")
    public static let shape = svg("<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M18 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1M6 4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z\" clip-rule=\"evenodd\"></path>")
    public static let pen = svg("<path fill=\"currentColor\" d=\"M4.886 3.21a1 1 0 0 1 .812-.19l7.698 1.56.338.076a7.67 7.67 0 0 1 5.806 7.266v.346l-.008.329 1.197 1.197a1 1 0 0 1 0 1.414l-5.523 5.522a1 1 0 0 1-1.413 0l-1.198-1.197-.328.008a7.67 7.67 0 0 1-7.612-5.806l-.077-.338L3.02 5.7a1 1 0 0 1 .274-.906l1.5-1.5zm.674 9.99a6.666 6.666 0 0 0 6.383 5.342h.3l.756-.018 1.5 1.5 5.523-5.522-1.5-1.5.018-.756a6.67 6.67 0 0 0-5.048-6.619l-.295-.066L5.5 4l-.396.397 5.16 5.16A3 3 0 1 1 12 15a3 3 0 0 1-2.444-4.737l-5.16-5.16L4 5.5zM12 10.001a2 2 0 0 0-2 2l.01.204a2 2 0 0 0 1.786 1.785L12 14a2 2 0 0 0 1.989-1.795l.01-.204a2 2 0 0 0-1.795-1.99z\"></path>")
    public static let text = svg("<path fill=\"currentColor\" d=\"M4 5.5a.5.5 0 0 1 .5-.5h14a.5.5 0 0 1 .5.5v3a.5.5 0 0 1-1 0V6h-6v12h2.5a.5.5 0 0 1 0 1h-6a.5.5 0 0 1 0-1H11V6H5v2.5a.5.5 0 0 1-1 0z\"></path>")
    public static let pencil = svg("<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M5.514 6.664a1 1 0 0 1 1.15-1.15l2.684.447a2 2 0 0 1 1.086.559l7.42 7.42a1.5 1.5 0 0 1 0 2.12l-1.793 1.794a1.5 1.5 0 0 1-2.122 0l-7.42-7.42a2 2 0 0 1-.558-1.086zm9.883 6.233-5.67-5.67a1 1 0 0 0-.543-.28l-1.641-.273L6.5 6.5l.174 1.043.273 1.64a1 1 0 0 0 .28.544l5.67 5.67zm.707.707-2.5 2.5 1.043 1.043a.5.5 0 0 0 .707 0l1.793-1.793a.5.5 0 0 0 0-.707z\" clip-rule=\"evenodd\"></path>")
    public static let comment = svg("<path fill=\"currentColor\" d=\"M12.5 3a8.5 8.5 0 0 1 0 17H7.09c-.89 0-1.39 0-1.767-.121l-.154-.06a2 2 0 0 1-.906-.828l-.082-.16c-.136-.297-.17-.657-.178-1.248L4 16.909V11.5A8.5 8.5 0 0 1 12.5 3m0 1A7.5 7.5 0 0 0 5 11.5v5.41c0 .523 0 .861.02 1.12.018.247.05.34.07.385a1 1 0 0 0 .495.494c.045.02.138.053.386.072.258.019.596.019 1.12.019H12.5a7.5 7.5 0 0 0 0-15\"></path>")
    public static let actions = svg("<path fill=\"currentColor\" d=\"M9 13a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2zm7.5 0a.5.5 0 0 1 .5.5V16h2.5a.5.5 0 0 1 0 1H17v2.5a.5.5 0 0 1-1 0V17h-2.5a.5.5 0 0 1 0-1H16v-2.5a.5.5 0 0 1 .5-.5M6 14a1 1 0 0 0-1 1v3a1 1 0 0 0 .897.995L6 19h3a1 1 0 0 0 1-1v-3a1 1 0 0 0-1-1zm.87-10.275a1 1 0 0 1 1.337.068l3 3a1 1 0 0 1 0 1.414l-3 3a1 1 0 0 1-1.414 0l-3-3a1 1 0 0 1 0-1.414l3-3zM16.5 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7m-12 3.5 3 3 3-3-3-3zm12-2.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5\"></path>")
    public static let line = svg("<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M17.854 6.146a.5.5 0 0 1 0 .708l-11 11a.5.5 0 0 1-.708-.708l11-11a.5.5 0 0 1 .708 0\" clip-rule=\"evenodd\"></path>")
    public static let arrow = svg("<path fill=\"currentColor\" d=\"M12.5 7a.5.5 0 0 1 0-1h5a.5.5 0 0 1 .5.5v5a.5.5 0 0 1-1 0V7.707L6.854 17.854a.5.5 0 0 1-.708-.708L16.293 7z\"></path>")
    public static let ellipse = svg("<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12m0 1a7 7 0 1 0 0-14 7 7 0 0 0 0 14\" clip-rule=\"evenodd\"></path>")
    public static let polygon = svg("<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"m17.55 16.605-5.333-9.232a.25.25 0 0 0-.433 0L6.45 16.605a.25.25 0 0 0 .216.375h10.668a.25.25 0 0 0 .216-.375m-4.468-9.732a1.25 1.25 0 0 0-2.164 0l-5.334 9.232a1.25 1.25 0 0 0 1.082 1.875h10.668a1.25 1.25 0 0 0 1.082-1.875z\" clip-rule=\"evenodd\"></path>")
    public static let star = svg("<path fill=\"currentColor\" d=\"M11.147 5.25c.276-.815 1.429-.815 1.705 0L14.125 9h4.212c.86 0 1.23 1.093.545 1.616l-3.445 2.628 1.263 3.859c.271.829-.677 1.52-1.383 1.009L12 15.71l-3.318 2.402-.135.082c-.685.342-1.502-.314-1.248-1.091l1.263-3.86-3.445-2.627C4.433 10.093 4.802 9 5.663 9h4.212zm-.325 4.07-.23.68H5.958l3.21 2.449.564.43-.22.675-1.169 3.568 3.07-2.221.586-.425.586.425 3.068 2.22-1.167-3.567-.22-.675.564-.43 3.21-2.45h-4.633l-.23-.678L12 5.849z\"></path>")
    public static let image = svg("<path fill=\"currentColor\" d=\"M16 6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM8 7a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1zm1.725 4.582a.5.5 0 0 1 .629.064l3.5 3.5a.5.5 0 1 1-.707.707L10 12.708l-1.146 1.146a.5.5 0 1 1-.708-.707l1.5-1.5zM14 8a2 2 0 1 1 0 4 2 2 0 0 1 0-4m0 1a1 1 0 1 0 0 2 1 1 0 0 0 0-2\"></path>")
    public static let textOnPath = svg("<path fill=\"currentColor\" d=\"M3.276 19.057a19.53 19.53 0 0 1 17.448 0 .5.5 0 0 1-.448.894 18.52 18.52 0 0 0-16.552 0 .5.5 0 0 1-.448-.894M16.5 4a.5.5 0 0 1 .5.5V6a.5.5 0 0 1-1 0V5h-3.5v8h1a.5.5 0 0 1 0 1h-3a.5.5 0 0 1 0-1h1V5H8v1a.5.5 0 0 1-1 0V4.5a.5.5 0 0 1 .5-.5z\"></path>")
}

public enum NativeToolbarCommandCatalog {
    public static let groups: [NativeToolbarGroup] = [
        NativeToolbarGroup(
            id: "move-tools", label: "Move",
            primary: command(.move, .move, "Move", "Move", "Move selected objects. Keyboard shortcut V.", "v", NativeToolbarIconCatalog.move),
            flyoutLabel: "Move tools",
            menuItems: [
                menu(.move, .move, "Move", "V", NativeToolbarIconCatalog.move),
                menu(.hand, .hand, "Hand tool", "H", NativeToolbarIconCatalog.hand),
                menu(.scale, .move, "Scale", "K", NativeToolbarIconCatalog.scale),
            ]
        ),
        NativeToolbarGroup(
            id: "region-tools", label: "Frame",
            primary: command(.frame, .frame, "Frame", "Frame", "Create a frame. Keyboard shortcut F.", "f", NativeToolbarIconCatalog.frame),
            flyoutLabel: "Region tools",
            menuItems: [
                menu(.frame, .frame, "Frame", "F", NativeToolbarIconCatalog.frame),
                menu(.section, .frame, "Section", "⇧S", NativeToolbarIconCatalog.section),
                menu(.slice, .frame, "Slice", "S", NativeToolbarIconCatalog.slice),
            ]
        ),
        NativeToolbarGroup(
            id: "shape-tools", label: "Rectangle",
            primary: command(.shape, .shape, "Rectangle", "Rectangle", "Create a rectangle. Keyboard shortcut R.", "r", NativeToolbarIconCatalog.shape),
            flyoutLabel: "Shape tools",
            menuItems: [
                menu(.rectangle, .shape, "Rectangle", "R", NativeToolbarIconCatalog.shape),
                menu(.line, .shape, "Line", "L", NativeToolbarIconCatalog.line),
                menu(.arrow, .shape, "Arrow", "⇧L", NativeToolbarIconCatalog.arrow),
                menu(.ellipse, .shape, "Ellipse", "O", NativeToolbarIconCatalog.ellipse),
                menu(.polygon, .shape, "Polygon", nil, NativeToolbarIconCatalog.polygon),
                menu(.star, .shape, "Star", nil, NativeToolbarIconCatalog.star),
                menu(.image, .shape, "Image/video…", "⇧⌘K", NativeToolbarIconCatalog.image),
            ]
        ),
        NativeToolbarGroup(
            id: "creation-tools", label: "Pen",
            primary: command(.pen, .pen, "Pen", "Pen", "Draw vector paths. Keyboard shortcut P.", "p", NativeToolbarIconCatalog.pen),
            flyoutLabel: "Creation tools",
            menuItems: [
                menu(.pen, .pen, "Pen", "P", NativeToolbarIconCatalog.pen),
                menu(.pencil, .pen, "Pencil", "⇧P", NativeToolbarIconCatalog.pencil),
            ]
        ),
        NativeToolbarGroup(
            id: "type-tools", label: "Text",
            primary: command(.text, .text, "Text", "Text", "Create text. Keyboard shortcut T.", "t", NativeToolbarIconCatalog.text),
            flyoutLabel: "Type tools",
            menuItems: [
                menu(.text, .text, "Text", "T", NativeToolbarIconCatalog.text),
                menu(.textOnPath, .text, "Text on path", nil, NativeToolbarIconCatalog.textOnPath),
            ]
        ),
    ]

    public static let standaloneCommands: [NativeToolbarCommand] = [
        command(.comment, .comment, "Comment", "Comment", "Add a comment. Keyboard shortcut C.", "c", NativeToolbarIconCatalog.comment),
        command(.actions, nil, "Actions", "Actions", "Open Actions. Keyboard shortcut Command-K.", "k", NativeToolbarIconCatalog.actions, modifiers: [.command]),
    ]

    public static let commands: [NativeToolbarCommand] = groups.map(\.primary) + standaloneCommands

    public static func command(for tool: NativeEditorTool) -> NativeToolbarCommand {
        if let command = commands.first(where: { $0.tool == tool }) { return command }
        preconditionFailure("No top-level toolbar command for \(tool.rawValue)")
    }

    private static func command(
        _ id: NativeToolbarCommandID,
        _ tool: NativeEditorTool?,
        _ title: String,
        _ accessibilityLabel: String,
        _ help: String,
        _ key: String,
        _ iconSVG: String,
        modifiers: NSEvent.ModifierFlags = []
    ) -> NativeToolbarCommand {
        NativeToolbarCommand(
            id: id, tool: tool, title: title,
            accessibilityLabel: accessibilityLabel,
            accessibilityHelp: help,
            shortcut: NativeKeyboardShortcut(key: key, modifiers: modifiers),
            iconSVG: iconSVG
        )
    }

    private static func menu(
        _ id: NativeToolbarCommandID,
        _ tool: NativeEditorTool,
        _ title: String,
        _ displayShortcut: String?,
        _ iconSVG: String
    ) -> NativeToolbarMenuItem {
        let shortcut = displayShortcut.map { value -> NativeKeyboardShortcut in
            var modifiers: NSEvent.ModifierFlags = []
            var key = value
            if value.contains("⇧") { modifiers.insert(.shift); key = key.replacingOccurrences(of: "⇧", with: "") }
            if value.contains("⌘") { modifiers.insert(.command); key = key.replacingOccurrences(of: "⌘", with: "") }
            return NativeKeyboardShortcut(key: key.lowercased(), modifiers: modifiers)
        }
        return NativeToolbarMenuItem(
            id: id, tool: tool, title: title,
            accessibilityLabel: title,
            shortcut: shortcut,
            iconSVG: iconSVG
        )
    }
}
