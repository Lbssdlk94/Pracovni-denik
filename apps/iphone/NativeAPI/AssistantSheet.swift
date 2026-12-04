import SwiftUI
import Speech
import AVFoundation
import UniformTypeIdentifiers

// Same safe assistant endpoint as the web. Local and cloud modes do not download a model.
struct AssistantSheet: View {
    @ObservedObject var store: APIStore
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var mode = "basic"
    @State private var items: [AssistantTurn] = []
    @State private var scope = ""
    @State private var busy = false
    @State private var importing = false
    @State private var context = AssistantConversationContext()
    @State private var suggestions: [String] = []
    @State private var hasMore = false
    @State private var listening = false
    @State private var recognizer: SFSpeechRecognizer? = SFSpeechRecognizer(locale: Locale(identifier: "cs-CZ"))
    @State private var request: SFSpeechAudioBufferRecognitionRequest?
    @State private var task: SFSpeechRecognitionTask?
    private let engine = AVAudioEngine()
    private let modes = [("basic","Základní", true),("local","V zařízení", false),("cloud","Cloud", false)]
    private let quick = ["Co máme dnes za práci?","Ukaž nedokončené zakázky.","Najdi zákazníka Nováka.","Kolik hodin odpracoval Marek v listopadu?","Jaký materiál potřebujeme na zítřek?","Vytvoř servisní protokol.","Kolik hodin jsem dnes odpracoval?","Kteří zákazníci čekají na servis?","Vytvoř pracovní výkaz za tento měsíc."]

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        DiaryStatusBanner(text: modeNote, symbol: "sparkles")
                        if items.isEmpty {
                            Text("Napište běžný příkaz, nebo klepněte na rychlou akci. Změny se neuloží, dokud je nepotvrdíte.")
                                .font(.callout).foregroundStyle(.secondary)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        ForEach(items) { item in
                            VStack(alignment: .leading, spacing: 10) {
                                Text(item.text).font(.body).fixedSize(horizontal: false, vertical: true)
                                    .frame(maxWidth: .infinity, alignment: item.mine ? .trailing : .leading)
                                if let confirm = item.confirm {
                                    DiaryActionButton(title: "Potvrdit", symbol: "checkmark", prominent: true) { Task { await send(confirmId: confirm) } }
                                    DiaryActionButton(title: "Zrušit", symbol: "xmark") { Task { await send("", cancelId: confirm) } }
                                }
                            }
                            .padding(14)
                            .background(item.mine ? DiaryStyle.actionFill : DiaryStyle.soft, in: RoundedRectangle(cornerRadius: 22))
                            .foregroundStyle(item.mine ? Color.white : Color.primary)
                        }
                        if hasMore { DiaryActionButton(title: "Načíst dalších 8", symbol: "chevron.down") { Task { await send("Další") } }.disabled(busy) }
                        ForEach(Array(Set(suggestions)).sorted(), id: \.self) { sample in
                            DiaryActionButton(title: sample, symbol: "sparkles") { Task { await send(sample) } }.disabled(busy)
                        }
                        ForEach(quick, id: \.self) { sample in
                            DiaryActionButton(title: sample, symbol: "text.bubble") { Task { await send(sample) } }
                        }
                    }.padding(16)
                }
                VStack(spacing: 10) {
                    Picker("Režim", selection: $mode) {
                        ForEach(modes, id: \.0) { item in
                            Text(item.2 ? item.1 : item.1 + " · nedostupné").tag(item.0).disabled(!item.2)
                        }
                    }.pickerStyle(.segmented)
                    HStack(alignment: .bottom, spacing: 8) {
                        TextField("Například: Co máme dnes za práci?", text: $text, axis: .vertical)
                            .lineLimit(1...3).padding(12)
                            .background(DiaryStyle.background, in: RoundedRectangle(cornerRadius: 17))
                        if store.manager && !store.isRolePreview {
                            Button { importing = true } label: { Image(systemName: "paperclip").frame(width:44,height:50) }.disabled(busy || !store.online).accessibilityLabel("Import zákazníků nebo materiálu z CSV")
                        }
                        if recognizer != nil {
                            Button { toggleVoice() } label: {
                                Image(systemName: listening ? "stop.fill" : "mic")
                                    .frame(width: 50, height: 50)
                                    .background(listening ? Color.red.opacity(0.12) : DiaryStyle.soft, in: RoundedRectangle(cornerRadius: 17))
                                    .foregroundStyle(listening ? Color.red : DiaryStyle.accent)
                            }.buttonStyle(.plain).accessibilityLabel(listening ? "Zastavit diktování" : "Hlasové zadání")
                        }
                        Button { Task { await send(text) } } label: {
                            Image(systemName: "arrow.up").font(.body.weight(.semibold))
                                .frame(width: 50, height: 50)
                                .background(DiaryStyle.actionFill, in: RoundedRectangle(cornerRadius: 17))
                                .foregroundStyle(.white)
                        }.buttonStyle(.plain).disabled(busy).accessibilityLabel("Odeslat")
                    }
                }.padding(16).background(DiaryStyle.surface)
            }.background(DiaryStyle.background)
                .navigationTitle("Pracovní asistent")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Zavřít") { stopVoice(); dismiss() } }
                }
                .onAppear { loadHistory() }
                .onChange(of: store.scope) { _, _ in loadHistory() }
                .onDisappear { stopVoice() }
                .fileImporter(isPresented:$importing,allowedContentTypes:[.commaSeparatedText,.plainText,.tabSeparatedText]) { result in
                    Task { await importFile(result) }
                }
        }
    }
    private var modeNote: String {
        switch mode {
        case "local": return "Nedostupné. Model se nestahuje. Ministral 3B, Qwen ani Apple Foundation Models se v této verzi nezapínají."
        case "cloud": return "Nedostupné. Cloudový poskytovatel není zapojený a placené API se nevolá."
        default: return "Základní asistent bez AI. Stejná oprávnění jako ve zbytku deníku."
        }
    }
    func loadHistory() {
        let next = store.scope
        if next != scope { stopVoice(); scope = next; items = next.isEmpty ? [] : AssistantTurn.load(scope: next); context = AssistantConversationContext(); suggestions=[];hasMore=false;text="";mode="basic" }
    }
    func importFile(_ result:Result<URL,Error>) async {
        guard store.manager,!store.isRolePreview,store.online,!busy else{return}
        do {
            let url=try result.get()
            let accessing=url.startAccessingSecurityScopedResource()
            defer {if accessing{url.stopAccessingSecurityScopedResource()}}
            guard ["csv","txt","tsv"].contains(url.pathExtension.lowercased()) else {say("Použijte CSV, TXT nebo TSV.",mine:false);return}
            let handle=try FileHandle(forReadingFrom:url)
            defer {try? handle.close()}
            let bytes=try handle.read(upToCount:100001) ?? Data()
            guard bytes.count<=100000,let content=String(data:bytes,encoding:.utf8) else {say("Použijte textovou tabulku UTF-8 do 100 kB.",mine:false);return}
            await send(text.isEmpty ? "Načti tento soubor." : text,file:.object(["name":.s(String(url.lastPathComponent.prefix(120))),"text":.s(content)]))
        } catch {say("Soubor se nepodařilo přečíst.",mine:false)}
    }
    func send(_ value: String = "", confirmId: String? = nil, cancelId: String? = nil, file:APIValue?=nil) async {
        let clean = String(value.trimmingCharacters(in: .whitespacesAndNewlines).prefix(500))
        guard store.authenticated,!scope.isEmpty,scope==store.scope,!busy, confirmId != nil || cancelId != nil || file != nil || !clean.isEmpty else { return }
        guard !store.isRolePreview else {say("V náhledu role asistent změny neukládá. Vraťte se ke své roli.",mine:false);return}
        if file != nil && !store.manager{return}
        if mode != "basic" && confirmId == nil && cancelId == nil { say(modeNote, mine: false);return }
        if confirmId == nil && cancelId == nil { say(file.map{"Soubor "+$0["name"].string+": "+clean} ?? clean, mine: true); text = "" }
        if !store.online {
            if confirmId != nil || cancelId != nil || file != nil { say("Tuto akci bez připojení neprovedu. Nic se neuložilo.", mine: false); return }
            say(offlineReply(clean), mine: false);return
        }
        let ticket=store.generation, binding=scope
        busy = true
        defer { busy = false }
        let isCommand=confirmId==nil && cancelId==nil && file==nil
        var next=context
        var body: [String: APIValue] = ["text": .string(clean), "mode": .string("basic")]
        if isCommand { body["context"]=next.prepare(clean) }
        if let file {body["file"]=file}
        if let confirmId { body["confirmId"] = .string(confirmId) }
        if let cancelId { body["cancelId"] = .string(cancelId) }
        do {
            let payload=APIValue.object(body)
            guard try payload.data().count<=120000 else {say("Požadavek je příliš velký. Rozdělte tabulku.",mine:false);return}
            let result = try await store.write("/api/assistant", method: "POST", body: payload)
            guard ticket==store.generation,binding==store.scope,binding==scope else{return}
            if isCommand {next.accept(result);context=next;hasMore=result["hasMore"].bool}
            else if file != nil {hasMore=false}
            suggestions=result["suggestions"].array.map(\.string).filter{!$0.isEmpty}
            if let resolved=confirmId ?? cancelId {
                for index in items.indices where items[index].confirm==resolved {items[index].confirm=nil}
            }
            say(result["reply"].string.isEmpty ? "Asistent nevrátil odpověď." : result["reply"].string, mine: false, confirm: result["confirm"]["id"].string.isEmpty ? nil : result["confirm"]["id"].string)
        } catch {
            guard ticket==store.generation,binding==store.scope,binding==scope else{return}
            say(error.localizedDescription, mine: false)
        }
    }
    func say(_ text: String, mine: Bool, confirm: String? = nil) {
        guard !scope.isEmpty,scope==store.scope else{return}
        items.append(AssistantTurn(text: text, mine: mine, confirm: confirm))
        items = Array(items.suffix(40))
        AssistantTurn.save(items, scope: scope)
    }
    func offlineReply(_ value: String) -> String {
        let folded = value.folding(options: .diacriticInsensitive, locale: Locale(identifier: "cs")).lowercased()
        let missing = "Tento přehled v zařízení nemám. Připojte se. Nic jsem si nevymyslel."
        if folded.contains("smaz") || folded.contains("odstran") { return "Smazání tady nespouštím. Použijte stávající obrazovku záznamu." }
        if folded.contains("vytvor") || folded.contains("vytvoř") || folded.contains("protokol") { return "Zápis bez připojení neukládám. Až budete online, příkaz zopakujte. Nic se teď nezměnilo." }
        if folded.contains("hodin") || folded.contains("výkaz") || folded.contains("vykaz") || folded.contains("materiál") || folded.contains("material") { return missing }
        guard let page=store.cachedJobList("/api/jobs?state=all&order=schedule&month="+String(pragueDay().prefix(7))) else{return missing}
        var jobs=page["jobs"].array
        let tomorrow=nextDay(pragueDay())
        if tomorrow.prefix(7) != pragueDay().prefix(7),let next=store.cachedJobList("/api/jobs?state=all&order=schedule&month="+String(tomorrow.prefix(7))){let seen=Set(jobs.map(\.id));jobs += next["jobs"].array.filter{!seen.contains($0.id)}}
        let today = pragueDay()
        let shown: [APIValue]
        if folded.contains("čekaj") || folded.contains("cekaj") {
            shown = jobs.filter { $0["jobType"].string == "service" && $0["status"].string != "done" }
        } else if folded.contains("nedokon") {
            shown = jobs.filter { $0["status"].string == "incomplete" }
        } else if folded.contains("zítra") || folded.contains("zitra") {
            shown = jobs.filter { $0["dueDate"].string == nextDay(today) }
        } else if folded.contains("dnes") {
            shown = jobs.filter { $0["dueDate"].string == today }
        } else {
            return missing
        }
        if shown.isEmpty { return "V uloženém přehledu nic takového není." }
        return "Z uloženého přehledu:\n" + shown.prefix(8).map { "• \($0["dueDate"].string) · \($0["title"].string)" }.joined(separator: "\n") + (shown.count>8 ? "\n…a dalších \(shown.count-8)." : "")
    }
    func pragueDay() -> String {
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.timeZone = TimeZone(identifier: "Europe/Prague")
        format.dateFormat = "yyyy-MM-dd"
        return format.string(from: Date())
    }
    func nextDay(_ day: String) -> String {
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.timeZone = TimeZone(identifier: "Europe/Prague")
        format.dateFormat = "yyyy-MM-dd"
        return DiaryDate.shifted(day,days:1)
    }
    func toggleVoice() { listening ? stopVoice() : startVoice() }
    func startVoice() {
        SFSpeechRecognizer.requestAuthorization { status in
            guard status == .authorized else { Task { @MainActor in say("Hlasové zadání není povolené. Příkaz napište.", mine: false) }; return }
            Task { @MainActor in
                let audio = SFSpeechAudioBufferRecognitionRequest()
                request = audio
                let node = engine.inputNode
                let format = node.outputFormat(forBus: 0)
                node.removeTap(onBus: 0)
                node.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in audio.append(buffer) }
                engine.prepare()
                try? engine.start()
                listening = true
                task = recognizer?.recognitionTask(with: audio) { result, error in
                    if let result { Task { @MainActor in text = result.bestTranscription.formattedString; if result.isFinal { stopVoice(); Task { await send(text) } } } }
                    if error != nil { Task { @MainActor in stopVoice() } }
                }
            }
        }
    }
    func stopVoice() {
        if engine.isRunning { engine.stop(); engine.inputNode.removeTap(onBus: 0) }
        request?.endAudio()
        task?.cancel()
        listening = false
    }
}
private struct AssistantTurn: Identifiable, Codable {
    var id = UUID()
    var text: String
    var mine: Bool
    var confirm: String?
    static func load(scope: String) -> [AssistantTurn] { ((UserDefaults.standard.data(forKey: "pd-assistant-history-v2:" + scope).flatMap { try? JSONDecoder().decode([AssistantTurn].self, from: $0) }) ?? []).map { AssistantTurn(text:$0.text,mine:$0.mine,confirm:nil) } }
    static func save(_ items: [AssistantTurn], scope: String) { UserDefaults.standard.set(try? JSONEncoder().encode(items.map { AssistantTurn(text:$0.text,mine:$0.mine,confirm:nil) }), forKey: "pd-assistant-history-v2:" + scope) }
}

struct AssistantConversationContext {
    private(set) var jobId=""
    private(set) var lastText=""
    private(set) var page=0
    private var continuation=false
    mutating func prepare(_ text:String)->APIValue {
        let folded=text.folding(options:.diacriticInsensitive,locale:Locale(identifier:"cs_CZ")).lowercased()
        continuation=(folded.hasPrefix("dals") || folded.hasPrefix("pokracuj")) && folded.split(whereSeparator:{$0.isWhitespace}).count<=3
        if !continuation {lastText=String(text.prefix(500));page=0}
        var fields:[String:APIValue]=["page":.n(page)]
        if !jobId.isEmpty {fields["jobId"]=.s(jobId)}
        if !lastText.isEmpty {fields["lastText"]=.s(lastText)}
        return .object(fields)
    }
    mutating func accept(_ response:APIValue){
        if !response["job"]["id"].string.isEmpty {jobId=response["job"]["id"].string}
        if continuation {page=min(50,page+1)}
    }
}
