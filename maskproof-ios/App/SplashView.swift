import SwiftUI

struct SplashView: View {
    var body: some View {
        ZStack {
            Theme.background.ignoresSafeArea()
            VStack(spacing: 18) {
                Spacer()
                CameraMark(width: 150)
                (Text("Mask").foregroundColor(.white) + Text("proof").foregroundColor(Theme.cyan))
                    .font(.system(size: 44, weight: .bold))
                Text("ON-DEVICE PHOTO REDACTION")
                    .font(.footnote).tracking(2).foregroundStyle(.white.opacity(0.7))
                Spacer()
                VStack(spacing: 4) {
                    Text("100% ON-DEVICE · NO CLOUD · NO TELEMETRY").font(.caption.weight(.semibold))
                    Text("Zero data collected · Hard-wired privacy").font(.caption2).foregroundStyle(.white.opacity(0.6))
                }
                .foregroundStyle(.white)
                .padding(.vertical, 12).padding(.horizontal, 20)
                .background(.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 16))
                .overlay(RoundedRectangle(cornerRadius: 16).stroke(Theme.gradient.opacity(0.6), lineWidth: 1))
                .padding(.bottom, 24)
            }
            .padding(.horizontal)
        }
    }
}

#Preview { SplashView() }
