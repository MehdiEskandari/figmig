import AppKit

public enum NativeWebChromeTokens {
    public static let panel = NSColor(calibratedWhite: 44 / 255, alpha: 1)
    public static let canvas = NSColor(calibratedWhite: 68 / 255, alpha: 1)
    public static let surface = NSColor(calibratedWhite: 56 / 255, alpha: 1)
    public static let menu = NSColor(calibratedWhite: 30 / 255, alpha: 1)
    public static let divider = NSColor(calibratedWhite: 68 / 255, alpha: 1)
    public static let text = NSColor(calibratedWhite: 241 / 255, alpha: 1)
    public static let secondaryText = NSColor.white.withAlphaComponent(0.64)
    public static let mutedText = NSColor.white.withAlphaComponent(0.42)
    public static let selectedRail = NSColor(calibratedRed: 57 / 255, green: 67 / 255, blue: 96 / 255, alpha: 1)
    public static let selectedRailIcon = NSColor(calibratedRed: 124 / 255, green: 196 / 255, blue: 248 / 255, alpha: 1)
    public static let accent = NSColor(calibratedRed: 12 / 255, green: 140 / 255, blue: 233 / 255, alpha: 1)

    public static func font(size: CGFloat = 11, weight: NSFont.Weight = .regular) -> NSFont {
        NSFont(name: "Inter", size: size) ?? NSFont.systemFont(ofSize: size, weight: weight)
    }
}

public enum NativeWebIconCatalog {
    private static func svg(_ body: String, size: Int = 24) -> String {
        "<svg width=\"\(size)\" height=\"\(size)\" fill=\"none\" viewBox=\"0 0 \(size) \(size)\">\(body)</svg>"
    }

    public static let main = """
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="-152.5 -57.5 720 720" fill="none">
          <title>Figmig</title>
          <rect x="-152.5" y="-57.5" width="720" height="720" rx="157.5" fill="#06070a"/>
          <path d="M207.5 302.5C207.5 277.305 217.509 253.141 235.325 235.325C253.141 217.509 277.304 207.5 302.5 207.5C327.696 207.5 351.859 217.509 369.675 235.325C387.491 253.141 397.5 277.305 397.5 302.5C397.5 327.696 387.491 351.859 369.675 369.675C351.859 387.491 327.696 397.5 302.5 397.5C277.304 397.5 253.141 387.491 235.325 369.675C217.509 351.859 207.5 327.696 207.5 302.5V302.5Z" stroke-width="35" stroke="#fff"/>
          <mask id="stroke0_2503_37" fill="white">
          <path d="M207.5 302.5C207.5 277.305 217.509 253.141 235.325 235.325C253.141 217.509 277.304 207.5 302.5 207.5C327.696 207.5 351.859 217.509 369.675 235.325C387.491 253.141 397.5 277.305 397.5 302.5C397.5 327.696 387.491 351.859 369.675 369.675C351.859 387.491 327.696 397.5 302.5 397.5C277.304 397.5 253.141 387.491 235.325 369.675C217.509 351.859 207.5 327.696 207.5 302.5V302.5Z"/>
          </mask>
          <path d="M207.5 302.5C207.5 277.305 217.509 253.141 235.325 235.325C253.141 217.509 277.304 207.5 302.5 207.5C327.696 207.5 351.859 217.509 369.675 235.325C387.491 253.141 397.5 277.305 397.5 302.5C397.5 327.696 387.491 351.859 369.675 369.675C351.859 387.491 327.696 397.5 302.5 397.5C277.304 397.5 253.141 387.491 235.325 369.675C217.509 351.859 207.5 327.696 207.5 302.5V302.5Z" stroke-width="120" stroke="#fff" mask="url(#stroke0_2503_37)"/>
          <path d="M17.5 492.5C17.5 467.304 27.5089 443.141 45.3249 425.325C63.1408 407.509 87.3044 397.5 112.5 397.5H207.5V492.5C207.5 517.696 197.491 541.859 179.675 559.675C161.859 577.491 137.696 587.5 112.5 587.5C87.3044 587.5 63.1408 577.491 45.3249 559.675C27.5089 541.859 17.5 517.696 17.5 492.5Z" stroke-width="35" stroke="#fff"/>
          <mask id="stroke1_2503_37" fill="white">
          <path d="M17.5 492.5C17.5 467.304 27.5089 443.141 45.3249 425.325C63.1408 407.509 87.3044 397.5 112.5 397.5H207.5V492.5C207.5 517.696 197.491 541.859 179.675 559.675C161.859 577.491 137.696 587.5 112.5 587.5C87.3044 587.5 63.1408 577.491 45.3249 559.675C27.5089 541.859 17.5 517.696 17.5 492.5Z"/>
          </mask>
          <path d="M17.5 492.5C17.5 467.304 27.5089 443.141 45.3249 425.325C63.1408 407.509 87.3044 397.5 112.5 397.5H207.5V492.5C207.5 517.696 197.491 541.859 179.675 559.675C161.859 577.491 137.696 587.5 112.5 587.5C87.3044 587.5 63.1408 577.491 45.3249 559.675C27.5089 541.859 17.5 517.696 17.5 492.5Z" stroke-width="96" stroke="#fff" mask="url(#stroke1_2503_37)"/>
          <path d="M207.5 17.5001L302.5 17.5001C327.696 17.5001 351.859 27.509 369.675 45.3249C387.491 63.1409 397.5 87.3045 397.5 112.5C397.5 137.696 387.491 161.859 369.675 179.675C351.859 197.491 327.696 207.5 302.5 207.5H207.5" stroke-width="35" stroke="#fff"/>
          <path d="M207.5 207.5H112.5C87.3046 207.5 63.1409 197.491 45.325 179.675C27.509 161.859 17.5001 137.696 17.5001 112.5C17.5001 87.3044 27.509 63.1408 45.325 45.3249C63.1409 27.5089 87.3046 17.5 112.5 17.5H207.5" stroke-width="35" stroke="#fff"/>
          <path d="M17.5 302.5C17.5 327.696 27.5089 351.859 45.3249 369.675C63.1408 387.491 87.3044 397.5 112.5 397.5H207.5V207.5H112.5C87.3044 207.5 63.1408 217.509 45.3249 235.325C27.5089 253.141 17.5 277.305 17.5 302.5Z" stroke-width="35" stroke="#fff"/>
          <rect x="64.5" y="267.5" width="95" height="70" rx="35" fill="#fff"/>
          <rect x="64.5" y="77.5" width="282" height="70" rx="35" fill="#fff"/>
        </svg>
        """
    public static let file = svg("<path fill=\"currentColor\" d=\"M12.598 5.01a.5.5 0 0 1 .255.136l4 4A.5.5 0 0 1 16.5 10h-4a.5.5 0 0 1-.5-.5V6H8.5a.5.5 0 0 0-.5.5v11a.5.5 0 0 0 .5.5h7a.5.5 0 0 0 .5-.5v-6a.5.5 0 0 1 1 0v6a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 17.5v-11A1.5 1.5 0 0 1 8.5 5h4zM13 9h2.293L13 6.707z\"/>")
    public static let agents = svg("<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M10.39 6.057c.598-1.407 2.623-1.407 3.222 0l.056.146L14.7 9.302l3.1 1.034c1.6.534 1.6 2.799 0 3.333L14.7 14.7l-1.032 3.1-.055.145c-.619 1.454-2.76 1.405-3.278-.145L9.3 14.7l-3.099-1.032c-1.551-.517-1.6-2.66-.145-3.279l.145-.054L9.3 9.301l1.034-3.099zm2.3.387c-.256-.59-1.123-.59-1.378 0l-.034.087-1.029 3.087-.158.474-.474.158-3.099 1.034c-.69.23-.69 1.206 0 1.436l3.1 1.032.473.158.158.475 1.034 3.1.052.12c.297.566 1.168.525 1.384-.12l1.032-3.1.158-.475.475-.158 3.1-1.032.12-.051c.566-.298.526-1.17-.12-1.385l-3.1-1.034-.475-.158-.158-.475-1.032-3.099z\" clip-rule=\"evenodd\"/>")
    public static let assets = svg("<path fill=\"currentColor\" d=\"M17 11.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0m1 0a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0m-6-2a.5.5 0 0 0-1 0V11H9.5a.5.5 0 0 0 0 1H11v1.5a.5.5 0 0 0 1 0V12h1.5a.5.5 0 0 0 0-1H12z\"/>")
    public static let tools = svg("<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M13.5 5A1.5 1.5 0 0 1 15 6.5V7h1.086a1.5 1.5 0 0 1 1.06.44l1.414 1.414a1.5 1.5 0 0 1 .44 1.06V16.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 16.5V9.914c0-.398.158-.78.44-1.06l1.413-1.415A1.5 1.5 0 0 1 7.913 7H9v-.5A1.5 1.5 0 0 1 10.5 5zM6 16.5a.5.5 0 0 0 .5.5h11a.5.5 0 0 0 .5-.5V13h-3v1a.5.5 0 0 1-1 0v-1h-4v1a.5.5 0 0 1-1 0v-1H6zM7.914 8a.5.5 0 0 0-.354.146L6.146 9.561A.5.5 0 0 0 6 9.914V12h3v-1a.5.5 0 0 1 1 0v1h4v-1a.5.5 0 0 1 1 0v1h3V9.914a.5.5 0 0 0-.147-.353L16.44 8.146A.5.5 0 0 0 16.086 8zM10.5 6a.5.5 0 0 0-.5.5V7h4v-.5a.5.5 0 0 0-.5-.5z\" clip-rule=\"evenodd\"/>")
    public static let variables = svg("<path fill=\"currentColor\" d=\"M11.117 5.586A2 2 0 0 1 13 5.649l4 2.31.113.07A2 2 0 0 1 18 9.69v4.62a2 2 0 0 1-.887 1.66l-.113.072-4 2.309a2 2 0 0 1-1.883.063L11 18.351l-4-2.309a2 2 0 0 1-1-1.732V9.69a2 2 0 0 1 1-1.73l4-2.31zm1.383.93a1 1 0 0 0-1 0l-4 2.308-.11.074A1 1 0 0 0 7 9.69v4.62l.009.132c.04.305.22.578.491.734l4 2.31c.27.155.597.175.88.058l.12-.059 4-2.31a1 1 0 0 0 .491-.733L17 14.31V9.69a1 1 0 0 0-.39-.792l-.11-.074zM12 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4m0 1a1 1 0 1 0 0 2 1 1 0 0 0 0-2\"/>")
    public static let search = svg("<path fill=\"currentColor\" d=\"M11.5 6a5.5 5.5 0 0 1 4.226 9.019l2.127 2.127a.5.5 0 1 1-.707.707l-2.127-2.127A5.5 5.5 0 1 1 11.5 6m0 1a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9\"/>")
    public static let plus = svg("<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M12 6a.5.5 0 0 1 .5.5v5h5a.5.5 0 0 1 0 1h-5v5a.5.5 0 0 1-1 0v-5h-5a.5.5 0 0 1 0-1h5v-5A.5.5 0 0 1 12 6\" clip-rule=\"evenodd\"/>")
    public static let collapseLayers = svg("<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M6.5 7a.5.5 0 0 0 0 1h5a.5.5 0 0 0 0-1zm0 3a.5.5 0 0 0 0 1h5a.5.5 0 0 0 0-1zM6 13.5a.5.5 0 0 1 .5-.5h5a.5.5 0 0 1 0 1h-5a.5.5 0 0 1-.5-.5m.5 2.5a.5.5 0 0 0 0 1h5a.5.5 0 0 0 0-1zm6.646.146 2-2a.5.5 0 0 1 .708 0l2 2a.5.5 0 0 1-.708.708L15.5 15.207l-1.646 1.647a.5.5 0 0 1-.708-.708m2.708-6.292a.5.5 0 0 1-.708 0l-2-2a.5.5 0 1 1 .708-.708L15.5 8.793l1.646-1.647a.5.5 0 1 1 .708.708z\" clip-rule=\"evenodd\"/>")
    public static let chevronDown = svg("<path fill=\"currentColor\" d=\"M9.146 11.146a.5.5 0 0 1 .708 0l1.646 1.647 1.646-1.647a.5.5 0 0 1 .708.708l-2 2a.5.5 0 0 1-.708 0l-2-2a.5.5 0 0 1 0-.708\"/>")
    public static let present = svg("<path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"M6 5.903C6 4.43 7.604 3.517 8.87 4.269l10.15 6.028c1.307.776 1.305 2.669-.003 3.442l-10.15 5.995c-1.228.724-2.768-.11-2.863-1.5L6 18.098zm1 12.195a.9.9 0 0 0 1.357.774l10.152-5.995a1 1 0 0 0 .002-1.72L8.359 5.129A.9.9 0 0 0 7 5.903z\" clip-rule=\"evenodd\"/>")
    public static let eye = svg("<path fill=\"currentColor\" d=\"M12 6c3.3 0 6.3 2.02 7.78 5.22a1.86 1.86 0 0 1 0 1.56C18.3 15.98 15.3 18 12 18s-6.3-2.02-7.78-5.22a1.86 1.86 0 0 1 0-1.56C5.7 8.02 8.7 6 12 6m0 1c-2.85 0-5.5 1.76-6.87 4.64a.87.87 0 0 0 0 .72C6.5 15.24 9.15 17 12 17s5.5-1.76 6.87-4.64a.87.87 0 0 0 0-.72C17.5 8.76 14.85 7 12 7m0 2.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5m0 1a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3\"/>")
    public static let modeDraw = svg("<path fill=\"currentColor\" d=\"M13.407 5.06c.61-.123 1.227-.079 1.657.343l.135.15c.277.361.316.79.208 1.204-.115.44-.397.887-.734 1.314-.68.86-1.74 1.829-2.748 2.76-1.031.952-2.01 1.867-2.606 2.662-.3.4-.466.724-.517.97-.044.21-.003.34.12.46l.065.052c.072.044.167.062.313.039.217-.034.505-.155.866-.378.72-.445 1.561-1.183 2.445-1.966.862-.763 1.768-1.571 2.57-2.076.4-.252.817-.457 1.221-.527.427-.074.87.002 1.223.346l.102.112c.22.271.296.593.266.918-.032.344-.183.684-.364.993-.363.617-.963 1.296-1.515 1.922-.574.651-1.1 1.251-1.403 1.767-.151.257-.218.449-.23.581-.01.106.012.163.072.22l.054.04c.074.038.214.062.474-.031.356-.128.853-.456 1.465-1.1a.5.5 0 0 1 .725.687c-.666.702-1.291 1.153-1.853 1.354-.535.192-1.08.173-1.485-.163l-.08-.071a1.23 1.23 0 0 1-.369-1.03c.033-.344.183-.684.364-.993.363-.617.964-1.297 1.516-1.923.574-.651 1.1-1.25 1.402-1.766.152-.258.22-.449.232-.581.007-.08-.004-.132-.035-.177l-.038-.045c-.07-.068-.162-.108-.353-.075-.213.037-.5.161-.858.388-.717.451-1.555 1.194-2.44 1.978-.862.764-1.774 1.57-2.584 2.07-.404.249-.826.45-1.237.514-.38.06-.767 0-1.095-.247l-.136-.118c-.402-.394-.502-.887-.399-1.38.097-.46.367-.923.696-1.363.663-.885 1.718-1.865 2.728-2.798 1.033-.954 2.023-1.862 2.642-2.645.31-.393.489-.71.55-.946.04-.152.028-.246-.017-.32l-.057-.069c-.082-.08-.284-.172-.76-.076-.468.094-1.091.352-1.863.803-1.537.898-3.552 2.496-5.893 4.786a.5.5 0 0 1-.699-.715c2.37-2.319 4.45-3.98 6.087-4.935.815-.476 1.55-.794 2.17-.92\"/>")
    public static let modeDesign = svg("<path fill=\"currentColor\" d=\"M12.11 13.956c-.44-1.121.618-2.23 1.738-1.885l.108.038 4.15 1.63.115.051c1.136.556 1.027 2.254-.218 2.637l-1.205.372-.37 1.205c-.397 1.29-2.196 1.356-2.689.102zm1.48-.916a.425.425 0 0 0-.55.55l1.63 4.15c.138.35.618.356.775.038l.027-.068.526-1.711 1.711-.527a.425.425 0 0 0 .031-.802zM16.5 6A1.5 1.5 0 0 1 18 7.5v1a1.5 1.5 0 0 1-1.5 1.5H10v6.5A1.5 1.5 0 0 1 8.5 18h-1A1.5 1.5 0 0 1 6 16.5v-9A1.5 1.5 0 0 1 7.5 6zM7 16.5a.5.5 0 0 0 .5.5h1a.5.5 0 0 0 .5-.5V15h-.5a.5.5 0 0 1 0-1H9v-1h-.5a.5.5 0 0 1 0-1H9v-2H7zM7.5 7a.5.5 0 0 0-.5.5V9h2V7zM10 9h2v-.5a.5.5 0 0 1 1 0V9h1v-.5a.5.5 0 0 1 1 0V9h1.5a.5.5 0 0 0 .5-.5v-1a.5.5 0 0 0-.5-.5H10z\"/>")
    public static let modeMotion = svg("<path fill=\"currentColor\" d=\"M10.94 5.44a1.5 1.5 0 0 1 2.12 0l5.502 5.5a1.5 1.5 0 0 1 0 2.121l-5.501 5.502a1.5 1.5 0 0 1-2.121 0l-5.502-5.502a1.5 1.5 0 0 1 0-2.121zm1.414.706a.5.5 0 0 0-.707 0l-5.501 5.501a.5.5 0 0 0 0 .707l5.5 5.502a.5.5 0 0 0 .707 0l5.502-5.502a.5.5 0 0 0 0-.707zm-1.207 2.001a.5.5 0 0 1 .707 0l3.5 3.5a.5.5 0 0 1 0 .707l-3.5 3.5a.5.5 0 1 1-.707-.707l3.146-3.146-3.146-3.147a.5.5 0 0 1 0-.707m-2 2a.5.5 0 0 1 .707 0l1.5 1.5a.5.5 0 0 1 0 .707l-1.5 1.5a.5.5 0 1 1-.707-.707l1.146-1.146-1.146-1.147a.5.5 0 0 1 0-.707\"/>")
    public static let modeDev = svg("<path fill=\"currentColor\" d=\"M13.631 6.018a.5.5 0 0 1 .367.513l-.016.1-3 11-.036.095a.5.5 0 0 1-.93-.358l3-11 .037-.095a.5.5 0 0 1 .578-.255M8.224 8.582a.501.501 0 0 1 .693.693l-.064.079L6.206 12l2.647 2.646a.5.5 0 1 1-.707.707l-3-3a.5.5 0 0 1 0-.707l3-3zm6.922.064a.5.5 0 0 1 .707 0l3 3a.5.5 0 0 1 0 .707l-3 3-.078.065a.5.5 0 0 1-.694-.693l.065-.079L17.792 12l-2.646-2.646a.5.5 0 0 1 0-.707\"/>")

    public static func image(_ svg: String, description: String? = nil, size: NSSize = NSSize(width: 24, height: 24)) -> NSImage {
        let image = svg.data(using: .utf8).flatMap(NSImage.init(data:)) ?? NSImage(size: size)
        image.size = size
        image.isTemplate = svg != main
        image.accessibilityDescription = description
        return image
    }
}

public final class NativeHoverButton: NSButton {
    var restingBackground: NSColor = .clear { didSet { updatePaint() } }
    var hoverBackground: NSColor = NativeWebChromeTokens.surface { didSet { updatePaint() } }
    var selectedBackground: NSColor = NativeWebChromeTokens.accent { didSet { updatePaint() } }
    var selected = false { didSet { updatePaint() } }
    var radius: CGFloat = 5 { didSet { layer?.cornerRadius = radius } }
    private var hovered = false { didSet { updatePaint() } }

    public override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeInKeyWindow, .inVisibleRect], owner: self))
    }

    public override func mouseEntered(with event: NSEvent) { hovered = true }
    public override func mouseExited(with event: NSEvent) { hovered = false }

    private func updatePaint() {
        wantsLayer = true
        layer?.cornerRadius = radius
        layer?.backgroundColor = (selected ? selectedBackground : hovered ? hoverBackground : restingBackground).cgColor
    }
}
