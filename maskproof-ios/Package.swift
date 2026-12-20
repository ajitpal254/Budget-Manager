// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "MaskproofCore",
    platforms: [.iOS(.v16), .macOS(.v13)],
    products: [.library(name: "MaskproofCore", targets: ["MaskproofCore"])],
    targets: [
        .target(name: "MaskproofCore"),
        .testTarget(name: "MaskproofCoreTests", dependencies: ["MaskproofCore"]),
    ]
)
