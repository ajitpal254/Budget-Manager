import MaskproofCore
import PhotosUI
import SwiftUI

struct ContentView: View {
    @State private var pick: PhotosPickerItem?
    @State private var image: CGImage?
    @State private var removed: [String] = []
    @State private var model = RedactionModel()
    @State private var drag: CGRect?
    @State private var exported: URL?
    @State private var error: String?

    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                if let image {
                    canvas(image)
                    HStack {
                        Button("Undo") { model.undo() }.disabled(!model.canUndo)
                        Button("Redo") { model.redo() }.disabled(!model.canRedo)
                        Button("Export") { export(image) }.buttonStyle(.borderedProminent)
                    }
                    if !removed.isEmpty { Text("Removed metadata: \(removed.joined(separator: ", "))").font(.footnote) }
                    if let exported { ShareLink(item: exported) }
                } else {
                    ContentUnavailableView("Pick a photo", systemImage: "photo")
                }
                if let error { Text(error).foregroundStyle(.red) }
            }
            .padding()
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle("Maskproof")
            .toolbar {
                PhotosPicker("Import", selection: $pick, matching: .images)
            }
            .onChange(of: pick) { _, item in load(item) }
        }
    }

    /// Image plus an overlay of exactly the same size, so normalized coordinates map 1:1.
    private func canvas(_ cg: CGImage) -> some View {
        Image(decorative: cg, scale: 1)
            .resizable().aspectRatio(contentMode: .fit)
            .overlay {
                GeometryReader { geo in
                    ZStack(alignment: .topLeading) {
                        ForEach(model.regions) { r in
                            Rectangle().fill(.black).frame(
                                width: r.rect.width * geo.size.width, height: r.rect.height * geo.size.height)
                                .offset(x: r.rect.minX * geo.size.width, y: r.rect.minY * geo.size.height)
                        }
                        if let d = drag {
                            Rectangle().stroke(.red, lineWidth: 2).frame(width: d.width, height: d.height)
                                .offset(x: d.minX, y: d.minY)
                        }
                    }
                    .contentShape(Rectangle())
                    .gesture(DragGesture(minimumDistance: 4)
                        .onChanged { v in
                            drag = CGRect(x: min(v.startLocation.x, v.location.x), y: min(v.startLocation.y, v.location.y),
                                          width: abs(v.translation.width), height: abs(v.translation.height))
                        }
                        .onEnded { _ in
                            if let d = drag {
                                let n = CGRect(x: d.minX / geo.size.width, y: d.minY / geo.size.height,
                                               width: d.width / geo.size.width, height: d.height / geo.size.height)
                                model.add(Region(rect: n.intersection(CGRect(x: 0, y: 0, width: 1, height: 1))))
                            }
                            drag = nil
                        })
                }
            }
    }

    private func load(_ item: PhotosPickerItem?) {
        Task {
            guard let data = try? await item?.loadTransferable(type: Data.self),
                  let cg = ImageLoader.load(data: data) else { error = "Could not read photo"; return }
            image = cg
            removed = MetadataInspector.inspect(data: data)
            model = RedactionModel()
            exported = nil
            error = nil
        }
    }

    private func export(_ cg: CGImage) {
        guard let out = Redactor.blackout(cg, regions: model.regions) else { error = "Render failed"; return }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("maskproof-\(UUID().uuidString).jpg")
        do {
            try Exporter.exportJPEG(out, to: url)
            // Phase 4 replaces this with the full verifier; for now confirm metadata is gone.
            let left = MetadataInspector.inspect(url: url)
            if left.isEmpty { exported = url; error = nil } else { exported = nil; error = "Metadata remains: \(left)" }
        } catch { self.error = "Export failed: \(error)" }
    }
}
