import SwiftUI
import UniformTypeIdentifiers
import PhotosUI
import Photos
import UIKit

private struct OfficeSelection: Identifiable {
    let id: String
}

struct APIOfficeDetail: View {
    @ObservedObject var store: APIStore
    let kind: OfficeKind
    let initial: APIValue
    let options: APIValue
    let finance: APIValue
    @State private var details: APIValue = .null
    @State private var action: OfficeSelection?
    @State private var picking = false
    @State private var camera = false
    @State private var pickedPhoto: PhotosPickerItem?
    @State private var photoScope = ""
    @State private var pendingPhoto: Data?
    @State private var pendingPhotoID = UUID().uuidString
    @State private var photoMessage = ""
    @State private var busy = false
    @State private var problem = ""
    @State private var preview: URL?
    @State private var showFile = false
    private var base: String { kind.base + "/" + initial.id }
    private var row: APIValue {
        let current = details[kind.team ? "record" : "item"]
        return current.isNull ? initial : current
    }
    private var data: APIValue { row["data"] }
    private var actions: [String] {
        OfficeFormat.actions(kind, row, manager: store.manager, mine: row["ownerId"].string == store.userID)
    }
    private let textFields = [
        ("counterparty","Protistrana"),("reference","Reference"),("direction","Směr"),("category","Kategorie"),
        ("date","Datum"),("dueDate","Splatnost"),("depositDue","Splatnost zálohy"),("neededOn","Potřeba do"),
        ("supplier","Dodavatel"),("quantity","Množství"),("unit","Jednotka"),("paidOn","Datum úhrady"),
        ("startMonth","Od měsíce"),("endMonth","Do měsíce"),("day","Den splatnosti"),("note","Poznámka"),
        ("reason","Důvod"),("decisionReason","Důvod rozhodnutí"),("lastReason","Poslední změna")
    ]
    private let amounts = [
        ("amountMinor","Částka"),("actualMinor","Zaplaceno"),("estimatedMinor","Odhad"),("paidMinor","Uhrazeno"),
        ("givenMinor","Předáno"),("spentMinor","Čerpáno"),("returnedMinor","Vráceno"),("priceMinor","Cena zakázky"),
        ("depositMinor","Záloha"),("budgetMinor","Rozpočet nákladů")
    ]
    var body: some View {
        List {
            Section {
                Text(OfficeFormat.name(row)).font(.title3.bold())
                LabeledContent("Stav", value: OfficeFormat.label(row["status"].string))
                ForEach(["ownerName","beneficiaryName","jobTitle"], id: \.self) { key in
                    if !initial[key].string.isEmpty { Text(initial[key].string) }
                }
                ForEach(textFields, id: \.0) { key, title in
                    if !data[key].string.isEmpty { LabeledContent(title, value: OfficeFormat.label(data[key].string)) }
                }
                ForEach(amounts, id: \.0) { key, title in
                    if !data[key].isNull { LabeledContent(title, value: OfficeFormat.money(data[key])) }
                }
                if kind == .leave {
                    LabeledContent("Od", value: timestamp(data["startAt"]))
                    LabeledContent("Do", value: timestamp(data["endAt"]))
                }
                if kind == .advance {
                    LabeledContent("Zůstatek", value: OfficeFormat.money(.n(data["givenMinor"].int - data["spentMinor"].int - data["returnedMinor"].int)))
                }
            }
            if !data["invoice"].isNull {
                Section("Faktura") {
                    ForEach([("number","Číslo"),("issuedOn","Datum vystavení"),("variableSymbol","Variabilní symbol"),("bankAccount","Účet"),("supplierName","Dodavatel"),("customerName","Odběratel")], id: \.0) { key, title in
                        if !data["invoice"][key].string.isEmpty { LabeledContent(title, value: data["invoice"][key].string) }
                    }
                    if !data["invoiceFile"].isNull {
                        Button("Otevřít PDF") { Task { await open(base + "/invoice-file", name: "faktura.pdf") } }
                    } else if row["status"].string != "void" { Button("Přiložit PDF") { picking = true } }
                }
            }
            if kind == .purchase {
                Section("Účtenky a doklady") {
                    ForEach(details["receipts"].array, id: \.id) { file in
                        Button(file.title) { Task { await open(base + "/receipt/" + file.id, name: file.title) } }
                    }
                    if store.writer && !store.isRolePreview && store.online && (store.manager || row["ownerId"].string == store.userID) {
                        if pendingPhoto != nil {
                            Button("Znovu odeslat účtenku") { Task { await sendReceiptPhoto() } }
                            Button("Zahodit neodeslanou přílohu", role: .destructive) { pendingPhoto = nil }
                        } else {
                            if UIImagePickerController.isSourceTypeAvailable(.camera) {
                                Button { photoScope = store.scope; camera = true } label: { Label("Vyfotit účtenku", systemImage: "camera") }
                            }
                            PhotosPicker(selection: $pickedPhoto, matching: .images) { Label("Vybrat z Fotek", systemImage: "photo") }
                            Button { picking = true } label: { Label("Přidat soubor nebo PDF", systemImage: "doc") }
                        }
                    }
                    if !photoMessage.isEmpty { Text(photoMessage).font(.caption).foregroundStyle(.secondary) }
                }
            }
            if !actions.isEmpty {
                Section("Dostupné kroky") {
                    ForEach(actions, id: \.self) { name in
                        Button(name == "void" ? "Stornovat" : OfficeFormat.label(name)) { action = OfficeSelection(id: name) }
                    }
                }.disabled(!store.online || (details.isNull && !(kind == .advance && !store.manager)))
            }
            if !details["history"].array.isEmpty {
                Section("Historie") {
                    ForEach(Array(details["history"].array.enumerated()), id: \.offset) { _, event in
                        VStack(alignment: .leading) {
                            Text(OfficeFormat.label(event["action"].string))
                            Text([timestamp(event["at"]), event["actor_name"].string, event["name"].string].filter { !$0.isEmpty }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            }
            if busy { ProgressView() }
            if !problem.isEmpty { Text(problem).foregroundStyle(.red) }
        }.disabled(busy)
        .navigationTitle(kind.title).navigationBarTitleDisplayMode(.inline)
        .task { await load() }.refreshable { await load() }
        .sheet(item: $action, onDismiss: { Task { await load() } }) { selected in
            APIOfficeEditor(store: store, kind: kind, options: options, finance: finance, row: row, action: selected.id, conflicts: details["conflicts"].array)
        }
        .fileImporter(isPresented: $picking, allowedContentTypes: kind == .bill ? [.pdf] : [.jpeg, .png, .pdf]) { result in
            Task { await upload(result) }
        }
        .sheet(isPresented: $camera) {
            APICamera { bytes in
                let scope = photoScope
                Task { await prepareReceiptPhoto(bytes, saveToPhotos: true, scope: scope) }
            }
        }
        .onChange(of: pickedPhoto) { _, item in
            guard let item else { return }
            let scope = store.scope
            Task {
                defer { pickedPhoto = nil }
                do {
                    guard let bytes = try await item.loadTransferable(type: Data.self) else { throw APIError.local("Fotografii nelze načíst.") }
                    await prepareReceiptPhoto(bytes, saveToPhotos: false, scope: scope)
                } catch { if scope == store.scope { problem = error.localizedDescription } }
            }
        }
        .onChange(of: store.scope) { _, _ in
            pendingPhoto = nil; photoScope = ""; pickedPhoto = nil; camera = false; photoMessage = ""; details = .null
        }
        .sheet(isPresented: $showFile, onDismiss: cleanup) {
            if let preview { APIQuickLook(url: preview) }
        }
        .onDisappear { if !showFile { cleanup() } }
    }
    private func timestamp(_ value: APIValue) -> String {
        Date(timeIntervalSince1970: value.double / 1000).formatted(date: .abbreviated, time: .shortened)
    }
    private func load() async {
        guard kind != .advance || store.manager else { return }
        do { details = try await store.get(base, refresh: true); problem = "" }
        catch { problem = error.localizedDescription }
    }
    private func cleanup() {
        if let preview { try? FileManager.default.removeItem(at: preview); self.preview = nil }
    }
    private func open(_ path: String, name: String) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let file = try await store.file(path)
            let ext = URL(fileURLWithPath: name).pathExtension.lowercased()
            let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathExtension(["png","jpg","jpeg","pdf"].contains(ext) ? ext : "pdf")
            try file.data.write(to: url, options: [.atomic, .completeFileProtection])
            preview = url; showFile = true
        } catch { problem = error.localizedDescription }
    }
    private func prepareReceiptPhoto(_ bytes: Data, saveToPhotos: Bool, scope: String) async {
        guard scope == store.scope, !busy, pendingPhoto == nil, kind == .purchase, store.writer, !store.isRolePreview else { return }
        busy = true
        defer { busy = false }
        do {
            guard let image = APIImage.thumbnail(bytes, maxPixels: 2048), let jpeg = APIImage.jpeg(image), jpeg.count <= 4 * 1024 * 1024 else { throw APIError.local("Fotografii nelze připravit do 4 MB.") }
            pendingPhoto = jpeg; pendingPhotoID = UUID().uuidString; photoScope = scope
            if saveToPhotos {
                let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
                guard scope == store.scope else { return }
                if status == .authorized || status == .limited {
                    do {
                        try await PHPhotoLibrary.shared().performChanges {
                            PHAssetCreationRequest.forAsset().addResource(with: .photo, data: bytes, options: nil)
                        }
                        if scope == store.scope { photoMessage = "Kopie uložena do Fotek." }
                    } catch { if scope == store.scope { photoMessage = "Kopii do Fotek se nepodařilo uložit." } }
                } else { photoMessage = "Uložení do Fotek není povolené." }
            }
            guard scope == store.scope else { return }
            try await uploadPendingReceipt()
        } catch { if scope == store.scope { problem = error.localizedDescription } }
    }
    private func sendReceiptPhoto() async {
        guard !busy, photoScope == store.scope else { return }
        busy = true
        defer { busy = false }
        do { try await uploadPendingReceipt() }
        catch { if photoScope == store.scope { problem = error.localizedDescription } }
    }
    private func uploadPendingReceipt() async throws {
        let scope = photoScope
        guard scope == store.scope, let bytes = pendingPhoto, store.online, store.writer, !store.isRolePreview else { throw APIError.local("Připojte se k internetu a ověřte přístup.") }
        try await store.upload(base + "/receipts/" + pendingPhotoID, bytes: bytes, type: "image/jpeg", headers: ["if-match": row["version"].string, "x-file-name": "uctenka.jpg"])
        guard scope == store.scope else { return }
        pendingPhoto = nil
        await load()
    }
    private func upload(_ result: Result<URL, Error>) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let url = try result.get()
            let access = url.startAccessingSecurityScopedResource()
            defer { if access { url.stopAccessingSecurityScopedResource() } }
            let info = try url.resourceValues(forKeys: [.fileSizeKey, .contentTypeKey])
            guard let size = info.fileSize, size <= 4 * 1024 * 1024, let mime = info.contentType?.preferredMIMEType else { throw APIError.local("Vyberte doklad do 4 MB.") }
            let fileID = UUID().uuidString
            let suffix = kind == .bill ? "/invoice-file/" : "/receipts/"
            let headers = ["if-match": row["version"].string, "x-file-name": url.lastPathComponent.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "doklad"]
            try await store.upload(base + suffix + fileID, bytes: Data(contentsOf: url), type: mime, headers: headers)
            await load()
        } catch where (error as NSError).code == NSUserCancelledError {} catch { problem = error.localizedDescription }
    }
}
