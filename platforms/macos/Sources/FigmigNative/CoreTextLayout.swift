import CoreGraphics
import CoreText
import Foundation

enum NativeTextAlignment: Sendable, Equatable {
    case leading
    case center
    case trailing

    fileprivate var flushFactor: CGFloat {
        switch self {
        case .leading: 0
        case .center: 0.5
        case .trailing: 1
        }
    }
}

struct NativeTextLayoutRequest: Sendable {
    let text: String
    let fontFamily: String
    var fontStyle: String? = nil
    var fontWeight: Int = 400
    var fontSize: CGFloat
    var letterSpacing: CGFloat = 0
    var lineHeight: CGFloat? = nil
    var maximumWidth: CGFloat? = nil
    var maximumLines: Int? = nil
    var alignment: NativeTextAlignment = .leading
    var decodedFirstLineOriginX: CGFloat? = nil
    var decodedFirstBaseline: CGFloat? = nil
}

/// Structure-of-arrays output for one CoreText fallback run. The Metal text
/// backend consumes glyphs and positions without projecting one Swift object
/// per glyph.
struct NativePositionedGlyphRun {
    let font: CTFont
    let postScriptName: String
    let stringRange: CFRange
    let glyphs: [CGGlyph]
    let positions: [CGPoint]
    let advances: [CGSize]
    let stringIndices: [CFIndex]

    var glyphCount: Int { glyphs.count }
}

struct NativeTextLineLayout {
    let stringRange: CFRange
    let baselineY: CGFloat
    let typographicWidth: CGFloat
    let ascent: CGFloat
    let descent: CGFloat
    let leading: CGFloat
    let runs: [NativePositionedGlyphRun]

    var glyphCount: Int {
        runs.reduce(into: 0) { $0 += $1.glyphCount }
    }
}

struct NativeTextLayout {
    let lines: [NativeTextLineLayout]
    let typographicBounds: CGRect
    let resolvedPrimaryPostScriptName: String

    var glyphCount: Int {
        lines.reduce(into: 0) { $0 += $1.glyphCount }
    }
}

enum CoreTextLayoutError: LocalizedError {
    case invalidFontSize
    case invalidLineHeight
    case invalidMaximumWidth
    case invalidMaximumLines
    case lineBreakDidNotAdvance(Int)

    var errorDescription: String? {
        switch self {
        case .invalidFontSize:
            return "CoreText layout requires a finite positive font size."
        case .invalidLineHeight:
            return "CoreText layout requires a finite positive line height."
        case .invalidMaximumWidth:
            return "CoreText layout requires a finite positive maximum width."
        case .invalidMaximumLines:
            return "CoreText layout requires a positive maximum line count."
        case let .lineBreakDidNotAdvance(index):
            return "CoreText line breaking did not advance at UTF-16 index \(index)."
        }
    }
}

/// A worker-confined CoreText shaper. Create one instance per text-layout
/// worker so the CTFont cache needs no lock on the hot path.
final class CoreTextLayoutEngine {
    private struct FontKey: Hashable {
        let family: String
        let style: String
        let weight: Int
        let sizeBits: UInt64
    }

    private var fontCache: [FontKey: CTFont] = [:]

    func layout(_ request: NativeTextLayoutRequest) throws -> NativeTextLayout {
        guard request.fontSize.isFinite, request.fontSize > 0 else {
            throw CoreTextLayoutError.invalidFontSize
        }
        if let lineHeight = request.lineHeight,
           (!lineHeight.isFinite || lineHeight <= 0) {
            throw CoreTextLayoutError.invalidLineHeight
        }
        if let maximumWidth = request.maximumWidth,
           (!maximumWidth.isFinite || maximumWidth <= 0) {
            throw CoreTextLayoutError.invalidMaximumWidth
        }
        if let maximumLines = request.maximumLines, maximumLines <= 0 {
            throw CoreTextLayoutError.invalidMaximumLines
        }

        let primaryFont = resolveFont(
            family: request.fontFamily,
            style: request.fontStyle,
            weight: request.fontWeight,
            size: request.fontSize
        )
        let attributes: [CFString: Any] = [
            kCTFontAttributeName: primaryFont,
            kCTKernAttributeName: request.letterSpacing,
            kCTLigatureAttributeName: 1,
        ]
        let attributed = CFAttributedStringCreate(
            kCFAllocatorDefault,
            request.text as CFString,
            attributes as CFDictionary
        )!
        let typesetter = CTTypesetterCreateWithAttributedString(attributed)
        let utf16Length = CFAttributedStringGetLength(attributed)
        let maximumLines = request.maximumLines ?? Int.max
        let breakWidth = request.maximumWidth ?? CGFloat.greatestFiniteMagnitude
        var lines: [NativeTextLineLayout] = []
        lines.reserveCapacity(min(maximumLines, max(1, request.text.count / 24)))
        var cursor = 0
        var lineTop: CGFloat = 0
        var maximumLineWidth: CGFloat = 0

        if utf16Length == 0 {
            let ascent = CTFontGetAscent(primaryFont)
            let descent = CTFontGetDescent(primaryFont)
            let leading = CTFontGetLeading(primaryFont)
            let naturalHeight = ascent + descent + leading
            let lineAdvance = request.lineHeight ?? naturalHeight
            let baseline = request.decodedFirstBaseline
                ?? max(0, (lineAdvance - naturalHeight) * 0.5) + ascent
            lines.append(NativeTextLineLayout(
                stringRange: CFRange(location: 0, length: 0),
                baselineY: baseline,
                typographicWidth: 0,
                ascent: ascent,
                descent: descent,
                leading: leading,
                runs: []
            ))
            lineTop = lineAdvance
        }

        while cursor < utf16Length, lines.count < maximumLines {
            var length = CTTypesetterSuggestLineBreak(typesetter, cursor, Double(breakWidth))
            if length <= 0 {
                length = CTTypesetterSuggestClusterBreak(typesetter, cursor, Double(breakWidth))
            }
            guard length > 0 else {
                throw CoreTextLayoutError.lineBreakDidNotAdvance(cursor)
            }
            let stringRange = CFRange(location: cursor, length: length)
            let line = CTTypesetterCreateLine(typesetter, stringRange)
            var ascent: CGFloat = 0
            var descent: CGFloat = 0
            var leading: CGFloat = 0
            let width = CGFloat(CTLineGetTypographicBounds(
                line,
                &ascent,
                &descent,
                &leading
            ))
            let naturalHeight = ascent + descent + leading
            let lineAdvance = request.lineHeight ?? naturalHeight
            let baseline = lines.isEmpty
                ? request.decodedFirstBaseline
                    ?? lineTop + max(0, (lineAdvance - naturalHeight) * 0.5) + ascent
                : lineTop + max(0, (lineAdvance - naturalHeight) * 0.5) + ascent
            let alignmentWidth = request.maximumWidth ?? width
            let penOffset = lines.isEmpty
                ? request.decodedFirstLineOriginX
                    ?? CGFloat(CTLineGetPenOffsetForFlush(
                        line,
                        request.alignment.flushFactor,
                        Double(alignmentWidth)
                    ))
                : CGFloat(CTLineGetPenOffsetForFlush(
                    line,
                    request.alignment.flushFactor,
                    Double(alignmentWidth)
                ))
            let runs = positionedRuns(
                in: line,
                baselineY: baseline,
                horizontalOffset: penOffset
            )
            lines.append(NativeTextLineLayout(
                stringRange: stringRange,
                baselineY: baseline,
                typographicWidth: width,
                ascent: ascent,
                descent: descent,
                leading: leading,
                runs: runs
            ))
            maximumLineWidth = max(maximumLineWidth, width)
            lineTop += lineAdvance
            cursor += length
        }

        return NativeTextLayout(
            lines: lines,
            typographicBounds: CGRect(
                x: 0,
                y: 0,
                width: request.maximumWidth ?? maximumLineWidth,
                height: lineTop
            ),
            resolvedPrimaryPostScriptName: CTFontCopyPostScriptName(primaryFont) as String
        )
    }

    private func positionedRuns(
        in line: CTLine,
        baselineY: CGFloat,
        horizontalOffset: CGFloat
    ) -> [NativePositionedGlyphRun] {
        let sourceRuns = CTLineGetGlyphRuns(line) as NSArray
        var result: [NativePositionedGlyphRun] = []
        result.reserveCapacity(sourceRuns.count)
        for case let run as CTRun in sourceRuns {
            let glyphCount = CTRunGetGlyphCount(run)
            guard glyphCount > 0 else { continue }
            var glyphs = [CGGlyph](repeating: 0, count: glyphCount)
            var positions = [CGPoint](repeating: .zero, count: glyphCount)
            var advances = [CGSize](repeating: .zero, count: glyphCount)
            var stringIndices = [CFIndex](repeating: 0, count: glyphCount)
            let all = CFRange(location: 0, length: 0)
            CTRunGetGlyphs(run, all, &glyphs)
            CTRunGetPositions(run, all, &positions)
            CTRunGetAdvances(run, all, &advances)
            CTRunGetStringIndices(run, all, &stringIndices)
            for index in positions.indices {
                positions[index].x += horizontalOffset
                positions[index].y = baselineY - positions[index].y
            }
            let attributes = CTRunGetAttributes(run) as NSDictionary
            let runFont = attributes[kCTFontAttributeName] as! CTFont
            result.append(NativePositionedGlyphRun(
                font: runFont,
                postScriptName: CTFontCopyPostScriptName(runFont) as String,
                stringRange: CTRunGetStringRange(run),
                glyphs: glyphs,
                positions: positions,
                advances: advances,
                stringIndices: stringIndices
            ))
        }
        return result
    }

    private func resolveFont(
        family: String,
        style: String?,
        weight: Int,
        size: CGFloat
    ) -> CTFont {
        let normalizedStyle = style?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let key = FontKey(
            family: family,
            style: normalizedStyle,
            weight: weight,
            sizeBits: Double(size).bitPattern
        )
        if let cached = fontCache[key] {
            return cached
        }
        var descriptorAttributes: [CFString: Any] = [
            kCTFontFamilyNameAttribute: family,
            kCTFontTraitsAttribute: [
                kCTFontWeightTrait: coreTextWeight(cssWeight: weight),
            ] as CFDictionary,
        ]
        if !normalizedStyle.isEmpty {
            descriptorAttributes[kCTFontStyleNameAttribute] = normalizedStyle
        }
        let descriptor = CTFontDescriptorCreateWithAttributes(descriptorAttributes as CFDictionary)
        let font = CTFontCreateWithFontDescriptor(descriptor, size, nil)
        fontCache[key] = font
        return font
    }

    private func coreTextWeight(cssWeight: Int) -> CGFloat {
        let clamped = max(100, min(cssWeight, 900))
        let anchors: [(Int, CGFloat)] = [
            (100, -0.80),
            (200, -0.60),
            (300, -0.40),
            (400, 0.00),
            (500, 0.23),
            (600, 0.30),
            (700, 0.40),
            (800, 0.56),
            (900, 0.62),
        ]
        guard let upperIndex = anchors.firstIndex(where: { $0.0 >= clamped }) else {
            return anchors.last!.1
        }
        guard upperIndex > 0 else { return anchors[0].1 }
        let lower = anchors[upperIndex - 1]
        let upper = anchors[upperIndex]
        let t = CGFloat(clamped - lower.0) / CGFloat(upper.0 - lower.0)
        return lower.1 + (upper.1 - lower.1) * t
    }
}
