import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
import XCTest
@testable import MaskproofCore

final class PipelineTests: XCTestCase {
    /// 100x100 white JPEG carrying fake EXIF and GPS.
    private func makeSource() throws -> Data {
        let ctx = CGContext(data: nil, width: 100, height: 100, bitsPerComponent: 8, bytesPerRow: 0,
                            space: CGColorSpaceCreateDeviceRGB(),
                            bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
        ctx.fill(CGRect(x: 0, y: 0, width: 100, height: 100))
        let img = ctx.makeImage()!
        let out = NSMutableData()
        let dest = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil)!
        let props: [CFString: Any] = [
            kCGImagePropertyExifDictionary: [kCGImagePropertyExifUserComment: "secret"],
            kCGImagePropertyGPSDictionary: [kCGImagePropertyGPSLatitude: 12.3, kCGImagePropertyGPSLatitudeRef: "N"],
        ]
        CGImageDestinationAddImage(dest, img, props as CFDictionary)
        XCTAssertTrue(CGImageDestinationFinalize(dest))
        return out as Data
    }

    private func pixel(_ image: CGImage, x: Int, y: Int) -> [UInt8] {
        let data = image.dataProvider!.data! as Data
        let i = y * image.bytesPerRow + x * (image.bitsPerPixel / 8)
        return [data[i], data[i + 1], data[i + 2]]
    }

    func testSourceHasMetadata() throws {
        let found = MetadataInspector.inspect(data: try makeSource())
        XCTAssertTrue(found.contains(kCGImagePropertyGPSDictionary as String))
    }

    func testBlackoutIsBurnedIntoPixels() throws {
        let image = try XCTUnwrap(ImageLoader.load(data: try makeSource()))
        let region = Region(rect: CGRect(x: 0.2, y: 0.2, width: 0.4, height: 0.4)) // pixels 20...60
        let out = try XCTUnwrap(Redactor.blackout(image, regions: [region]))
        XCTAssertEqual(pixel(out, x: 40, y: 40), [0, 0, 0])
        XCTAssertEqual(pixel(out, x: 90, y: 90), [255, 255, 255])
    }

    func testUnacceptedRegionIsNotApplied() throws {
        let image = try XCTUnwrap(ImageLoader.load(data: try makeSource()))
        let region = Region(rect: CGRect(x: 0, y: 0, width: 1, height: 1), kind: .face, accepted: false)
        let out = try XCTUnwrap(Redactor.blackout(image, regions: [region]))
        XCTAssertEqual(pixel(out, x: 50, y: 50), [255, 255, 255])
    }

    func testExportStripsMetadata() throws {
        let image = try XCTUnwrap(ImageLoader.load(data: try makeSource()))
        let out = try XCTUnwrap(Redactor.blackout(image, regions: []))
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("maskproof-test.jpg")
        try Exporter.exportJPEG(out, to: url)
        XCTAssertEqual(MetadataInspector.inspect(url: url), [])
    }

    func testUndoRedo() {
        var m = RedactionModel()
        let r = Region(rect: .init(x: 0, y: 0, width: 0.5, height: 0.5))
        m.add(r)
        m.undo()
        XCTAssertTrue(m.regions.isEmpty)
        m.redo()
        XCTAssertEqual(m.regions, [r])
    }
}
