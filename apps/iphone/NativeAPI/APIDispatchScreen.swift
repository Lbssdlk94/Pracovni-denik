import SwiftUI

struct APIDispatchScreen: View {
    @ObservedObject var store: APIStore
    @State private var conversations:[APIValue]=[]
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
        .toolbar { ToolbarItem(placement:.topBarTrailing) { Button { Task { await load() } } label: { Image(systemName:"arrow.clockwise") }.accessibilityLabel("Obnovit konverzace").disabled(loading) } }
        .task(id:store.generation) { await load() }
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
