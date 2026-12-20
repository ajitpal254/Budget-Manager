import CoreGraphics

public enum Redactor {
    /// Burns opaque black into the pixels of a new bitmap. Never an overlay.
    public static func blackout(_ image: CGImage, regions: [Region]) -> CGImage? {
        let w = image.width, h = image.height
        guard let ctx = CGContext(
            data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
        ) else { return nil }

        ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
        ctx.setFillColor(CGColor(red: 0, green: 0, blue: 0, alpha: 1))
        for r in regions where r.accepted {
            // Normalized top-left origin -> CoreGraphics bottom-left pixels.
            // .integral rounds outward so edge pixels are always covered.
            let rect = CGRect(
                x: r.rect.minX * CGFloat(w),
                y: (1 - r.rect.maxY) * CGFloat(h),
                width: r.rect.width * CGFloat(w),
                height: r.rect.height * CGFloat(h)
            ).integral
            ctx.fill(rect)
        }
        return ctx.makeImage()
    }
}
