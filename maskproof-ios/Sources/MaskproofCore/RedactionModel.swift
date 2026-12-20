import Foundation

/// Region list with undo/redo. Edits never touch pixels; the original image stays immutable.
public struct RedactionModel {
    public private(set) var regions: [Region] = []
    private var undoStack: [[Region]] = []
    private var redoStack: [[Region]] = []

    public init() {}

    public var canUndo: Bool { !undoStack.isEmpty }
    public var canRedo: Bool { !redoStack.isEmpty }

    public mutating func add(_ region: Region) {
        snapshot()
        regions.append(region)
    }

    public mutating func remove(id: UUID) {
        snapshot()
        regions.removeAll { $0.id == id }
    }

    public mutating func undo() {
        guard let previous = undoStack.popLast() else { return }
        redoStack.append(regions)
        regions = previous
    }

    public mutating func redo() {
        guard let next = redoStack.popLast() else { return }
        undoStack.append(regions)
        regions = next
    }

    private mutating func snapshot() {
        undoStack.append(regions)
        redoStack.removeAll()
    }
}
