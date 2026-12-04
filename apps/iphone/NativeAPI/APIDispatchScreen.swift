import SwiftUI
import PhotosUI
import UniformTypeIdentifiers
import UIKit

struct APIDispatchScreen: View {
    @ObservedObject var store: APIStore
    @Environment(\.scenePhase) private var scenePhase
    @State private var conversations:[APIValue]=[]
    @State private var picking=false
    @State private var grouping=false
    @State private var opened:APIValue?
    private var canStart:Bool { store.online && !store.isRolePreview && store.me["workspace"]["state"].string != "read_only" }
    @State private var loading=false
    @State private var problem:String?
    var body: some View {
        List {
            if loading { ProgressView("Načítám konverzace…") }
            if let problem { Text(problem).foregroundStyle(.secondary) }
            if !loading && problem == nil && conversations.isEmpty { Text("Zatím nemáte žádné konverzace.").foregroundStyle(.secondary) }
            ForEach(conversations,id:\.id) { conversation in
                NavigationLink { APIDispatchThread(store:store,conversation:conversation) } label: {
                    HStack { Label(conversation.title,systemImage:"bubble.left.and.bubble.right"); Spacer(); if conversation["unreadCount"].int>0 { Text(String(conversation["unreadCount"].int)).font(.caption.bold()).padding(6).background(Color.red,in:Capsule()).foregroundStyle(.white) } }
                }
            }
        }
        .navigationTitle("Dispečink").navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement:.topBarTrailing) { if store.manager { Button { grouping=true } label: { Image(systemName:"person.2.badge.plus") }.accessibilityLabel("Nová skupina").disabled(!canStart) } }; ToolbarItem(placement:.topBarTrailing) { Button { picking=true } label: { Image(systemName:"square.and.pencil") }.accessibilityLabel("Nová zpráva").disabled(!canStart) }; ToolbarItem(placement:.topBarTrailing) { Button { Task { await load() } } label: { Image(systemName:"arrow.clockwise") }.accessibilityLabel("Obnovit konverzace").disabled(loading) } }
        .sheet(isPresented:$grouping) { NavigationStack { APIDispatchGroup(store:store) { conversation in opened=conversation;grouping=false;Task { await load() } } } }
        .sheet(isPresented:$picking) { NavigationStack { APIDispatchPeople(store:store) { conversation in opened=conversation; picking=false; Task { await load() } } } }
        .navigationDestination(isPresented:Binding(get:{opened != nil},set:{if !$0 { opened=nil }})) { if let opened { APIDispatchThread(store:store,conversation:opened) } }
        .task(id:store.generation) { opened=nil;picking=false;grouping=false;await load() }
        .refreshable { await load() }
        .task(id:scenePhase) {
            guard scenePhase == .active else { return }
            while !Task.isCancelled {
                do { try await Task.sleep(for:.seconds(5)); try Task.checkCancellation() } catch { return }
                if !picking && !grouping && opened == nil && store.online { await load(silent:true) }
            }
        }
        .onChange(of:store.online) { _,online in if !online { conversations=[];problem="Dispečink vyžaduje internet." } }
    }
    @MainActor private func load(silent:Bool=false) async {
        guard !loading else { return }
        let ticket=store.generation
        loading=true; if !silent { conversations=[]; problem=nil }
        defer { loading=false }
        do {
            let result=try await store.dispatchRequest("/api/dispatch/conversations")
            guard !Task.isCancelled,ticket==store.generation,store.online else { return }
            conversations=result["conversations"].array;problem=nil
        } catch { if ticket==store.generation && !Task.isCancelled { if let e=error as? APIError,[401,403,404].contains(e.status){conversations=[]};problem=error.localizedDescription } }
    }
}

struct APIDispatchThread: View {
    @ObservedObject var store:APIStore
    let conversation:APIValue
    @Environment(\.scenePhase) private var scenePhase
    @State private var messages:[APIValue]=[]
    @State private var cursor=""
    @State private var draft=""
    @State private var jobPicker=false
    @State private var attachedJob:APIValue?
    @State private var attachment:APIValue?
    @State private var retryAttachment:APIValue?
    @State private var photoItem:PhotosPickerItem?
    @State private var filePicker=false
    @State private var photoPicker=false
    @State private var showTools=false
    @State private var showFiles=false
    @State private var fileBusy=false
    @State private var exportData:DispatchFileDocument?
    @State private var exportName="Příloha"
    @State private var exportType:UTType = .data
    @State private var exportOpen=false
    @State private var fileEpoch=UUID()
    private let fileTypes=["jpg":"image/jpeg","jpeg":"image/jpeg","png":"image/png","webp":"image/webp","pdf":"application/pdf","txt":"text/plain","docx":"application/vnd.openxmlformats-officedocument.wordprocessingml.document","xlsx":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]
    @State private var retryJob=""
    @State private var jobDecision=""
    @State private var retryDecision=""
    @State private var urgent=false
    @State private var retryUrgent=false
    @State private var scheduleEnabled=false
    @State private var scheduleDate=Date().addingTimeInterval(3600)
    @State private var retrySendAt=0.0
    @State private var showSchedule=false
    @State private var scheduled:[APIValue]=[]
    private var canSchedule:Bool { store.manager && conversation["discipline"].string=="local" && canSend }
    private var schedulePath:String { "/api/dispatch/conversations/"+conversation.id+"/scheduled" }
    private let decisionLabels=["":"Sdílet bez rozhodnutí","pending":"Čeká na potvrzení","confirmed":"Výjezd potvrzen","cancelled":"Výjezd zrušen","rescheduled":"Změna termínu"]
    @State private var retryText=""
    @State private var retryID=""
    @State private var busy=false
    @State private var authorized=false
    @State private var acknowledged=Set<String>()
    @State private var acknowledging=Set<String>()
    @State private var problem:String?
    private var path:String { "/api/dispatch/conversations/"+conversation.id+"/messages" }
    private var canSend:Bool { authorized && store.online && !store.isRolePreview && store.me["workspace"]["state"].string != "read_only" && (conversation["kind"].string != "announcement" || store.manager) }
    var body:some View {
        List {
            if !cursor.isEmpty { Button("Starší zprávy") { Task { await load(older:true) } }.disabled(busy) }
            if busy { ProgressView() }
            if let problem { Text(problem).foregroundStyle(.secondary) }
            if authorized && messages.isEmpty && !busy { Text("Zatím žádné zprávy.").foregroundStyle(.secondary) }
            ForEach(Array(messages.reversed()),id:\.id) { message in
                HStack {
                    if message["authorId"].string == store.userID { Spacer(minLength:24) }
                    VStack(alignment:.leading,spacing:4) {
                        Text(message["authorId"].string == store.userID ? "Vy" : (message["authorName"].string.isEmpty ? "Člen týmu" : message["authorName"].string)).font(.caption).foregroundStyle(.secondary)
                        if message["urgent"].bool { Label("Urgentní oznámení",systemImage:"exclamationmark.triangle.fill").font(.caption.bold()).foregroundStyle(.red) }
                        if !message["text"].string.isEmpty { Text(message["text"].string) }
                        if !message["attachment"].isNull {
                            Button { Task { await downloadAttachment(message) } } label: {
                                VStack(alignment:.leading,spacing:4){Label(message["attachment"]["name"].string,systemImage:"paperclip");Text("\(Int(ceil(message["attachment"]["size"].double/1024))) kB · Uložit soubor").font(.caption)}
                            }.buttonStyle(.borderless).disabled(busy || fileBusy || !authorized)
                        }
                        if !message["job"].id.isEmpty { NavigationLink { APIEntityDetail(store:store,resource:APIResource(entity:.jobs),initial:message["job"]) } label: { VStack(alignment:.leading,spacing:4){ Label(message["job"].title,systemImage:"clipboard"); if let label=decisionLabels[message["jobDecision"].string], !message["jobDecision"].string.isEmpty { Text(label).font(.caption.bold()) }; Text(message["job"]["dueDate"].string+" "+message["job"]["plannedStart"].string).font(.caption); Text("Otevřít zakázku").font(.caption.bold()) }.padding(8) }.buttonStyle(.borderless) } else if message["jobUnavailable"].bool { Text("Zakázka není dostupná.").font(.caption).foregroundStyle(.secondary) }
                        if message["authorId"].string == store.userID && message["readCount"].int>0 { Text(conversation["kind"].string=="direct" ? "Přečteno ✓✓" : "Přečetlo: "+String(message["readCount"].int)).font(.caption2).foregroundStyle(.secondary) }
                        if !message["jobDecision"].string.isEmpty || message["urgent"].bool {
                            if message["canAcknowledge"].bool {
                                if message["acknowledgedAt"].double>0 { Label("Beru na vědomí",systemImage:"checkmark.circle.fill").font(.caption).foregroundStyle(.green) }
                                else { Button("Beru na vědomí"){Task{await confirmDecision(message)}}.buttonStyle(.borderedProminent).disabled(busy || !canSend) }
                            }
                            if store.manager {
                                let recipients=message["acknowledgements"].array
                                DisclosureGroup("Potvrzeno "+String(recipients.filter{$0["acknowledgedAt"].double>0}.count)+"/"+String(recipients.count)){
                                    ForEach(Array(recipients.enumerated()),id:\.offset){_,person in HStack { Text(person["name"].string);Spacer();if person["acknowledgedAt"].double>0 { Image(systemName:"checkmark.circle.fill").foregroundStyle(.green);Text(Date(timeIntervalSince1970:person["acknowledgedAt"].double/1000).formatted(date:.abbreviated,time:.shortened)).font(.caption2) } else {Text("Čeká").font(.caption)} } }
                                }.font(.caption)
                            }
                        }
                        Text(Date(timeIntervalSince1970:message["createdAt"].double/1000).formatted(date:.abbreviated,time:.shortened)).font(.caption2).foregroundStyle(.secondary)
                    }.padding(12).background(message["authorId"].string == store.userID ? DiaryStyle.soft : Color.secondary.opacity(0.1),in:RoundedRectangle(cornerRadius:16))
                    if message["authorId"].string != store.userID { Spacer(minLength:24) }
                }.listRowSeparator(.hidden).task(id:message.id){await acknowledge(message)}
            }
        }
        .navigationTitle(conversation.title).navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement:.topBarTrailing) { Button { Task { await load() } } label: { Image(systemName:"arrow.clockwise") }.accessibilityLabel("Obnovit zprávy").disabled(busy) } }
        .safeAreaInset(edge:.bottom) {
            if canSend {
                VStack(alignment:.leading,spacing:8) {
                    if showTools {
                        if canSchedule {
                            Toggle("Naplánovat odeslání",isOn:$scheduleEnabled).font(.caption).disabled(busy)
                            if scheduleEnabled {DatePicker("Datum a čas",selection:$scheduleDate,in:Date()...,displayedComponents:[.date,.hourAndMinute]).environment(\.timeZone,TimeZone(identifier:"Europe/Prague")!).disabled(busy)}
                            Button("Naplánované zprávy"){showSchedule=true;showTools=false;Task{await loadScheduled()}}.font(.caption).disabled(busy)
                        }
                        if store.manager {Toggle("Urgentní oznámení",isOn:$urgent).font(.caption).tint(.red).disabled(busy)}
                        if store.enabled("jobs"){Button{jobPicker=true;showTools=false}label:{Label("Připojit zakázku",systemImage:"clipboard")}.disabled(busy)}
                    }
                    if urgent || scheduleEnabled {
                        HStack{
                            if urgent {Label("Urgentní",systemImage:"exclamationmark.triangle").foregroundStyle(.red)}
                            if scheduleEnabled {Label(scheduleDate.formatted(date:.abbreviated,time:.shortened),systemImage:"clock")}
                        }.font(.caption)
                    }
                    if let attachedJob { HStack { Label(attachedJob.title,systemImage:"clipboard"); Spacer(); Button("Odebrat"){self.attachedJob=nil;jobDecision=""}.disabled(busy) }.font(.caption); if store.manager { Picker("Oznámení týmu",selection:$jobDecision){ForEach(["","pending","confirmed","cancelled","rescheduled"],id:\.self){key in Text(decisionLabels[key] ?? key).tag(key)}}.disabled(busy) } }
                    if let attachment { HStack { Label(attachment["name"].string,systemImage:"paperclip").lineLimit(1);Spacer();Button("Odebrat"){self.attachment=nil;fileEpoch=UUID()}.disabled(busy || fileBusy) }.font(.caption) }
                    if showFiles {
                        HStack(spacing:18){
                            Button{showFiles=false;photoPicker=true}label:{Label("Fotografie",systemImage:"photo")}
                            Button{showFiles=false;filePicker=true}label:{Label("Soubor",systemImage:"paperclip")}
                        }.font(.subheadline).buttonStyle(.borderless).disabled(busy || fileBusy)
                    }
                    HStack(alignment:.bottom,spacing:8) {
                        Button{showTools.toggle();showFiles=false}label:{Image(systemName:"ellipsis.circle").font(.title2).frame(width:40,height:44)}.accessibilityLabel("Možnosti zprávy").disabled(busy)
                        TextField("Napsat zprávu…",text:$draft,axis:.vertical).lineLimit(1...4).textFieldStyle(.roundedBorder).disabled(busy)
                        Button{showFiles.toggle();showTools=false}label:{Image(systemName:"plus.circle").font(.title2).frame(width:40,height:44)}.accessibilityLabel("Přidat fotografii nebo soubor").disabled(busy || fileBusy)
                        Button { Task { await send() } } label: { Image(systemName:"paperplane.fill").font(.title3).frame(width:44,height:44) }.accessibilityLabel("Odeslat zprávu").disabled(busy || fileBusy || (draft.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty && attachment==nil) || draft.utf16.count>4000)
                    }.buttonStyle(.borderless)
                    if fileBusy {ProgressView("Načítám přílohu…").font(.caption)}
                }.padding().background(.regularMaterial)
            }
        }
        .photosPicker(isPresented:$photoPicker,selection:$photoItem,matching:.images)
        .onChange(of:photoItem){_,item in if let item {Task {await importPhoto(item)}}}
        .fileImporter(isPresented:$filePicker,allowedContentTypes:[.jpeg,.png,.webP,.pdf,.plainText,UTType(filenameExtension:"docx") ?? .data,UTType(filenameExtension:"xlsx") ?? .data]){result in
            switch result {case .success(let url):Task{await importFile(url)};case .failure(let error):problem=error.localizedDescription}
        }
        .fileExporter(isPresented:$exportOpen,document:exportData,contentType:exportType,defaultFilename:exportName){result in
            exportData=nil
            if case .failure(let error)=result{problem=error.localizedDescription}
        }
        .sheet(isPresented:$showSchedule) {
            NavigationStack {
                List {
                    if let problem { Text(problem).foregroundStyle(.secondary) }
                    if scheduled.isEmpty { Text("Žádné naplánované zprávy.") }
                    ForEach(scheduled,id:\.id){item in
                        VStack(alignment:.leading,spacing:6){
                            Text(item["text"].string)
                            Text(Date(timeIntervalSince1970:item["sendAt"].double/1000).formatted(date:.abbreviated,time:.shortened)).font(.caption)
                            Text(["pending":"Čeká na odeslání","sent":"Odesláno","cancelled":"Zrušeno","blocked":"Zablokováno"][item["state"].string] ?? item["state"].string).font(.caption)
                            if item["urgent"].bool { Label("Urgentní",systemImage:"exclamationmark.triangle").foregroundStyle(.red).font(.caption) }
                            if item["state"].string=="pending" { Button("Zrušit zprávu",role:.destructive){Task{await loadScheduled(cancelID:item.id)}}.disabled(busy) }
                        }
                    }
                }.navigationTitle("Naplánované zprávy").toolbar { ToolbarItem(placement:.cancellationAction){Button("Zavřít"){showSchedule=false}};ToolbarItem(placement:.topBarTrailing){Button("Obnovit"){Task{await loadScheduled()}}.disabled(busy)} }
            }
        }
        .sheet(isPresented:$jobPicker) { NavigationStack { APIDispatchJobPicker(store:store,conversationID:conversation.id){job in attachedJob=job;jobDecision="";jobPicker=false} } }
        .task(id:store.generation) { reset();await load() }
        .refreshable { await load() }
        .task(id:scenePhase) {
            guard scenePhase == .active else { return }
            while !Task.isCancelled {
                do { try await Task.sleep(for:.seconds(5)); try Task.checkCancellation() } catch { return }
                if store.online { if authorized{await syncLatest()}else{await load()} }
            }
        }
        .onChange(of:store.online) { _,online in if !online { authorized=false;messages=[];cursor="";acknowledged=[];acknowledging=[];problem="Dispečink vyžaduje internet. Rozepsaná zpráva zůstává připravená." } else {Task{await load()}} }
    }
    @MainActor private func prepareAttachment(_ data:Data,name:String,mime:String) {
        guard !data.isEmpty,data.count<=5*1024*1024 else{problem="Příloha smí mít nejvýše 5 MB.";return}
        attachment = .object(["name":.s(name),"mimeType":.s(mime),"data":.s(data.base64EncodedString())])
        problem=nil
    }
    @MainActor private func importPhoto(_ item:PhotosPickerItem)async {
        guard canSend,!busy,!fileBusy else{return}
        let generation=store.generation,epoch=fileEpoch
        fileBusy=true
        defer{fileBusy=false;photoItem=nil}
        do{
            guard let raw=try await item.loadTransferable(type:Data.self),let image=UIImage(data:raw),let jpeg=image.jpegData(compressionQuality:0.72) else{throw APIError.local("Fotografii nelze načíst.")}
            guard generation==store.generation,epoch==fileEpoch,canSend else{return}
            prepareAttachment(jpeg,name:"Fotografie-"+String(UUID().uuidString.prefix(8))+".jpg",mime:"image/jpeg")
        }catch{if generation==store.generation{problem=error.localizedDescription}}
    }
    @MainActor private func importFile(_ url:URL)async {
        guard canSend,!busy,!fileBusy else{return}
        let generation=store.generation
        fileBusy=true
        defer{fileBusy=false}
        let accessed=url.startAccessingSecurityScopedResource()
        defer{if accessed{url.stopAccessingSecurityScopedResource()}}
        do {
            guard let type=fileTypes[url.pathExtension.lowercased()] else{throw APIError.local("Nepodporovaný formát přílohy.")}
            let size=try url.resourceValues(forKeys:[.fileSizeKey]).fileSize ?? 0
            guard size>0,size<=5*1024*1024 else{throw APIError.local("Příloha smí mít nejvýše 5 MB.")}
            let data=try Data(contentsOf:url)
            guard generation==store.generation,canSend else{return}
            prepareAttachment(data,name:url.lastPathComponent,mime:type)
        }catch{if generation==store.generation{problem=error.localizedDescription}}
    }
    @MainActor private func downloadAttachment(_ message:APIValue)async {
        guard authorized,store.online,!busy,!fileBusy else{return}
        let generation=store.generation,epoch=fileEpoch
        fileBusy=true;problem=nil
        defer{fileBusy=false}
        do{
            let result=try await store.dispatchRequest(path+"/"+message.id+"/attachment")
            guard generation==store.generation,epoch==fileEpoch,authorized else{return}
            let file=result["attachment"]
            guard let data=Data(base64Encoded:file["data"].string),data.count==file["size"].int,data.count<=5*1024*1024 else{throw APIError.local("Přílohu nelze načíst.")}
            exportName=file["name"].string
            exportType=UTType(mimeType:file["mimeType"].string) ?? .data
            exportData=DispatchFileDocument(data:data);exportOpen=true
        }catch{if generation==store.generation{problem=error.localizedDescription}}
    }
    @MainActor private func loadScheduled(cancelID:String?=nil)async {
        guard canSchedule,!busy else{return}
        let ticket=store.generation
        busy=true;problem=nil
        defer{busy=false}
        do {
            if let cancelID{_ = try await store.dispatchRequest(schedulePath+"/"+cancelID,method:"DELETE")}
            let result=try await store.dispatchRequest(schedulePath)
            guard !Task.isCancelled,ticket==store.generation else{return}
            scheduled=result["scheduled"].array
        }catch{if ticket==store.generation{problem=error.localizedDescription}}
    }
    @MainActor private func confirmDecision(_ message:APIValue) async {
        guard canSend,!busy,message["canAcknowledge"].bool else{return}
        let ticket=store.generation
        busy=true;problem=nil
        defer{busy=false}
        do{
            let result=try await store.dispatchRequest(path+"/"+message.id+"/acknowledge",body:.object([:]))
            guard !Task.isCancelled,ticket==store.generation,store.online else{return}
            let updated=result["message"]
            messages=messages.map{$0.id==updated.id ? updated : $0}
        }catch{if ticket==store.generation && !Task.isCancelled{problem=error.localizedDescription}}
    }
    @MainActor private func syncLatest() async {
        guard !busy,authorized,store.online else { return }
        let ticket=store.generation
        // Do not disable the composer while a background read is in flight.
        do {
            let result=try await store.dispatchRequest(path)
            guard !Task.isCancelled,ticket==store.generation,!busy,store.online,authorized else { return }
            let incoming=result["messages"].array
            let latest=Dictionary(uniqueKeysWithValues:incoming.map{($0.id,$0)})
            messages=messages.map{latest[$0.id] ?? $0}
            let known=Set(messages.map(\.id))
            let added=incoming.filter{!known.contains($0.id)}
            if !added.isEmpty {
                if !messages.isEmpty && !incoming.contains(where:{known.contains($0.id)}) && !result["nextCursor"].string.isEmpty {
                    messages=incoming;cursor=result["nextCursor"].string
                } else {
                    if messages.isEmpty { cursor=result["nextCursor"].string }
                    messages=added+messages
                }
            }
            problem=nil
        } catch {
            guard !Task.isCancelled,ticket==store.generation else { return }
            if let e=error as? APIError,[401,403,404].contains(e.status){reset()}
            problem=error.localizedDescription
        }
    }
    @MainActor private func acknowledge(_ message:APIValue) async {
        let id=message.id,ticket=store.generation
        guard scenePhase == .active,store.online,!store.isRolePreview,store.me["workspace"]["state"].string != "read_only",message["authorId"].string != store.userID,!id.isEmpty,!acknowledged.contains(id),!acknowledging.contains(id) else{return}
        acknowledging.insert(id)
        defer{acknowledging.remove(id)}
        do{
            _ = try await store.dispatchRequest("/api/dispatch/conversations/"+conversation.id+"/read",body:.object(["messageIds":.array([.s(id)])]))
            guard ticket==store.generation else{return}
            acknowledged.insert(id)
        }catch{}
    }
    private func reset() { showFiles=false;showTools=false;photoPicker=false;attachment=nil;retryAttachment=nil;photoItem=nil;filePicker=false;exportOpen=false;exportData=nil;fileEpoch=UUID(); scheduleEnabled=false;showSchedule=false;scheduled=[];retrySendAt=0; urgent=false;retryUrgent=false; attachedJob=nil;jobPicker=false;retryJob="";jobDecision="";retryDecision="";acknowledged=[];acknowledging=[];messages=[];cursor="";authorized=false;urgent=false;retryUrgent=false;draft="";retryID="";retryText="";retryJob="";retryDecision="";jobDecision="";attachedJob=nil }
    @MainActor private func load(older:Bool=false) async {
        guard !busy else { return }
        let ticket=store.generation
        busy=true;problem=nil
        defer { busy=false }
        do {
            var url=URLComponents(string:path)!
            if older { url.queryItems=[URLQueryItem(name:"cursor",value:cursor)] }
            let result=try await store.dispatchRequest(url.string!)
            guard !Task.isCancelled,ticket==store.generation,store.online else { return }
            let page=result["messages"].array
            messages=older ? messages+page.filter{ item in !messages.contains{$0.id==item.id} } : page
            cursor=result["nextCursor"].string;authorized=true
        } catch { if ticket==store.generation && !Task.isCancelled { if let e=error as? APIError,[401,403,404].contains(e.status){reset()}else{authorized=false};problem=error.localizedDescription } }
    }
    @MainActor private func send() async {
        let value=draft.trimmingCharacters(in:.whitespacesAndNewlines)
        guard canSend,!busy,!fileBusy,(!value.isEmpty || attachment != nil),value.utf16.count<=4000 else { return }
        let ticket=store.generation
        let jobID=attachedJob?.id ?? ""
        let decision=store.manager && !jobID.isEmpty ? jobDecision : ""
        let urgentFlag=store.manager && urgent
        let sendAt=canSchedule && scheduleEnabled ? (scheduleDate.timeIntervalSince1970*1000).rounded() : 0
        if attachment != nil && (sendAt>0 || !jobID.isEmpty){problem="Přílohu odešlete bez plánování a bez karty zakázky.";return}
        if sendAt>0 && (!jobID.isEmpty || scheduleDate<=Date()){problem="Vyberte budoucí čas a odeberte připojenou zakázku.";return}
        if retryAttachment != attachment || retryText != value || retryJob != jobID || retryDecision != decision || retryUrgent != urgentFlag || retrySendAt != sendAt || retryID.isEmpty { retryID=UUID().uuidString;retryText=value;retryJob=jobID;retryDecision=decision;retryUrgent=urgentFlag;retrySendAt=sendAt;retryAttachment=attachment }
        busy=true;problem=nil
        defer { busy=false }
        do {
            var payload:[String:APIValue]=["id":.s(retryID),"text":.s(value)]
            if let attachment{payload["attachment"] = attachment}
            if !jobID.isEmpty{payload["jobId"] = .s(jobID)}
            if !decision.isEmpty{payload["jobDecision"] = .s(decision)}
            if urgentFlag{payload["urgent"] = .bool(true)}
            if sendAt>0{payload["sendAt"] = .number(sendAt)}
            let result=try await store.dispatchRequest(path,body:.object(payload))
            guard !Task.isCancelled,ticket==store.generation,store.online else { return }
            let message=result["message"]
            if !message.isNull{messages=[message]+messages.filter{$0.id != message.id}}
            if !result["scheduled"].isNull{problem="Zpráva naplánována."}
            showFiles=false;showTools=false;attachment=nil;retryAttachment=nil;draft="";retryID="";retryText="";retrySendAt=0;scheduleEnabled=false;urgent=false;attachedJob=nil;jobDecision=""
        } catch {
            guard ticket==store.generation,!Task.isCancelled else { return }
            if let failure=error as? APIError,[401,403,404].contains(failure.status) { reset() }
            problem=error.localizedDescription
        }
    }
}

private struct DispatchFileDocument:FileDocument {
    static var readableContentTypes:[UTType]{[.data,.item,.image,.pdf,.plainText]}
    var data:Data
    init(data:Data){self.data=data}
    init(configuration:ReadConfiguration)throws{data=configuration.file.regularFileContents ?? Data()}
    func fileWrapper(configuration:WriteConfiguration)throws->FileWrapper{FileWrapper(regularFileWithContents:data)}
}

struct APIDispatchJobPicker:View {
    @ObservedObject var store:APIStore
    let conversationID:String
    let onPick:(APIValue)->Void
    @Environment(\.dismiss) private var dismiss
    @State private var query=""
    @State private var jobs:[APIValue]=[]
    @State private var problem:String?
    @State private var loading=false
    var body:some View {
        List {
            if loading { ProgressView() }
            if let problem { Text(problem).foregroundStyle(.secondary) }
            if !loading && jobs.isEmpty && problem==nil { Text("Žádné dostupné zakázky.") }
            ForEach(jobs,id:\.id){job in Button { onPick(job) } label: { VStack(alignment:.leading){Text(job.title);Text(job["dueDate"].string+" "+job["plannedStart"].string).font(.caption).foregroundStyle(.secondary)} }.disabled(loading)}
        }.navigationTitle("Připojit zakázku").searchable(text:$query,prompt:"Vyhledat zakázku")
        .toolbar{ToolbarItem(placement:.cancellationAction){Button("Zavřít"){dismiss()}}}
        .task(id:query+"|"+String(store.generation)){await load()}
    }
    @MainActor private func load()async{
        let generation=store.generation
        loading=true;jobs=[];problem=nil
        defer{if !Task.isCancelled{loading=false}}
        do{
            try await Task.sleep(for:.milliseconds(250))
            var url=URLComponents(string:"/api/dispatch/conversations/"+conversationID+"/jobs")!
            url.queryItems=[URLQueryItem(name:"q",value:String(query.prefix(100)))]
            let result=try await store.dispatchRequest(url.string!)
            guard !Task.isCancelled,generation==store.generation else{return}
            jobs=result["jobs"].array
        }catch{if !Task.isCancelled,generation==store.generation{problem=error.localizedDescription}}
    }
}

struct APIDispatchPeople:View {
    @ObservedObject var store:APIStore
    let onOpen:(APIValue)->Void
    @Environment(\.dismiss) private var dismiss
    @State private var people:[APIValue]=[]
    @State private var discipline=""
    @State private var query=""
    @State private var busy=false
    @State private var opening=false
    @State private var problem:String?
    @State private var requestID=UUID()
    private var disciplines:[String] { store.me["workspace"]["disciplines"].array.map(\.string).filter{["irrigation","garden"].contains($0)} }
    private var key:String { discipline+"|"+query+"|"+String(store.generation) }
    private func endpoint(_ suffix:String,search:Bool=false)->String {
        var url=URLComponents(string:"/api/dispatch/conversations/"+suffix)!
        var params:[URLQueryItem]=[]
        if !discipline.isEmpty { params.append(URLQueryItem(name:"discipline",value:discipline)) }
        if search { params.append(URLQueryItem(name:"q",value:String(query.prefix(100)))) }
        if !params.isEmpty { url.queryItems=params }
        return url.string!
    }
    var body:some View {
        List {
            if !disciplines.isEmpty { Picker("Obor",selection:$discipline) { ForEach(disciplines,id:\.self) { Text($0=="garden" ? "Garden":"Závlaha").tag($0) } }.disabled(opening) }
            if busy || opening { ProgressView() }
            if let problem { Text(problem).foregroundStyle(.secondary) }
            if !busy && people.isEmpty && problem==nil { Text("Žádný dostupný kolega.").foregroundStyle(.secondary) }
            ForEach(people,id:\.id) { person in Button { Task { await start(person) } } label: { Label(person["name"].string,systemImage:"person.crop.circle") }.disabled(busy || opening) }
        }.navigationTitle("Nová zpráva").navigationBarTitleDisplayMode(.inline)
        .searchable(text:$query,prompt:"Hledat kolegu")
        .toolbar { ToolbarItem(placement:.cancellationAction) { Button("Zavřít") { dismiss() } } }
        .onAppear { if discipline.isEmpty { let current=store.me["workspace"]["selectedDiscipline"].string;discipline=disciplines.contains(current) ? current : disciplines.first ?? "" } }
        .task(id:key) { await load() }
    }
    @MainActor private func load() async {
        if opening { return }
        if !disciplines.isEmpty && discipline.isEmpty { return }
        let ticket=UUID(),generation=store.generation;requestID=ticket;busy=true;people=[];problem=nil
        defer { if requestID==ticket { busy=false } }
        do {
            try await Task.sleep(for:.milliseconds(200))
            let result=try await store.dispatchRequest(endpoint("people",search:true))
            guard !Task.isCancelled,requestID==ticket,generation==store.generation else { return }
            people=result["people"].array
        } catch { if !Task.isCancelled,requestID==ticket,generation==store.generation { problem=error.localizedDescription } }
    }
    @MainActor private func start(_ person:APIValue) async {
        guard !opening,!busy,store.online else { return }
        let generation=store.generation;opening=true;problem=nil
        defer { opening=false }
        do {
            let result=try await store.dispatchRequest(endpoint("direct"),body:.object(["peerId":.s(person.id)]))
            guard generation==store.generation,!Task.isCancelled else { return }
            onOpen(result["conversation"])
        } catch { if generation==store.generation { problem=error.localizedDescription } }
    }
}

struct APIDispatchGroup:View {
    @ObservedObject var store:APIStore
    let onOpen:(APIValue)->Void
    @Environment(\.dismiss) private var dismiss
    @State private var discipline=""
    @State private var title=""
    @State private var people:[APIValue]=[]
    @State private var chosen=Set<String>()
    @State private var busy=false
    @State private var saving=false
    @State private var problem:String?
    @State private var requestID=UUID()
    private var disciplines:[String]{store.me["workspace"]["disciplines"].array.map(\.string).filter{["irrigation","garden"].contains($0)}}
    private var valid:Bool{!title.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty && title.utf16.count<=120 && (1...50).contains(chosen.count)}
    private func endpoint(_ suffix:String)->String{
        var url=URLComponents(string:"/api/dispatch/conversations"+suffix)!
        if !discipline.isEmpty{url.queryItems=[URLQueryItem(name:"discipline",value:discipline)]}
        return url.string!
    }
    var body:some View{
        Form{
            if !disciplines.isEmpty{Picker("Obor",selection:$discipline){ForEach(disciplines,id:\.self){Text($0=="garden" ? "Garden":"Závlaha").tag($0)}}.disabled(saving)}
            Section("Celý tým"){Button("Aktivovat týmovou skupinu"){Task{await save(team:true)}}.disabled(busy || saving || !store.online)}
            Section("Vlastní skupina"){
                TextField("Název skupiny",text:$title).disabled(saving)
                if busy || saving{ProgressView()}
                ForEach(people,id:\.id){person in
                    Button{if chosen.contains(person.id){chosen.remove(person.id)}else if chosen.count<50{chosen.insert(person.id)}}label:{
                        HStack{Text(person["name"].string);Spacer();Image(systemName:chosen.contains(person.id) ? "checkmark.circle.fill":"circle")}
                    }.disabled(busy || saving)
                }
                Text("Vybráno: \(chosen.count) / 50").font(.caption).foregroundStyle(.secondary)
                Button("Vytvořit skupinu"){Task{await save(team:false)}}.disabled(!valid || busy || saving || !store.online)
            }
            if let problem{Text(problem).foregroundStyle(.secondary)}
        }.navigationTitle("Nová skupina").navigationBarTitleDisplayMode(.inline)
        .toolbar{ToolbarItem(placement:.cancellationAction){Button("Zavřít"){dismiss()}}}
        .onAppear{if discipline.isEmpty{let current=store.me["workspace"]["selectedDiscipline"].string;discipline=disciplines.contains(current) ? current : disciplines.first ?? ""}}
        .task(id:discipline+"|"+String(store.generation)){await load()}
    }
    @MainActor private func load()async{
        if !disciplines.isEmpty && discipline.isEmpty{return}
        let ticket=UUID(),generation=store.generation;requestID=ticket;busy=true;chosen=[];people=[];problem=nil
        defer{if requestID==ticket{busy=false}}
        do{let result=try await store.dispatchRequest(endpoint("/people"));guard !Task.isCancelled,requestID==ticket,generation==store.generation else{return};people=result["people"].array}
        catch{if !Task.isCancelled,requestID==ticket,generation==store.generation{problem=error.localizedDescription}}
    }
    @MainActor private func save(team:Bool)async{
        guard store.manager,!busy,!saving,store.online,team || valid else{return}
        let generation=store.generation;saving=true;problem=nil
        defer{saving=false}
        let payload:APIValue=team ? .object([:]) : .object(["id":.s(UUID().uuidString),"title":.s(title.trimmingCharacters(in:.whitespacesAndNewlines)),"discipline":.s(discipline),"memberIds":.array(chosen.sorted().map{.s($0)})])
        do{let result=try await store.dispatchRequest(endpoint(team ? "/team":""),body:payload);guard !Task.isCancelled,generation==store.generation else{return};onOpen(result["conversation"])}
        catch{if generation==store.generation{problem=error.localizedDescription}}
    }
}

struct APIDispatchBadge:View {
    @ObservedObject var store:APIStore
    @Environment(\.scenePhase) private var scenePhase
    @State private var count=0
    var body:some View {
        Image(systemName:"bubble.left.and.bubble.right")
            .overlay(alignment:.topTrailing){if count>0{Text(count>99 ? "99+":String(count)).font(.system(size:10,weight:.bold)).padding(4).foregroundStyle(.white).background(Color.red,in:Capsule()).offset(x:9,y:-9)}}
            .accessibilityLabel(count>0 ? "Dispečink, nepřečtené zprávy: "+String(count):"Dispečink")
            .task(id:String(store.generation)+"|"+String(scenePhase == .active)){
                count=0
                guard scenePhase == .active else{return}
                while !Task.isCancelled {
                    let ticket=store.generation
                    if store.online && store.enabled("dispatch") && !store.isRolePreview {
                        do{let result=try await store.dispatchRequest("/api/dispatch/conversations/unread");if !Task.isCancelled && ticket==store.generation{count=result["unreadCount"].int}}
                        catch{count=0}
                    }else{count=0}
                    do{try await Task.sleep(for:.seconds(15))}catch{return}
                }
            }
    }
}
