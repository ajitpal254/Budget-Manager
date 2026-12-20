import CoreGraphics
import Foundation

/// A redaction area. `rect` is normalized (0...1) with origin at the top-left of the image.
public struct Region: Identifiable, Equatable {
    public enum Kind { case manual, face, text, barcode, plate }

    public let id: UUID
    public var rect: CGRect
    public var kind: Kind
    /// Auto-detected regions start unaccepted until the user confirms them (Phase 2).
    public var accepted: Bool

    public init(rect: CGRect, kind: Kind = .manual, accepted: Bool = true) {
        self.id = UUID()
        self.rect = rect
        self.kind = kind
        self.accepted = accepted
    }
}
