import SwiftUI

@main
struct MaskproofApp: App {
    @State private var showSplash = true

    var body: some Scene {
        WindowGroup {
            ZStack {
                ContentView()
                if showSplash { SplashView().transition(.opacity) }
            }
            .preferredColorScheme(.dark)
            .tint(Theme.cyan)
            .task {
                try? await Task.sleep(for: .seconds(1.2))
                withAnimation { showSplash = false }
            }
        }
    }
}
