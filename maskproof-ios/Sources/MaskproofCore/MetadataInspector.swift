import Foundation
import ImageIO

public enum MetadataInspector {
    // shortcut: checks ImageIO property groups only, not raw XMP packets; add CGImageMetadata scan in Phase 4.
    private static let sensitive: [CFString] = [
        kCGImagePropertyExifDictionary, kCGImagePropertyGPSDictionary,
        kCGImagePropertyTIFFDictionary, kCGImagePropertyIPTCDictionary,
        kCGImagePropertyMakerAppleDictionary, kCGImagePropertyExifAuxDictionary,
    ]

    public static func inspect(data: Data) -> [String] {
        guard let src = CGImageSourceCreateWithData(data as CFData, nil) else { return [] }
        return names(src)
    }

    public static func inspect(url: URL) -> [String] {
        guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { return [] }
        return names(src)
    }

    private static func names(_ src: CGImageSource) -> [String] {
        guard let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any] else { return [] }
        return sensitive.filter { props[$0] != nil }.map { $0 as String }
    }
}
