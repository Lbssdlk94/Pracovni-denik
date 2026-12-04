import SwiftUI
import UIKit

struct APIRoot:View {
    @ObservedObject var store:APIStore
    @ObservedObject private var push=NativePushController.shared
    @ObservedObject private var watch=WatchPhoneCoordinator.shared
    @Environment(\.scenePhase) private var scenePhase
    @State private var outbox=false
    @State private var inbox=false
    @State private var followUp:APIPhoneFollowUp?
    @State private var assistant=false
    var body:some View {
        ZStack{
            if store.needsPasswordChange{APIPasswordView(store:store,mandatory:true)}
            else if store.authenticated{
                TabView(selection:$store.tab){
                    NavigationStack{APIOverview(store:store)}.tabItem{Label("Dnes",systemImage:"square.grid.2x2")}.tag(0)
                    NavigationStack{APIAssistantNavigation(store:store)}.tabItem{Label("Asistent",systemImage:"sparkles")}.tag(5)
                    if store.manager{NavigationStack{APIFinanceNavigation(store:store)}.tabItem{Label("Finance",systemImage:"wallet.bifold")}.tag(6)}
                    else if store.role=="worker"{NavigationStack{APIFinanceNavigation(store:store)}.tabItem{Label("Nákupy a zálohy",systemImage:"basket")}.tag(6)}
                    NavigationStack{APIMore(store:store)}.tabItem{Label("Více",systemImage:"ellipsis")}.tag(4)
                }.id(store.presentationID)
            }else{APILogin(store:store)}
            if scenePhase != .active{DiaryStyle.background.ignoresSafeArea().overlay{Text("Pracovní deník").font(.title2.bold())}}
        }.tint(DiaryStyle.accent)
            .safeAreaInset(edge:.top,spacing:0){VStack(spacing:0){if store.authenticated && store.isRolePreview{APIRolePreviewBanner(store:store)};if store.authenticated && !store.isRolePreview && (!store.online || !store.outbox.isEmpty){Button{outbox=true}label:{HStack{Image(systemName:store.online ? "arrow.triangle.2.circlepath" : "wifi.slash");Text(store.online ? "\(store.outbox.count) neodeslaných změn" : "Offline · změny zůstávají v iPhonu").font(.caption);Spacer();Image(systemName:"chevron.right")}.padding(12).background(DiaryStyle.soft)}}}}
            .safeAreaInset(edge:.bottom){if store.authenticated,let error=store.error {Text(error).font(.caption).padding(8).background(.regularMaterial).onTapGesture{store.error=nil}}}
            .sheet(item:$store.route){route in
                Group{
                    if route.resource.entity == .subscriptions{APISubscriptionActivation(store:store,initial:route.value)}
                    else if route.resource.entity == .shafts{APIShaftEditor(store:store,initial:route.value,isNew:route.isNew)}
                    else if route.resource.entity == .team{APILocalAccountEditor(store:store)}
                    else{APIEntityEditor(store:store,resource:route.resource,original:route.value,isNew:route.isNew)}
                }
            }
            .sheet(isPresented:$inbox){NavigationStack{APIResourceList(store:store,resource:APIResource(entity:.notifications))}}
            .sheet(item:$followUp,onDismiss:{watch.clearFollowUp()}){request in Group{if request.action=="protocol"{APIProtocolEditor(store:store,jobID:request.job.id,completing:true)}else if request.action=="travelSms"{APIDepartureEditor(store:store,job:request.job,composeOnly:true)}else{NavigationStack{APIEntityDetail(store:store,resource:APIResource(entity:.jobs),initial:request.job)}}}}
            .sheet(isPresented:$outbox){NavigationStack{APIOutboxView(store:store)}}
            .sheet(isPresented:$push.showSettings){NativePushSettings(push:push)}
            .sheet(isPresented:$watch.showSettings){WatchPhoneSettings()}
            .sheet(isPresented:$assistant){AssistantSheet(store:store)}
            .overlay(alignment:.bottomTrailing){if store.authenticated && !store.needsPasswordChange {Button{assistant=true}label:{Image(systemName:"sparkles").font(.title3.weight(.semibold)).frame(width:56,height:56).background(DiaryStyle.actionFill,in:Circle()).foregroundStyle(.white).shadow(color:.black.opacity(0.12),radius:10,y:4)}.buttonStyle(.plain).accessibilityLabel("Pracovní asistent").padding(.trailing,16).padding(.bottom,72)}}
            .onChange(of:push.inboxRequest){_,_ in openInbox()}
            .onChange(of:watch.pendingJobId){_,_ in Task{await openWatchRequest()}}
            .onChange(of:store.authenticated){_,authenticated in if authenticated{openInbox()}}
            .onChange(of:store.editing){_,editing in if !editing{openInbox();Task{await openWatchRequest()}}}
            .onChange(of:scenePhase){_,phase in if phase == .active{Task{await store.resume();await push.refresh()}}else{try? store.vault?.persist()}}
            .onChange(of:store.scope){_,_ in outbox=false;inbox=false;followUp=nil;push.invalidatePresentation();watch.invalidate()}
            .task{
                await store.start();push.attach(store);watch.attach(store);await push.refresh()
                // Keep work data current; resume does not rediscover permissions.
                while !Task.isCancelled{do{try await Task.sleep(for:.seconds(45));try Task.checkCancellation()}catch{break};if scenePhase == .active{await store.resume()}}
            }
    }
    func openInbox(){guard push.pendingInbox,store.authenticated,store.enabled("notifications"),!store.editing else{return};push.pendingInbox=false;inbox=true}
    func openWatchRequest()async{guard store.authenticated,!store.editing,followUp==nil,let id=watch.pendingJobId else{return};let scope=store.scope,action=watch.pendingAction ?? "detail";do{let result=try await store.get("/api/jobs/"+id);guard scope==store.scope,!store.editing else{return};followUp=APIPhoneFollowUp(job:result["job"],action:action)}catch{store.error=error.localizedDescription;watch.clearFollowUp()}}

}
struct APILogin:View {
    @ObservedObject var store:APIStore
    @State private var username=""
    @State private var password=""
    @State private var company="zavlahovy-denik.purplecedar.chatgpt.site"
    @State private var recovery=false
    var body:some View {
        NavigationStack{ScrollView{VStack(alignment:.leading,spacing:22){Image("DiaryMark").resizable().frame(width:72,height:72).clipShape(RoundedRectangle(cornerRadius:18));Text("Pracovní deník").font(.largeTitle.bold());Text("Přihlaste se firemním účtem.").foregroundStyle(.secondary)
            VStack(spacing:15){Picker("Firma",selection:$company){Text("Dr. Závlaha").tag("zavlahovy-denik.purplecedar.chatgpt.site");Text("Dr. Garden").tag("dr-garden.purplecedar.chatgpt.site")}.pickerStyle(.menu)
                TextField("Přihlašovací jméno",text:$username).textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled().frame(minHeight:44).accessibilityIdentifier("api-login-username")
                SecureField("Heslo",text:$password).textContentType(.password).frame(minHeight:44).accessibilityIdentifier("api-login-password")
                Button("Přihlásit se"){Task{if store.transport.origin.host != company{try? await store.switchInstallation(URL(string:"https://"+company+"/")!)};await store.login(username:username,password:password);password=""}}.buttonStyle(.borderedProminent).frame(minHeight:44).disabled(store.busy)
            }.diaryCard()
            Button("Zapomenuté heslo"){recovery=true}.frame(minHeight:44)
            if store.busy{ProgressView("Ověřuji přihlášení…")};if let error=store.error{Text(error).foregroundStyle(DiaryStyle.warning)}
        }.padding(24)}.background(DiaryStyle.background).navigationTitle(store.company).navigationBarTitleDisplayMode(.inline)}
            .onAppear{company=store.transport.origin.host ?? company}
            .alert("Obnovení hesla",isPresented:$recovery){Button("Rozumím",role:.cancel){}}message:{Text("Požádejte administrátora firmy o nové dočasné heslo. Obnovení odkazem ani e-mailem není dostupné.")}
    }
}
struct APIOverview:View {
    @ObservedObject var store:APIStore
    @State private var jobs:[APIValue]=[]
    @State private var next:APIValue = .null
    @State private var problem:String?
    @State private var departure=false
    @State private var configuredTiles:[String]?
    @State private var tileScope=""
    private var visibleTiles:[String]{
        let defaults=["today","jobs","attendance",store.manager && store.enabled("customers") ? "customers":"calendar"]
        let selected=store.role=="worker" && tileScope==store.scope ? configuredTiles ?? defaults : defaults
        return Array(selected.filter{key in
            switch key{case "today":return store.enabled("jobs") && store.enabled("jobDay");case "jobs","protocols":return store.enabled("jobs");case "calendar":return store.enabled("jobs") && store.enabled("jobCalendar");case "customers":return store.manager && store.enabled("customers");case "attendance","materials","gardens","vehicles","defects","subscriptions":return store.enabled(key);default:return false}
        }.prefix(4))
    }
    var body:some View {
        ScrollView {
            VStack(alignment:.leading,spacing:16) {
                HStack(spacing:12) {
                    Image("DiaryMark").resizable().frame(width:44,height:44).clipShape(RoundedRectangle(cornerRadius:13))
                    VStack(alignment:.leading){Text("Pracovní deník").font(.headline).accessibilityIdentifier("native-overview-title");Text(store.company).font(.caption)}
                    Spacer(minLength:0)
                    if store.enabled("dispatch") && !store.isRolePreview {NavigationLink{APIDispatchScreen(store:store)}label:{APIDispatchBadge(store:store).padding(8)}.accessibilityLabel("Dispečink")}
                    if store.enabled("notifications"){NavigationLink{APIResourceList(store:store,resource:APIResource(entity:.notifications))}label:{Image(systemName:"bell").padding(8)}.accessibilityLabel("Upozornění")}
                }.padding(14).foregroundStyle(.white).background(DiaryStyle.actionFill,in:RoundedRectangle(cornerRadius:22))
                HStack {
                    VStack(alignment:.leading,spacing:6){Text("Dnes").font(.largeTitle.bold());Label(Date().formatted(.dateTime.weekday(.wide).day().month(.wide).year().locale(Locale(identifier:"cs_CZ"))),systemImage:"calendar").font(.subheadline)}
                    Spacer()
                    Canvas { context,size in
                        let x=size.width/2,y=size.height*0.72
                        var spray=Path()
                        for direction in [-1.0,1.0] { for reach in [0.26,0.46] { spray.move(to:CGPoint(x:x,y:y));spray.addQuadCurve(to:CGPoint(x:x+direction*size.width*reach,y:size.height*0.42),control:CGPoint(x:x+direction*size.width*reach*0.65,y:-size.height*0.18)) } }
                        context.stroke(spray,with:.color(DiaryStyle.accent.opacity(0.25)),style:StrokeStyle(lineWidth:2,lineCap:.round,dash:[3,5]))
                        context.fill(Path(roundedRect:CGRect(x:x-4,y:y,width:8,height:20),cornerRadius:3),with:.color(DiaryStyle.accent.opacity(0.25)))
                        context.fill(Path(roundedRect:CGRect(x:x-11,y:y-3,width:22,height:7),cornerRadius:3),with:.color(DiaryStyle.accent.opacity(0.35)))
                    }.frame(width:105,height:68).accessibilityHidden(true)
                }
                if store.enabled("attendance"){OverviewAttendanceCard(store:store)}
                LazyVGrid(columns:[GridItem(.flexible()),GridItem(.flexible())],spacing:12) {
                    ForEach(visibleTiles,id:\.self){key in
                        switch key {
                        case "today": NavigationLink{APIJobsScreen(store:store)}label:{tileContent("Dnešní návštěvy","\(jobs.count) aktivních","calendar")}.buttonStyle(.plain)
                        case "jobs": NavigationLink{APIJobsScreen(store:store)}label:{tileContent("Zakázky","Přehled a plánování práce","list.clipboard")}.buttonStyle(.plain)
                        case "attendance": NavigationLink{APIAttendanceView(store:store)}label:{tileContent("Docházka","Přehled pracovní doby","clock")}.buttonStyle(.plain)
                        case "customers": resourceTile(.customers)
                        case "calendar": NavigationLink{APIJobsScreen(store:store,initialCalendar:true)}label:{tileContent("Kalendář","Plán návštěv a termínů","calendar")}.buttonStyle(.plain)
                        case "materials": resourceTile(.materials)
                        case "gardens": resourceTile(.gardens)
                        case "vehicles": NavigationLink{APIVehiclesHome(store:store)}label:{tileContent("Vozidla","Přehled vozidel","truck.box")}.buttonStyle(.plain)
                        case "defects": resourceTile(.defects)
                        case "subscriptions": resourceTile(.subscriptions)
                        case "protocols": NavigationLink{APIJobsScreen(store:store,initialProtocols:true)}label:{tileContent("Servisní protokoly","Servisní historie","doc.text")}.buttonStyle(.plain)
                        default: EmptyView()
                        }
                    }
                }
                if store.enabled("jobs"){
                    HStack{Text("Nejbližší návštěva").font(.title3.bold());Spacer();NavigationLink("Zobrazit vše"){APIJobsScreen(store:store)}.font(.subheadline)}
                    if !next.isNull{
                        VStack(alignment:.leading,spacing:12){
                            NavigationLink{APIEntityDetail(store:store,resource:APIResource(entity:.jobs),initial:next)}label:{APIRecordRow(entity:.jobs,value:next)}.buttonStyle(.plain)
                            HStack{
                                if store.writer && store.enabled("jobTravel") && (store.manager || next["assignedTos"].array.contains(.s(store.userID)) || next["assignedTo"].string==store.userID){Button{departure=true}label:{HStack{OverviewVanIcon().frame(width:30,height:23).accessibilityHidden(true);Text("Vyrazit na zakázku")}.font(.caption.bold()).frame(maxWidth:.infinity,minHeight:44).foregroundStyle(.white).background(DiaryStyle.actionFill,in:RoundedRectangle(cornerRadius:12))}.buttonStyle(.plain)}
                                if let url=APIFormat.navigation(next["address"].string){Link(destination:url){Label("Navigace",systemImage:"location").font(.caption.bold()).frame(maxWidth:.infinity,minHeight:44).background(DiaryStyle.soft,in:RoundedRectangle(cornerRadius:12))}}
                            }
                        }.diaryCard()
                    }else{Text("Není naplánovaná další aktivní návštěva.").foregroundStyle(.secondary)}
                }
                if let problem{Text(problem).font(.footnote).foregroundStyle(.secondary)}
            }.padding(16)
        }.background(DiaryStyle.background).navigationBarTitleDisplayMode(.inline).toolbar{if store.canPreviewRoles{ToolbarItem(placement:.topBarTrailing){APIRolePreviewPicker(store:store)}}}.task(id:store.scope+store.revision.uuidString){await loadTiles();await load()}.refreshable{await store.resume();await loadTiles();await load(refresh:true)}.sheet(isPresented:$departure){APIDepartureEditor(store:store,job:next)}
    }
    private func homeTile(_ title:String,_ subtitle:String,_ symbol:String,action:@escaping ()->Void)->some View {
        Button(action:action){tileContent(title,subtitle,symbol)}.buttonStyle(.plain)
    }
    private func tileContent(_ title:String,_ subtitle:String,_ symbol:String)->some View {
        VStack(alignment:.leading,spacing:6){HStack{Image(systemName:symbol).font(.title2).foregroundStyle(DiaryStyle.accent).padding(8).background(DiaryStyle.soft,in:RoundedRectangle(cornerRadius:12));Spacer();Image(systemName:"chevron.right").font(.caption)};Text(title).font(.headline);Text(subtitle).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal:false,vertical:true);Spacer(minLength:0)}.frame(minHeight:100,alignment:.topLeading).diaryCard()
    }
    private func resourceTile(_ entity:APIEntity)->some View {
        NavigationLink{APIResourceList(store:store,resource:APIResource(entity:entity))}label:{tileContent(entity.title,"Otevřít přehled",entity.symbol)}.buttonStyle(.plain)
    }
    private func loadTiles() async {
        let scope=store.scope
        guard store.role=="worker" else{configuredTiles=nil;tileScope="";return}
        do{let result=try await store.get("/api/dashboard-tiles",refresh:true);guard scope==store.scope,store.role=="worker" else{return};configuredTiles=result["tiles"].isNull ? nil : result["tiles"].array.map{$0.string};tileScope=scope}catch{}
    }
    func load(refresh:Bool=false)async{guard store.enabled("jobs")&&store.enabled("jobDay")else{return};do{let page=try await store.get("/api/jobs?state=all&order=schedule&month="+String(store.today.prefix(7))+"&day="+store.today+"&assignee="+store.userID,refresh:refresh);jobs=page["jobs"].array.filter{!["done","incomplete"].contains($0["status"].string)};next=jobs.first ?? .null;if next.isNull{let future=try await store.get("/api/jobs?state=active&order=schedule&after="+store.today+"&assignee="+store.userID);next=future["jobs"].array.first{!["done","incomplete"].contains($0["status"].string)} ?? .null};problem=nil}catch{problem=error.localizedDescription}}
}
struct APIHeader:ToolbarContent {
    @ObservedObject var store:APIStore
    var body:some ToolbarContent{
        ToolbarItem(placement:.topBarTrailing){if store.canPreviewRoles{APIRolePreviewPicker(store:store)}}
        ToolbarItem(placement:.topBarTrailing){if store.enabled("dispatch"),!store.isRolePreview{NavigationLink{APIDispatchScreen(store:store)}label:{APIDispatchBadge(store:store)}}}
        ToolbarItem(placement:.topBarTrailing){if store.enabled("notifications"){NavigationLink{APIResourceList(store:store,resource:APIResource(entity:.notifications))}label:{Image(systemName:"bell")}.accessibilityLabel("Upozornění")}}
    }
}
struct APIJobsScreen:View {
    @ObservedObject var store:APIStore
    var initialCalendar=false
    var initialProtocols=false
    @State private var date=Date()
    @State private var allDates=false
    @State private var monthOnly=false
    @State private var undated=false
    @State private var calendarData:APIValue = .null
    @State private var mine=true
    @State private var state="all"
    @State private var protocolState=""
    @State private var query=""
    @State private var rows:[APIValue]=[]
    @State private var cursor=""
    @State private var cacheStatus:APIValue = .null
    @State private var filters=false
    @State private var calendar=false
    @State private var map=false
    @State private var problem:String?
    @State private var loading=false
    @State private var requestID=UUID()
    private var day:String{DiaryDate.iso(date)}
    private var month:String{String(day.prefix(7))}
    private var selectedDay:String{undated ? "undated" : day}
    private var calendarMonth:String{calendarData["month"].string}
    private var filterKey:String{[day,String(allDates),String(monthOnly),String(undated),String(mine),state,protocolState,String(query.prefix(100)),store.scope,store.revision.uuidString].joined(separator:"|")}
    private var count:Int{(state=="all" ? 0 : 1)+(protocolState.isEmpty ? 0 : 1)}
    var body:some View{List{
        Section{
            HStack{Button("Dnes"){date=Date();allDates=false;monthOnly=false;undated=false};Button("Zítra"){date=DiaryDate.parse(DiaryDate.shifted(store.today,days:1)) ?? Date();allDates=false;monthOnly=false;undated=false};if store.enabled("jobCalendar"){Button("Kalendář"){calendar=true}};Spacer();Button{filters=true}label:{Label("Filtry\(count>0 ? " (\(count))" : "")",systemImage:"line.3.horizontal.decrease")}}
            if store.manager{Picker("Tým",selection:$mine){Text("Moje").tag(true);Text("Celý tým").tag(false)}.pickerStyle(.segmented)}
            if store.manager&&store.enabled("jobMap")&&store.enabled("location"){Button("Mapa zakázek"){map=true}}
            if store.enabled("jobList"){Toggle("Všechny dny",isOn:$allDates).onChange(of:allDates){_,value in if value{monthOnly=false;undated=false}}}
            if store.enabled("jobCalendar") && !allDates {
                HStack{Button{moveMonth(-1)}label:{Image(systemName:"chevron.left")}.accessibilityLabel("Předchozí měsíc");Spacer();Text(month).font(.headline);Spacer();Button{moveMonth(1)}label:{Image(systemName:"chevron.right")}.accessibilityLabel("Další měsíc")}.buttonStyle(.borderless)
                Picker("Rozsah",selection:Binding(get:{undated ? "undated" : monthOnly ? "month" : "day"},set:{value in undated=value=="undated";monthOnly=value=="month"})){Text("Den").tag("day");Text("Měsíc").tag("month");Text("Bez termínu").tag("undated")}.pickerStyle(.segmented)
                if calendarMonth==month {if undated{Text("Bez termínu: \(calendarData["undatedCount"].int)").font(.caption)}else if monthOnly{Text("Návštěvy v měsíci: \(calendarData["days"].array.reduce(0){$0+$1["count"].int})").font(.caption)}else{Text(DiaryDate.localized(day)+" · "+String(calendarData["days"].array.first{$0["date"].string==day}?["count"].int ?? 0)+" návštěv").font(.caption)}}
            }
        }.listRowBackground(Color.clear)
        if !cacheStatus.isNull{Text("\(cacheStatus["offline"].bool ? "Offline kopie" : "Uložená kopie") · \(Date(timeIntervalSince1970:cacheStatus["at"].double/1000).formatted(date:.abbreviated,time:.shortened))").font(.caption).foregroundStyle(.secondary)}
        if loading&&rows.isEmpty{ProgressView("Načítám zakázky…")}
        ForEach(rows,id:\.id){job in APIJobListRow(store:store,job:job)}
        if rows.isEmpty && !loading{Text("Pro tento výběr nejsou návštěvy.").foregroundStyle(.secondary);if day==store.today && !allDates && !monthOnly && !undated{APIUpcomingVisits(store:store,mine:mine)}}
        if !cursor.isEmpty{Button("Načíst další zakázky"){Task{await load(more:true)}}}
        if let problem{Text(problem).foregroundStyle(DiaryStyle.warning)}
    }.listStyle(.insetGrouped).scrollContentBackground(.hidden).background(DiaryStyle.background).navigationTitle("Zakázky").navigationBarTitleDisplayMode(.inline).searchable(text:$query,prompt:"Hledat")
        .toolbar{APIHeader(store:store);if store.manager{ToolbarItem(placement:.topBarTrailing){Button{let r=APIResource(entity:.jobs);store.route=APIRoute(resource:r,value:r.initial(store),isNew:true)}label:{Image(systemName:"plus")}.accessibilityLabel("Nová zakázka")}}}
        .onAppear{if initialCalendar{calendar=true};if initialProtocols{state="done";protocolState="unfinished";allDates=true}}.task(id:filterKey){await load()}.refreshable{await store.resume();await load(refresh:true)}
        .sheet(isPresented:$calendar){NavigationStack{ScrollView{VStack(alignment:.leading,spacing:16){DatePicker("Den návštěvy",selection:$date,displayedComponents:.date).datePickerStyle(.graphical).environment(\.timeZone,TimeZone(identifier:"Europe/Prague")!).padding();if calendarMonth==month{ForEach(Array(calendarData["days"].array.enumerated()),id:\.offset){_,entry in Button{if let selected=DiaryDate.parse(entry["date"].string){date=selected;allDates=false;monthOnly=false;undated=false;calendar=false}}label:{HStack{Text(DiaryDate.localized(entry["date"].string));Spacer();Text("\(entry["count"].int) návštěv")}}.padding(.horizontal)};Button("Bez termínu (\(calendarData["undatedCount"].int))"){allDates=false;monthOnly=false;undated=true;calendar=false}.padding(.horizontal)}}}.navigationTitle("Kalendář").toolbar{ToolbarItem(placement:.confirmationAction){Button("Hotovo"){allDates=false;monthOnly=false;undated=false;calendar=false}}}}}
        .sheet(isPresented:$filters){NavigationStack{Form{Picker("Stav",selection:$state){ForEach(["all","planned","on_way","in_progress","incomplete","done"],id:\.self){Text($0=="all" ? "Všechny" : APIFormat.status($0)).tag($0)}};Picker("Protokol",selection:$protocolState){Text("Všechny").tag("");Text("Chybí nebo rozpracovaný").tag("unfinished");Text("Chybí").tag("missing");Text("Rozpracovaný").tag("draft");Text("Hotový").tag("ready")};Button("Vymazat filtry"){state="all";protocolState=""}}.navigationTitle("Filtry").toolbar{ToolbarItem(placement:.confirmationAction){Button("Hotovo"){filters=false}}}}}
        .sheet(isPresented:$map){NavigationStack{APIJobsMap(store:store,jobs:rows)}}
    }
    private func moveMonth(_ offset:Int){var c=Calendar(identifier:.gregorian);c.timeZone=TimeZone(identifier:"Europe/Prague")!;if let first=DiaryDate.parse(month+"-01"),let next=c.date(byAdding:.month,value:offset,to:first){date=next;allDates=false}}
    func load(more:Bool=false,refresh:Bool=false)async{if more && loading{return};let ticket=UUID();requestID=ticket;loading=true;defer{if requestID==ticket{loading=false}};let scope=store.scope;do{var c=URLComponents(string:"/api/jobs")!;var q=[URLQueryItem(name:"state",value:state),URLQueryItem(name:"order",value:"schedule")];if !allDates{q.append(URLQueryItem(name:"month",value:month));if !monthOnly{q.append(URLQueryItem(name:"day",value:selectedDay))}};if mine || !store.manager{q.append(URLQueryItem(name:"assignee",value:store.userID))};if !protocolState.isEmpty{q.append(URLQueryItem(name:"protocol",value:protocolState))};if more{q.append(URLQueryItem(name:"cursor",value:cursor))};if !query.isEmpty{q.append(URLQueryItem(name:"q",value:String(query.prefix(100))));if !more{try await Task.sleep(for:.milliseconds(300))}};c.queryItems=q;let page=try await store.get(c.string!,refresh:refresh);guard scope==store.scope,requestID==ticket else{return};rows=more ? rows+page["jobs"].array.filter{j in !rows.contains{$0.id==j.id}} : page["jobs"].array;cursor=page["nextCursor"].string;cacheStatus=page["_jobCache"];calendarData=page["calendar"].isNull ? .null : page["calendar"].merged(["month":.s(month)]);problem=nil}catch is CancellationError{}catch{if requestID==ticket{problem=error.localizedDescription}}}
}
struct APIMore:View {
    @ObservedObject var store:APIStore
    var body:some View{ScrollView{VStack(spacing:16){HStack{Image(systemName:"person.crop.circle.fill").font(.largeTitle);VStack(alignment:.leading){Text(store.me["user"]["name"].string).font(.headline);Text(store.company).foregroundStyle(.secondary)}}.diaryCard()
        if store.enabled("jobs"){NavigationLink{APIJobsScreen(store:store)}label:{row("Zakázky","list.clipboard")}}
        if store.enabled("attendance"){NavigationLink{APIAttendanceView(store:store)}label:{row("Docházka","clock")}}
        if store.manager && store.enabled("customers"){NavigationLink{APIResourceList(store:store,resource:APIResource(entity:.customers))}label:{row("Zákazníci","person.crop.rectangle")}}
        if store.manager && !store.isRolePreview{NavigationLink{APIOfficeScreen(store:store,inquiries:true)}label:{row("Poptávky","tray")}}
        category("Práce v terénu","leaf",entities:[.gardens,.defects,.shafts])
        category("Firemní agenda","building.2",entities:[.materials,.vehicles,.subscriptions])
        if store.manager && store.enabled("teamManagement"){NavigationLink{APIResourceList(store:store,resource:APIResource(entity:.team))}label:{row("Tým","person.2")}}
        if store.enabled("notifications"){NavigationLink{APIResourceList(store:store,resource:APIResource(entity:.notifications))}label:{row("Upozornění","bell")}}
        NavigationLink{APISettings(store:store)}label:{row("Nastavení","gearshape")}
        NavigationLink{APIOutboxView(store:store)}label:{row("Koncepty a synchronizace","arrow.triangle.2.circlepath")}
    }.padding(18)}.background(DiaryStyle.background).navigationTitle("Více").navigationBarTitleDisplayMode(.inline)}
    @ViewBuilder func category(_ title:String,_ symbol:String,entities:[APIEntity])->some View{let allowed=entities.filter{store.enabled($0.feature)&&(!$0.managerOnly||store.manager)};if !allowed.isEmpty{NavigationLink{ScrollView{VStack(spacing:16){ForEach(allowed,id:\.self){entity in if entity == .vehicles{NavigationLink{APIVehiclesHome(store:store)}label:{row(entity.title,entity.symbol)}}else{NavigationLink{APIResourceList(store:store,resource:APIResource(entity:entity))}label:{row(entity.title,entity.symbol)}}}}.padding(18)}.background(DiaryStyle.background).navigationTitle(title)}label:{row(title,symbol)}}}
    func row(_ title:String,_ symbol:String)->some View{HStack(spacing:14){Image(systemName:symbol).frame(width:44,height:44).background(DiaryStyle.soft,in:RoundedRectangle(cornerRadius:14));Text(title).font(.headline);Spacer();Image(systemName:"chevron.right").font(.caption)}.foregroundStyle(DiaryStyle.accent).frame(minHeight:48).diaryCard().accessibilityElement(children:.combine).accessibilityLabel(title)}
}

struct APIPhoneFollowUp:Identifiable{let id=UUID();let job:APIValue;let action:String}

private struct OverviewVanIcon: View {
    var body: some View {
        Canvas { context, size in
            let scale = min(size.width / 32, size.height / 24)
            var drawing = context
            drawing.translateBy(x:(size.width-32*scale)/2,y:(size.height-24*scale)/2)
            drawing.scaleBy(x:scale,y:scale)
            var body = Path()
            body.move(to:CGPoint(x:2,y:18))
            body.addLine(to:CGPoint(x:2,y:5))
            body.addQuadCurve(to:CGPoint(x:5,y:2),control:CGPoint(x:2,y:2))
            body.addLine(to:CGPoint(x:20,y:2))
            body.addQuadCurve(to:CGPoint(x:24,y:5),control:CGPoint(x:23,y:2))
            body.addLine(to:CGPoint(x:30,y:12))
            body.addLine(to:CGPoint(x:30,y:18))
            body.addLine(to:CGPoint(x:27,y:18))
            body.move(to:CGPoint(x:19,y:18))
            body.addLine(to:CGPoint(x:11,y:18))
            body.move(to:CGPoint(x:5,y:18))
            body.addLine(to:CGPoint(x:2,y:18))
            body.move(to:CGPoint(x:20,y:5))
            body.addLine(to:CGPoint(x:20,y:12))
            body.addLine(to:CGPoint(x:29,y:12))
            body.move(to:CGPoint(x:16,y:5))
            body.addLine(to:CGPoint(x:16,y:15))
            body.addEllipse(in:CGRect(x:5,y:15,width:7,height:7))
            body.addEllipse(in:CGRect(x:19,y:15,width:7,height:7))
            drawing.stroke(body,with:.foreground,style:StrokeStyle(lineWidth:1.5,lineCap:.round,lineJoin:.round))
        }
    }
}

private struct APIAssistantNavigation:View {
    @ObservedObject var store:APIStore
    var body:some View {
        List {
            Section{Text("AI asistent není v této verzi dostupný.").foregroundStyle(.secondary)}
            Section("Rychlé odkazy"){
                if store.enabled("jobs"){NavigationLink("Zakázky"){APIJobsScreen(store:store)}}
                if store.enabled("attendance"){NavigationLink("Docházka"){APIAttendanceView(store:store)}}
            }
        }.navigationTitle("Asistent")
    }
}
private struct APIFinanceNavigation:View {
    @ObservedObject var store:APIStore
    var body:some View {
        List {
            if store.manager {
                Section("Evidence"){NavigationLink("Vyúčtování záloh"){APIAdvanceBalances(store:store)};NavigationLink("Příjmy, výdaje, nákupy a zálohy"){APIOfficeScreen(store:store,inquiries:false)};NavigationLink("Poptávky"){APIOfficeScreen(store:store,inquiries:true)}}
                Section("Firemní finance"){
                    NavigationLink("Firma a fakturace"){APIConfigView(store:store,spec:.invoice)}
                    if store.owner && store.enabled("workCharges"){NavigationLink("Sazby práce a cesty"){APIConfigView(store:store,spec:.rates)}}
                    if store.enabled("subscriptions"){NavigationLink("Předplatné"){APIResourceList(store:store,resource:APIResource(entity:.subscriptions))}}
                }
            }else if store.role=="worker"{
                Section{NavigationLink("Moje nákupy a zálohy"){APIOfficeScreen(store:store,inquiries:false)};NavigationLink("Můj zůstatek záloh"){APIAdvanceBalances(store:store)}}
            }
            if store.manager || store.role=="worker"{
                Section("Související agenda"){
                    if store.enabled("materials"){NavigationLink("Materiál"){APIResourceList(store:store,resource:APIResource(entity:.materials))}}
                    if store.enabled("vehicles"){NavigationLink("Vozidla"){APIVehiclesHome(store:store)}}
                }
            }
        }.navigationTitle(store.manager ? "Finance":"Nákupy a zálohy")
    }
}
