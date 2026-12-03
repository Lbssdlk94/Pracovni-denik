import SwiftUI

struct APIDispatchScreen: View {
    @ObservedObject var store: APIStore
    @State private var conversations:[APIValue]=[]
    @State private var picking=false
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
                    Label(conversation.title,systemImage:"bubble.left.and.bubble.right")
                }
            }
        }
        .navigationTitle("Dispečink").navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement:.topBarTrailing) { Button { picking=true } label: { Image(systemName:"square.and.pencil") }.accessibilityLabel("Nová zpráva").disabled(!canStart) }; ToolbarItem(placement:.topBarTrailing) { Button { Task { await load() } } label: { Image(systemName:"arrow.clockwise") }.accessibilityLabel("Obnovit konverzace").disabled(loading) } }
        .sheet(isPresented:$picking) { NavigationStack { APIDispatchPeople(store:store) { conversation in opened=conversation; picking=false; Task { await load() } } } }
        .navigationDestination(isPresented:Binding(get:{opened != nil},set:{if !$0 { opened=nil }})) { if let opened { APIDispatchThread(store:store,conversation:opened) } }
        .task(id:store.generation) { opened=nil;picking=false;await load() }
        .refreshable { await load() }
        .onChange(of:store.online) { _,online in if !online { conversations=[];problem="Dispečink vyžaduje internet." } }
    }
    @MainActor private func load() async {
        guard !loading else { return }
        let ticket=store.generation
        loading=true; conversations=[]; problem=nil
        defer { loading=false }
        do {
            let result=try await store.dispatchRequest("/api/dispatch/conversations")
            guard !Task.isCancelled,ticket==store.generation,store.online else { return }
            conversations=result["conversations"].array
        } catch { if ticket==store.generation && !Task.isCancelled { problem=error.localizedDescription } }
    }
}

struct APIDispatchThread: View {
    @ObservedObject var store:APIStore
    let conversation:APIValue
    @State private var messages:[APIValue]=[]
    @State private var cursor=""
    @State private var draft=""
    @State private var retryText=""
    @State private var retryID=""
    @State private var busy=false
    @State private var authorized=false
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
                        Text(message["text"].string)
                        Text(Date(timeIntervalSince1970:message["createdAt"].double/1000).formatted(date:.abbreviated,time:.shortened)).font(.caption2).foregroundStyle(.secondary)
                    }.padding(12).background(message["authorId"].string == store.userID ? DiaryStyle.soft : Color.secondary.opacity(0.1),in:RoundedRectangle(cornerRadius:16))
                    if message["authorId"].string != store.userID { Spacer(minLength:24) }
                }.listRowSeparator(.hidden)
            }
        }
        .navigationTitle(conversation.title).navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement:.topBarTrailing) { Button { Task { await load() } } label: { Image(systemName:"arrow.clockwise") }.accessibilityLabel("Obnovit zprávy").disabled(busy) } }
        .safeAreaInset(edge:.bottom) {
            if canSend {
                HStack(alignment:.bottom) {
                    TextField("Napsat zprávu…",text:$draft,axis:.vertical).lineLimit(1...4).textFieldStyle(.roundedBorder).disabled(busy)
                    Button { Task { await send() } } label: { Image(systemName:"paperplane.fill").padding(8) }.accessibilityLabel("Odeslat zprávu").disabled(busy || draft.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty || draft.utf16.count>4000)
                }.padding().background(.regularMaterial)
            }
        }
        .task(id:store.generation) { reset();await load() }
        .refreshable { await load() }
        .onChange(of:store.online) { _,online in if !online { reset();problem="Dispečink vyžaduje internet." } }
    }
    private func reset() { messages=[];cursor="";authorized=false;draft="";retryID="";retryText="" }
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
        } catch { if ticket==store.generation && !Task.isCancelled { reset();problem=error.localizedDescription } }
    }
    @MainActor private func send() async {
        let value=draft.trimmingCharacters(in:.whitespacesAndNewlines)
        guard canSend,!busy,!value.isEmpty,value.utf16.count<=4000 else { return }
        let ticket=store.generation
        if retryText != value || retryID.isEmpty { retryID=UUID().uuidString;retryText=value }
        busy=true;problem=nil
        defer { busy=false }
        do {
            let result=try await store.dispatchRequest(path,body:.object(["id":.s(retryID),"text":.s(value)]))
            guard !Task.isCancelled,ticket==store.generation,store.online else { return }
            let message=result["message"]
            messages=[message]+messages.filter{$0.id != message.id}
            draft="";retryID="";retryText=""
        } catch {
            guard ticket==store.generation,!Task.isCancelled else { return }
            if let failure=error as? APIError,[401,403,404].contains(failure.status) { reset() }
            problem=error.localizedDescription
        }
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
