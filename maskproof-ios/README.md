# Maskproof iOS: Phase 1

`MaskproofCore` (Swift package): region model with undo/redo, full-res loader with orientation applied, blackout renderer, metadata-free JPEG exporter, metadata inspector.
`App/`: minimal SwiftUI shell (import, drag boxes, undo/redo, export, share).

## Run on a Mac
```bash
cd maskproof-ios && swift test
```
App: in Xcode create an iOS App project named Maskproof (iOS 17+, SwiftUI), delete its default files, add `App/*.swift`, then File > Add Package Dependencies > Add Local... > this folder, and link `MaskproofCore`. PhotosPicker needs no photo-library permission string.

Status: written on Linux with no Swift toolchain, so nothing here has been compiled or run yet.
