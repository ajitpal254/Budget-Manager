import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

public enum Exporter {
    public enum Failure: Error { case destination, finalize }

    /// Encodes from the bitmap only, with no source properties passed in,
    /// so EXIF, GPS and XMP from the original are never copied.
    public static func exportJPEG(_ image: CGImage, to url: URL, quality: Double = 0.92) throws {
        guard let dest = CGImageDestinationCreateWithURL(
            url as CFURL, UTType.jpeg.identifier as CFString, 1, nil
        ) else { throw Failure.destination }
        CGImageDestinationAddImage(
            dest, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        guard CGImageDestinationFinalize(dest) else { throw Failure.finalize }
    }
}
