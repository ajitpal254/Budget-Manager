import SwiftUI

/// Colors sampled from the Maskproof logo.
enum Theme {
    static let background = Color(red: 10 / 255, green: 14 / 255, blue: 23 / 255)
    static let cyan = Color(red: 0, green: 229 / 255, blue: 1)
    static let violet = Color(red: 176 / 255, green: 48 / 255, blue: 1)
    static let gradient = LinearGradient(colors: [cyan, violet], startPoint: .topLeading, endPoint: .bottomTrailing)
}
