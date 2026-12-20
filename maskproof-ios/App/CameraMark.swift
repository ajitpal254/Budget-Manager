import SwiftUI

/// The logo mark drawn in vector: camera outline with a black redaction bar across the lens.
struct CameraMark: View {
    var width: CGFloat = 140

    var body: some View {
        let h = width * 0.8
        ZStack {
            RoundedRectangle(cornerRadius: width * 0.1)
                .stroke(Theme.gradient, lineWidth: width * 0.045)
                .frame(width: width, height: h * 0.78)
                .offset(y: h * 0.11)
            RoundedRectangle(cornerRadius: width * 0.04)
                .stroke(Theme.gradient, lineWidth: width * 0.045)
                .frame(width: width * 0.34, height: h * 0.2)
                .offset(y: -h * 0.36)
            Circle()
                .stroke(Theme.gradient, lineWidth: width * 0.045)
                .frame(width: width * 0.42)
                .offset(y: h * 0.11)
            RoundedRectangle(cornerRadius: width * 0.02)
                .fill(.black)
                .frame(width: width * 1.1, height: h * 0.2)
                .offset(y: h * 0.11)
        }
        .frame(width: width * 1.1, height: h)
        .shadow(color: Theme.cyan.opacity(0.45), radius: width * 0.1)
        .accessibilityLabel("Maskproof logo")
    }
}
