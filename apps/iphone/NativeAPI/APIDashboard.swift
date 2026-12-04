import SwiftUI

struct APIOverview:View {
    @ObservedObject var store:APIStore
    @State private var company:Bool
    @State private var snapshot:APIValue = .null
    @State private var snapshotScope=""
    @State private var problem:String?
    @State private var loading=false
    @State private var requestID=UUID()
    @State private var inquirySummary:APIValue = .null
    @State private var inquiryScope=""
    @State private var tileOrder:[String]=[]
    @State private var hiddenTiles:Set<String>=[]
    @State private var showTileSettings=false
    private let previewData:APIValue?
    init(store:APIStore,previewData:APIValue?=nil){
        self.store=store;self.previewData=store.fixture ? previewData : nil
        _company=State(initialValue:store.manager)
        if store.fixture,let previewData{let mode=store.manager ? "company" : "personal"
            _snapshot=State(initialValue:previewData[mode].isNull ? previewData : previewData[mode]);_snapshotScope=State(initialValue:store.scope+mode)}
    }
    private var mode:String{company && store.manager ? "company" : "personal"}
    private var path:String{"/api/overview?mode="+mode+"&discipline="+store.transport.discipline}
    private var key:String{store.scope+path+store.revision.uuidString}
    private var data:APIValue{snapshotScope==store.scope+mode ? snapshot : .null}
    private var projected:APIValue{APIWorkTimeLogic.overviewProjection(data["timeSnapshot"],store:store)}
    private var displayJob:APIValue {
        let active=projected["states"].array.first{$0["userId"].string==store.userID}?["active"] ?? data["myState"]["active"]
        if active["jobId"].string=="unavailable"{return .null}
        if !active["jobId"].string.isEmpty,active["jobId"].string != "unavailable" {
            if let known=([data["currentJob"],data["nextJob"]]+data["todayJobs"].array+data["activeJobs"].array).first(where:{$0.id==active["jobId"].string}){return store.currentJob(known)}
            if let cached=store.vault?.state.cache["/api/jobs/"+active["jobId"].string]?["job"],!cached["title"].string.isEmpty{return store.currentJob(cached)}
            return .null
        }
        return !store.enabled("jobDay") || data["nextJob"].isNull ? .null : store.currentJob(data["nextJob"])
    }
    var body:some View {
        ScrollView {
            LazyVStack(alignment:.leading,spacing:16){
                header
                if store.manager && !store.isRolePreview && inquiryScope==store.scope && inquirySummary["newCount"].int>0 { inquiryAlert }
                if loading && data.isNull{ProgressView("Načítám pracovní přehled…").frame(maxWidth:.infinity,minHeight:100)}
                if !data.isNull {
                    APIDashboardFreshness(store:store,asOf:data["asOf"])
                    tileContent
                }
                if let problem{DiaryStatusBanner(text:problem,warning:true);Button("Zkusit znovu"){Task{await load(refresh:true)}}.diaryBubble()}
            }.padding(18)
        }.background(DiaryStyle.background).navigationTitle(store.company).navigationBarTitleDisplayMode(.inline)
            .toolbar{APIHeader(store:store,unread:data["unread"].isNull ? nil : data["unread"].int)}
            .onChange(of:mode){_,value in if let previewData{snapshot=previewData[value].isNull ? previewData : previewData[value];snapshotScope=store.scope+value}}
            .task(id:tilePreferenceKey){loadTilePreferences()}
            .sheet(isPresented:$showTileSettings){tileSettings}
            .task(id:key){if previewData==nil{await load()}}
            .task(id:key+String(store.manager)+String(store.isRolePreview)){await loadInquiries()}
            .refreshable{if previewData==nil{await store.resume(refreshViews:false);await load(refresh:true);await loadInquiries()}}
    }
    private func loadInquiries() async {
        let scope=store.scope
        inquirySummary = .null;inquiryScope=""
        guard previewData==nil,store.manager,!store.isRolePreview,store.online else{return}
        do {
            let result=try await store.get("/api/inquiries/summary",refresh:true)
            guard !Task.isCancelled,scope==store.scope,store.manager,!store.isRolePreview else{return}
            inquirySummary=result;inquiryScope=scope
        } catch { }
    }
    private var inquiryAlert:some View {
        let count=inquirySummary["newCount"].int,row=inquirySummary["latestNew"]
        return VStack(alignment:.leading,spacing:10) {
            HStack {
                Label(count==1 ? "Nová poptávka" : count<5 ? "Nové poptávky" : "Nových poptávek",systemImage:"tray.full").font(.headline)
                Spacer()
                Text(String(count)).font(.title3.bold()).foregroundStyle(DiaryStyle.accent)
            }
            if !row.id.isEmpty {
                Text([row["firstName"].string,row["lastName"].string,row["city"].string].filter{!$0.isEmpty}.joined(separator:" ")).font(.subheadline)
                Text([row["categoryLabel"].string,row["serviceLabel"].string].filter{!$0.isEmpty}.joined(separator:" · ")).font(.caption).foregroundStyle(.secondary)
            }
            if count==1 && !row.id.isEmpty {
                NavigationLink{APIInquiryDetail(store:store,id:row.id,summary:inquirySummary)}label:{Text("Zobrazit poptávku")}.diaryBubble(.primary)
            }else{
                NavigationLink{APIInquiries(store:store)}label:{Text("Zobrazit poptávky")}.diaryBubble(.primary)
            }
        }.diaryCard()
    }
    private var header:some View {
        VStack(alignment:.leading,spacing:8){
            Text(APIJobDetailPresentation.date(store.today)).font(.subheadline).foregroundStyle(.secondary)
            Text(mode=="company" ? "Firemní přehled" : APIDashboardLogic.greeting(name:store.me["user"]["name"].string)).font(.title2.weight(.bold)).accessibilityIdentifier("native-overview-title")
            Button{showTileSettings=true}label:{Label("Upravit dlaždice",systemImage:"slider.horizontal.3").font(.subheadline)}
            if store.manager {
                Picker("Zobrazení přehledu",selection:$company){Text("Firma").tag(true);Text("Moje práce").tag(false)}.pickerStyle(.segmented).accessibilityIdentifier("dashboard-mode")
            }
        }
    }
    private var tilePreferenceKey:String {"diary-dashboard-tiles-v1:"+store.scope+"|"+mode}
    private var tileDefaults:[String] {
        mode=="company" ? ["stats","people","active","attention"] : ["attendance","stats","current","timeline","attention","notices"]
    }
    private var tileTitles:[String:String] {
        ["stats":"Přehled práce","people":"Pracovníci v terénu","active":"Aktivní realizace","attention":"Upozornění","attendance":"Docházka","current":"Aktuální zakázka","timeline":"Dnešní návštěvy","notices":"Moje oznámení"]
    }
    private var orderedTiles:[String] {
        let known=tileOrder.filter{tileDefaults.contains($0)}
        return known+tileDefaults.filter{!known.contains($0)}
    }
    private func loadTilePreferences(){
        let defaults=UserDefaults.standard
        tileOrder=defaults.stringArray(forKey:tilePreferenceKey+".order") ?? tileDefaults
        hiddenTiles=Set(defaults.stringArray(forKey:tilePreferenceKey+".hidden") ?? [])
    }
    private func saveTilePreferences(){
        UserDefaults.standard.set(tileOrder,forKey:tilePreferenceKey+".order")
        UserDefaults.standard.set(Array(hiddenTiles),forKey:tilePreferenceKey+".hidden")
    }
    private var tileSettings:some View {
        NavigationStack {
            List {
                ForEach(orderedTiles,id:\.self){tile in
                    HStack {
                        Toggle(tileTitles[tile] ?? tile,isOn:Binding(get:{!hiddenTiles.contains(tile)},set:{visible in if visible{hiddenTiles.remove(tile)}else{hiddenTiles.insert(tile)};saveTilePreferences()}))
                        Button{moveTile(tile,-1)}label:{Image(systemName:"arrow.up")}.buttonStyle(.borderless).disabled(orderedTiles.first==tile)
                        Button{moveTile(tile,1)}label:{Image(systemName:"arrow.down")}.buttonStyle(.borderless).disabled(orderedTiles.last==tile)
                    }
                }
                Button("Obnovit výchozí nastavení"){tileOrder=tileDefaults;hiddenTiles=[];saveTilePreferences()}
            }.navigationTitle("Dlaždice přehledu").toolbar{ToolbarItem(placement:.confirmationAction){Button("Hotovo"){showTileSettings=false}}}
        }
    }
    private func moveTile(_ tile:String,_ offset:Int){
        var order=orderedTiles
        guard let i=order.firstIndex(of:tile),order.indices.contains(i+offset)else{return}
        order.swapAt(i,i+offset);tileOrder=order;saveTilePreferences()
    }
    private var tileContent:some View {
        VStack(alignment:.leading,spacing:18){
            ForEach(orderedTiles.filter{!hiddenTiles.contains($0)},id:\.self){tile in
                switch tile {
                case "stats": APIDashboardStats(store:store,data:data,company:mode=="company")
                case "people": peopleTile
                case "active": activeTile
                case "attention": attention
                case "attendance": if store.enabled("attendance"){APIDashboardAttendanceCard(store:store,data:data,job:displayJob,snapshot:projected)}
                case "current": currentTile
                case "timeline": if store.enabled("jobs")&&store.enabled("jobDay"){timeline}
                case "notices": noticesTile
                default: EmptyView()
                }
            }
        }
    }
    @ViewBuilder private var peopleTile:some View {
            if store.enabled("attendance") {
                APIDashboardSection(title:"Pracovníci v terénu"){
                    if data["people"].array.isEmpty{Text("Žádní dostupní pracovníci.").font(.subheadline).foregroundStyle(.secondary)}
                    ForEach(Array(data["people"].array.prefix(8)),id:\.id){person in
                        NavigationLink{personDestination(person)}label:{APIDashboardPersonRow(person:person)}.buttonStyle(.plain)
                    }
                    if data["people"].array.count>8{NavigationLink("Všichni pracovníci"){APIAttendanceView(store:store,initialUser:"all",initialDay:store.today)}.diaryBubble()}
                }
            }
    }
    @ViewBuilder private var activeTile:some View {
            if store.enabled("jobs") {
                APIDashboardSection(title:"Aktivní realizace"){
                    if data["activeJobs"].array.isEmpty{Text("Žádné probíhající realizace.").font(.subheadline).foregroundStyle(.secondary)}
                    ForEach(data["activeJobs"].array,id:\.id){job in
                        NavigationLink{APIEntityDetail(store:store,resource:APIResource(entity:.jobs),initial:job)}label:{APIDashboardProjectRow(job:store.currentJob(job))}.buttonStyle(.plain)
                    }
                    if data["stats"]["inProgress"].int>data["activeJobs"].array.count{
                        NavigationLink("Všechny probíhající zakázky"){APIJobsScreen(store:store,filter:APIDashboardJobFilter(state:"in_progress",mine:false,allDates:true))}.diaryBubble()
                    }
                }
            }
    }
    @ViewBuilder private var currentTile:some View {
            if !displayJob.isNull,store.enabled("jobs") {
                APIDashboardCurrentJob(store:store,job:displayJob,snapshot:projected)
            }else if store.enabled("jobs"){
                let active=projected["states"].array.first{$0["userId"].string==store.userID}?["active"] ?? data["myState"]["active"]
                Text(active.isNull ? "Nemáte další naplánovanou návštěvu." : "Aktivní zakázka není v tomto přehledu dostupná. Podrobnosti se obnoví po synchronizaci; docházka zůstává přístupná.").font(.subheadline).foregroundStyle(.secondary)
            }
    }
    @ViewBuilder private var noticesTile:some View {
            if store.enabled("notifications"),data["notifications"].array.contains(where:{$0["readAt"].isNull}) {
                APIDashboardSection(title:"Moje oznámení"){
                    ForEach(Array(data["notifications"].array.filter{$0["readAt"].isNull}.prefix(5)),id:\.id){notice in
                        NavigationLink{APIEntityDetail(store:store,resource:APIResource(entity:.notifications),initial:notice)}label:{APIJobSettingsRow(title:notice["title"].string,symbol:"bell",detail:notice["body"].string)}.buttonStyle(.plain)
                    }
                }
            }
    }
    @ViewBuilder private func personDestination(_ person:APIValue)->some View {
        if store.enabled("teamManagement"){APIEntityDetail(store:store,resource:APIResource(entity:.team),initial:person)}else{APIAttendanceView(store:store,initialUser:person.id,initialDay:store.today)}
    }
    private var timeline:some View {
        APIDashboardSection(title:"Dnešní návštěvy") {
            let active=projected["states"].array.first{$0["userId"].string==store.userID}?["active"]["jobId"].string ?? ""
            let visits=APIDashboardLogic.orderedVisits(data["todayJobs"].array,activeID:active)
            if visits.isEmpty{Text("Dnes bez naplánovaných návštěv.").font(.subheadline).foregroundStyle(.secondary)}
            ForEach(Array(visits.prefix(8)),id:\.id){job in
                NavigationLink{APIEntityDetail(store:store,resource:APIResource(entity:.jobs),initial:job)}label:{APIDashboardVisitRow(job:job,active:job.id==active)}.buttonStyle(.plain)
            }
            if data["todayTruncated"].bool || visits.count>8{
                NavigationLink("Všechny dnešní návštěvy"){APIJobsScreen(store:store,filter:APIDashboardJobFilter(mine:true))}.diaryBubble()
            }
            if !data["nextJob"].isNull,data["nextJob"]["dueDate"].string != store.today {
                NavigationLink{APIEntityDetail(store:store,resource:APIResource(entity:.jobs),initial:data["nextJob"])}label:{APIJobSettingsRow(title:"Nejbližší další návštěva",symbol:"calendar",detail:APIJobDetailPresentation.date(data["nextJob"]["dueDate"].string)+" · "+data["nextJob"].title)}.buttonStyle(.plain)
            }
        }
    }
    private var attention:some View {
        APIDashboardSection(title:mode=="company" ? "Vyžaduje pozornost" : "Moje upozornění"){
            if data["attention"].array.isEmpty && data["complete"].bool {Label("Vše je v pořádku",systemImage:"checkmark.circle").font(.subheadline).foregroundStyle(.secondary)}
            ForEach(data["attention"].array,id:\.id){item in
                NavigationLink{attentionDestination(item)}label:{APIJobSettingsRow(title:APIDashboardLogic.attentionTitles[item.id] ?? item.id,symbol:APIDashboardLogic.attentionSymbols[item.id] ?? "exclamationmark.circle",detail:"Počet: \(item["count"].int)")}.buttonStyle(.plain)
            }
        }
    }
    @ViewBuilder private func attentionDestination(_ item:APIValue)->some View {
        switch item["kind"].string {
        case "jobs":APIJobsScreen(store:store,filter:APIDashboardJobFilter(attention:item["filter"].string,mine:mode != "company",allDates:true))
        case "attendance":APIAttendanceView(store:store,initialUser:mode=="company" ? "all" : store.userID)
        case "defects":APIResourceList(store:store,resource:APIResource(entity:.defects,seed:.object(["status":.s("open"),"assignee":.s(mode=="company" ? "" : store.userID),"discipline":.s(store.transport.discipline)])))
        default:APIResourceList(store:store,resource:APIResource(entity:.notifications))
        }
    }
    private func load(refresh:Bool=false)async {
        let ticket=UUID(),scope=store.scope,requestedMode=mode,requestedPath=path
        requestID=ticket;loading=true
        defer{if requestID==ticket{loading=false}}
        if snapshotScope != scope+requestedMode{snapshot = .null;problem=nil}
        if snapshot.isNull,let cached=store.vault?.state.cache[requestedPath]{snapshot=cached;snapshotScope=scope+requestedMode}
        do {
            let result=try await store.get(requestedPath,refresh:refresh)
            guard !Task.isCancelled,ticket==requestID,scope==store.scope,requestedMode==mode else{return}
            snapshot=result;snapshotScope=scope+requestedMode;problem=nil
            #if DEBUG
            if store.fixture,ProcessInfo.processInfo.arguments.contains("--native-api-offline-dashboard-testing"){store.online=false}
            #endif
            let time=result["timeSnapshot"]
            if !time.isNull,!time["job"].id.isEmpty,time["projection"].string != "dashboard" {
                let key="/api/jobs/"+time["job"].id+"/time"
                let old=store.vault?.state.cache[key] ?? .null
                let versions=Dictionary(old["states"].array.map{($0["userId"].string,$0["version"].int)},uniquingKeysWith:max)
                let current=time["states"].array.allSatisfy{$0["version"].int >= (versions[$0["userId"].string] ?? 0)}
                if current,time["serverNow"].double >= old["serverNow"].double{store.vault?.state.cache[key]=time;try? store.vault?.persist()}
            }
        }catch{
            guard !Task.isCancelled,ticket==requestID,scope==store.scope else{return}
            if let e=error as? APIError,[401,403,404].contains(e.status){snapshot = .null}
            problem=error.localizedDescription
        }
    }
}
