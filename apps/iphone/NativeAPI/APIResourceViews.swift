import SwiftUI

struct APIResourceList: View {
    @ObservedObject var store: APIStore
    let resource: APIResource
    @State private var rows: [APIValue] = []
    @State private var query = ""
    @State private var cursor = ""
    @State private var problem: String?
    @State private var loading = false
    @State private var requestID=UUID()
    @StateObject private var location=APILocation()
    @State private var categories:[APIValue]=[]
    @State private var category=""
    @State private var contactKind = ""
    @State private var includeArchived = false
    @State private var onlyMine = false
    @State private var directorySaved:APIValue = .null
    private var serverSearch:Bool{[APIEntity.customers,.jobs].contains(resource.entity)}
    var visible: [APIValue] { rows.filter { row in
        let matches=serverSearch || query.isEmpty || [row.title,row["address"].string,row["sku"].string,row["customerName"].string].joined(separator:" ").localizedStandardContains(query)
        let garden=resource.seed["gardenId"].string,customer=resource.seed["customerId"].string
        return matches && (category.isEmpty || row["categoryId"].string==category) && (garden.isEmpty || row["gardenId"].string == garden || resource.entity == .gardens && row.id == garden) && (customer.isEmpty || row["customerId"].string == customer) && (!onlyMine || row["assignedTo"].string == store.userID)
    } }
    var body: some View {
        List {
            if resource.entity == .gardens && store.enabled("location") && store.enabled("nearby"){Button("Ukázat přibližné vzdálenosti"){Task{_ = await location.capture()}}}
            if resource.entity == .materials {Picker("Kategorie",selection:$category){Text("Všechny kategorie").tag("");ForEach(categories,id:\.id){Text($0.title).tag($0.id)}};if store.manager{NavigationLink("Správa kategorií"){APIResourceList(store:store,resource:APIResource(entity:.categories))};NavigationLink("Kontrola podobných položek"){APIMaterialReview(store:store)}}}
            if resource.entity == .subscriptions && store.manager{NavigationLink("Správa tarifů"){APIResourceList(store:store,resource:APIResource(entity:.tariffs))}}
            if resource.entity == .defects { Section { Toggle("Moje závady",isOn:$onlyMine) } }
            if !directorySaved.isNull { Label(directorySaved["persistent"].bool ? (store.online ? "Uložený adresář" : "Offline · uložený adresář") : "Adresář se nepodařilo uložit do telefonu",systemImage:store.online ? "checkmark.icloud" : "wifi.slash").font(.caption).foregroundStyle(.secondary) }
            if loading && rows.isEmpty { ProgressView("Načítám…") }
            if let problem { Text(problem).foregroundStyle(DiaryStyle.warning) }
            ForEach(visible,id:\.id) { row in
                NavigationLink { APIEntityDetail(store:store,resource:resource,initial:row) } label: { APIRecordRow(entity:resource.entity,value:row,distance:resource.entity == .gardens ? APIPlaces.distance(row,from:location.position) : nil,showReliability:store.manager && !store.isRolePreview) }
                    .listRowBackground(DiaryStyle.surface).accessibilityIdentifier("api-record-"+row.id)
            }
            if !loading && visible.isEmpty { Text("Žádné záznamy pro tento výběr.").foregroundStyle(.secondary) }
            if !cursor.isEmpty { Button("Načíst další") { Task { await load(more:true) } }.frame(minHeight:44) }
        }.listStyle(.insetGrouped).scrollContentBackground(.hidden).background(DiaryStyle.background)
            .navigationTitle(resource.title).navigationBarTitleDisplayMode(.inline).searchable(text:$query,prompt:"Hledat")
            .toolbar {
                if resource.entity == .customers {
                    ToolbarItem(placement: .topBarTrailing) {
                        Menu {
                            Picker("Typ kontaktu", selection: $contactKind) {
                                Text("Všechny kontakty").tag(""); Text("Zákazníci").tag("customer")
                                Text("Dodavatelé").tag("supplier"); Text("Zákazníci i dodavatelé").tag("both")
                            }
                            Toggle("Včetně archivovaných", isOn: $includeArchived)
                        } label: { Label("Filtry adresáře", systemImage: "line.3.horizontal.decrease.circle") }
                    }
                }
                if store.manager && !store.isRolePreview && [.customers, .materials].contains(resource.entity) {
                    ToolbarItem(placement: .topBarLeading) {
                        NavigationLink { APISpreadsheetImport(store: store, materials: resource.entity == .materials) }
                        label: { Label("Import tabulky", systemImage: "square.and.arrow.down") }
                    }
                }
                if resource.entity.canCreate && resource.editable(store) { ToolbarItem(placement:.topBarTrailing) { Button { create() } label:{Image(systemName:"plus")}.accessibilityLabel("Přidat záznam") } } }
            .task(id:store.scope+store.revision.uuidString+contactKind+String(includeArchived)+(serverSearch || resource.entity == .materials ? query : "")) { await load() }.refreshable { await store.resume(refreshViews:false);await load() }
    }
    func create() {
        if resource.entity == .subscriptions { store.route = APIRoute(resource:resource,value:resource.initial(store),isNew:true) }
        else { store.route=APIRoute(resource:resource,value:resource.initial(store),isNew:true) }
    }
    func load(more:Bool=false) async {
        if more && loading{return};let ticket=UUID();requestID=ticket;loading=true;defer{if requestID==ticket{loading=false}};let scope=store.scope
        do {
            var c=URLComponents(string:resource.listPath)!
            if resource.entity == .customers {
                var params = c.queryItems ?? []
                if !contactKind.isEmpty { params.append(URLQueryItem(name: "contactKind", value: contactKind)) }
                if includeArchived { params.append(URLQueryItem(name: "includeArchived", value: "1")) }
                if !params.isEmpty { c.queryItems = params }
            }
            if serverSearch && !query.isEmpty{if !more{try await Task.sleep(for:.milliseconds(300))};var q=c.queryItems ?? [];q.append(URLQueryItem(name:"q",value:String(query.prefix(100))));c.queryItems=q}
            if more { var q=c.queryItems ?? [];q.append(URLQueryItem(name:resource.entity == .materials ? "after" : "cursor",value:cursor));c.queryItems=q }
            let page=try await store.get(c.string!)
            guard scope==store.scope,requestID==ticket else {return}
            directorySaved=page["_directoryCache"]
            let values=page[resource.listKey].array
            if resource.entity == .materials{categories=page["categories"].array}
            rows=more ? rows+values.filter { value in !rows.contains(where:{$0.id==value.id}) } : values
            cursor=resource.entity == .categories ? "" : page["nextCursor"].string;problem=page["partial"].bool ? "Server v tomto přehledu vrací jen nejnovější část historie." : nil
            if (!resource.seed["gardenId"].string.isEmpty || !resource.seed["customerId"].string.isEmpty || resource.entity == .materials && !query.isEmpty) && !cursor.isEmpty{loading=false;await load(more:true)}
        } catch is CancellationError{} catch {if requestID==ticket{if [.customers,.gardens].contains(resource.entity){rows=[];cursor=""};problem=error.localizedDescription}}
    }
}
struct APIRecordRow: View {
    let entity: APIEntity
    let value: APIValue
    var distance:String?=nil
    var showReliability=false
    var body: some View {
        HStack(spacing:13) {
            Image(systemName:entity.symbol).font(.title3).foregroundStyle(DiaryStyle.accent).frame(width:42,height:42).background(DiaryStyle.soft,in:RoundedRectangle(cornerRadius:13))
            VStack(alignment:.leading,spacing:5) {
                Text(entity == .jobs && !value["customerName"].string.isEmpty ? value["customerName"].string : value.title).font(.headline).fixedSize(horizontal:false,vertical:true)
                if let distance{Text(distance).font(.caption).foregroundStyle(.secondary)}
                if entity == .jobs {
                    if value.title != value["customerName"].string {Text(value.title).font(.subheadline).foregroundStyle(.secondary)}
                    Text([APIFormat.status(value["status"].string),value["dueDate"].string,value["plannedStart"].string].filter{!$0.isEmpty}.joined(separator:" · ")).font(.caption).foregroundStyle(.secondary)
                    APIJobCompletionSummary(job:value,compact:true)
                    if value["status"].string == "done" { Text(APIFormat.protocolState(value["protocolStatus"].string)).font(.caption).foregroundStyle(DiaryStyle.accent) }
                }
                if entity == .customers {
                    if showReliability && !value["reliabilityStatus"].string.isEmpty { APICustomerReliabilityBadge(status:value["reliabilityStatus"].string) }
                    if value["archived"].bool { Text("Archivovaný kontakt").font(.caption).foregroundStyle(.secondary) }
                    if ["supplier","both"].contains(value["contactKind"].string) { Text(value["contactKind"].string == "both" ? "Zákazník i dodavatel" : "Dodavatel").font(.caption).foregroundStyle(.secondary) }
                }
                if entity == .defects { Text(APIFormat.status(value["status"].string)+" · "+value["discoveredOn"].string).font(.caption).foregroundStyle(value["status"].string == "resolved" ? Color.secondary : DiaryStyle.warning) }
                if entity == .materials { Text([value["sku"].string,APIFormat.money(value["priceMinor"],currency:value["currency"].string)+" / "+value["unit"].string].filter{!$0.isEmpty}.joined(separator:" · ")).font(.caption).foregroundStyle(.secondary) }
                if entity == .entries { Text(APIFormat.money(value["costMinor"])+" · "+value["date"].string).font(.caption).foregroundStyle(.secondary) }
                if entity == .subscriptions { Text([value["customerName"].string,APIFormat.status(value["status"].string)].filter{!$0.isEmpty}.joined(separator:" · ")).font(.caption).foregroundStyle(.secondary) }
            }.frame(maxWidth:.infinity,alignment:.leading)
            if entity == .customers, let phone=value["phones"].array.first?["number"].string,let url=URL(string:"tel:"+phone.filter{"+0123456789".contains($0)}) { Link(destination:url){Image(systemName:"phone").frame(width:44,height:44)}.accessibilityLabel("Zavolat") }
        }.padding(.vertical,8)
    }
}
struct APICustomerReliabilityBadge: View {
    let status: String
    private var title: String {
        ["reliable":"Spolehlivý","unverified":"Neověřený","problematic":"Problematický","unreliable":"Nespolehlivý"][status] ?? "Neověřený"
    }
    private var color: Color {
        switch status {
        case "reliable": return .green
        case "problematic": return .orange
        case "unreliable": return .red
        default: return .secondary
        }
    }
    var body: some View {
        Label(title, systemImage:"circle.fill").font(.caption.weight(.medium)).foregroundStyle(color)
    }
}
enum APIFormat {
    static func date(_ value:APIValue)->String{let date=Date(timeIntervalSince1970:value.double/1000);return date.formatted(.dateTime.day().month().year())}
    static func status(_ value:String)->String { ["planned":"Naplánováno","on_way":"Na cestě","in_progress":"Probíhá","done":"Hotovo","incomplete":"Nedokončeno","new":"Nová","awaiting_part":"Čeká na díl","repair_planned":"Oprava naplánována","resolved":"Vyřešeno","active":"Aktivní","paused":"Pozastavené","ended":"Ukončené","unpaid":"Neuhrazené","paid":"Uhrazené","partial":"Částečně uhrazené","overdue":"Po splatnosti","accepted":"Převzato","clarification":"Potřebuje upřesnit","pending":"Čeká na převzetí"][value] ?? value }
    static func protocolState(_ value:String)->String { ["ready":"Protokol hotový","draft":"Protokol rozpracovaný"][value] ?? "Protokol chybí" }
    static func money(_ value:APIValue,currency:String="CZK")->String { let f=NumberFormatter();f.numberStyle = .currency;f.currencyCode=currency.isEmpty ? "CZK" : currency;f.locale=Locale(identifier:"cs_CZ");return f.string(from:NSDecimalNumber(value:value.double/100)) ?? value.string }
    static func navigation(_ address:String)->URL? { guard !address.isEmpty else{return nil};var c=URLComponents(string:"https://maps.apple.com/")!;c.queryItems=[URLQueryItem(name:"daddr",value:address)];return c.url }
}
struct APIEntityDetail: View {
    @ObservedObject var store: APIStore
    let resource: APIResource
    let initial: APIValue
    @State private var value: APIValue = .null
    @State private var detail: APIValue = .null
    @State private var defects: [APIValue] = []
    @State private var defectsLoaded=false
    @State private var defectProblem:String?
    @State private var problem: String?
    @Environment(\.dismiss) private var dismiss
    @State private var unavailable=false
    @State private var deleteConfirm = false
    @State private var repairConfirm=false
    @State private var action: APIDomainAction?
    @State private var workSnapshot:APIValue = .null
    @State private var workScope=""
    @State private var workProblem:String?
    @State private var statusRequest:APIJobStatusRequest?
    private var timeSnapshot:APIValue { workScope==store.scope && workSnapshot["job"].id==initial.id ? workSnapshot : .null }
    private var record: APIValue { let current=value.isNull ? initial : value;return resource.entity == .jobs ? store.currentJob(current) : current }
    var body: some View {
        detailScrollView.background(DiaryStyle.background).navigationTitle(resource.entity == .jobs ? "Detail zakázky" : record.title).navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if resource.entity == .jobs && !unavailable {
                    ToolbarItem(placement:.topBarTrailing){jobMenu}
                } else if resource.editable(store) && !resource.fields.isEmpty && (resource.entity != .entries || store.manager || record["createdBy"].string==store.userID) {
                    ToolbarItem(placement:.topBarTrailing){Button("Upravit"){store.route=APIRoute(resource:resource,value:record)}}
                }
            }
            .toolbar(resource.entity == .jobs ? .hidden : .automatic,for:.tabBar)
            .safeAreaInset(edge:.bottom,spacing:0){if resource.entity == .jobs && !unavailable{APIJobActionBar(store:store,job:record,snapshot:timeSnapshot)}}
            .task(id:store.scope+initial.id+store.revision.uuidString){await load()}
            .task(id:store.scope+initial.id+store.revision.uuidString){await loadTime()}
            .refreshable{await store.resume(refreshViews:false);await load();await loadTime(refresh:true)}
            .sheet(item:$statusRequest){request in APIJobStatusEditor(store:store,job:record,initialStatus:request.targetStatus)}
            .sheet(item:$action) { APIActionEditor(store:store,action:$0) }
            .confirmationDialog("Opravná zakázka již existuje. Přesto založit další?",isPresented:$repairConfirm,titleVisibility:.visible){Button("Připravit další opravnou zakázku"){Task{await planRepair()}};Button("Zrušit",role:.cancel){}}
            .confirmationDialog("Opravdu smazat tento záznam?",isPresented:$deleteConfirm,titleVisibility:.visible){Button("Smazat",role:.destructive){Task{await remove()}};Button("Zrušit",role:.cancel){}} message:{if resource.entity == .jobs{Text("Zakázka zmizí všem přiřazeným kolegům. Fotografie na Google Disku zůstanou.")}}
    }
    private var detailScrollView:some View {
        ScrollView {
            VStack(alignment:.leading,spacing:18){
                if unavailable{Text("Záznam není dostupný pro tento účet.")}else{
                    defectWarnings
                    entityContent
                }
                if resource.entity == .tariffs && store.manager{
                    Button("Duplikovat tarif"){
                        var copy=record;copy["id"] = .s(UUID().uuidString);copy["version"] = .n(0)
                        copy["definition"]["name"] = .s(record["definition"]["name"].string+" – kopie")
                        store.route=APIRoute(resource:resource,value:copy,isNew:true)
                    }
                }
                if let problem{DiaryStatusBanner(text:problem,warning:true)}
                recordAdministration
            }.padding(18)
        }
    }
    @ViewBuilder private var defectWarnings:some View {
        if resource.entity != .jobs {
            if !defects.isEmpty {
                NavigationLink{APIResourceList(store:store,resource:APIResource(entity:.defects,seed:.object(["gardenId":record["gardenId"].isNull ? .s(record.id) : record["gardenId"]])))}label:{
                    Label("Pozor: \(defects.count) nevyřešené závady",systemImage:"exclamationmark.triangle.fill").font(.headline).foregroundStyle(DiaryStyle.warning).diaryCard()
                }
                DisclosureGroup("Otevřené závady"){
                    ForEach(defects,id:\.id){d in NavigationLink{APIEntityDetail(store:store,resource:APIResource(entity:.defects),initial:d)}label:{APIDefectBadge(defect:d)}}
                }.diaryCard()
            }
            if let defectProblem{DiaryStatusBanner(text:defectProblem,warning:true)}
        }
    }
    private var jobContent:some View {
        APIJobDetailContent(store:store,job:record,timeSnapshot:timeSnapshot,timeProblem:workProblem,defects:defects,defectProblem:defectsLoaded ? nil : defectProblem ?? "Závady se načítají.",retryTime:{Task{await loadTime(refresh:true)}},remove:{deleteConfirm=true},action:$action)
    }
    @ViewBuilder private var entityContent:some View {
        switch resource.entity {
        case .jobs:jobContent
        case .customers:customer
        case .gardens:garden
        case .defects:defect
        case .vehicles:vehicle
        case .shafts:APIShaftContent(store:store,record:record)
        case .notifications:APINoticeContent(store:store,notice:record)
        case .subscriptions:APISubscriptionContent(store:store,snapshot:detail,subscription:record,action:$action)
        case .team:APITeamContent(store:store,member:record,action:$action)
        default:genericFields
        }
    }
    @ViewBuilder private var genericFields:some View {
        APIReadFields(value:record,fields:resource.fields).diaryCard()
        if resource.entity == .entries{
            if !record["authorName"].string.isEmpty{Text("Přidal/a: "+record["authorName"].string).font(.footnote)}
            APIFilesView(store:store,path:"/api/vehicles/"+resource.parent+"/entries/"+record.id+"/receipts",mode:.receipts,record:record)
        }
        if resource.entity == .history{APIHistoryVisit(store:store,visit:record)}
    }
    @ViewBuilder private var recordAdministration:some View {
        if resource.entity != .jobs{
            DisclosureGroup("Doplňující údaje"){
                Text("ID: "+record.id).font(.caption).textSelection(.enabled)
                Text("Verze: "+record["version"].string).font(.caption)
            }.diaryCard()
        }
        if store.manager && [.materials,.categories,.services,.vehicles,.subscriptions].contains(resource.entity){
            DisclosureGroup("Správa záznamu"){Button("Smazat záznam",role:.destructive){deleteConfirm=true}.frame(minHeight:44)}.diaryCard()
        }
    }
    private var jobMenu:some View {
        Menu {
            if resource.editable(store) && !store.isRolePreview {
                Button("Upravit zakázku",systemImage:"pencil"){store.route=APIRoute(resource:resource,value:record)}
            }
            if APIJobWorkflow.canWork(record,userID:store.userID,writer:store.writer,manager:store.manager) && !store.isRolePreview {
                Button("Změnit stav zakázky",systemImage:"checkmark.circle"){statusRequest=APIJobStatusRequest(targetStatus:nil)}
            }
            NavigationLink{APIJobSupplementary(job:record)}label:{Label("Doplňující údaje",systemImage:"info.circle")}
            if store.manager && !store.isRolePreview {
                NavigationLink{APIJobRecordManagement(remove:{deleteConfirm=true})}label:{Label("Správa záznamu",systemImage:"gearshape")}
            }
        }label:{Image(systemName:"ellipsis").frame(minWidth:44,minHeight:44)}.accessibilityLabel("Další akce zakázky").accessibilityIdentifier("job-detail-menu")
    }
    private func loadTime(refresh:Bool=false)async {
        guard resource.entity == .jobs,store.enabled("attendance") else{return}
        let scope=store.scope
        if workScope != scope {workSnapshot = .null;workProblem=nil;workScope=scope}
        let path="/api/jobs/"+initial.id+"/time"
        if !refresh,let cached=store.vault?.state.cache[path],cached["projection"].string != "dashboard",Date().timeIntervalSince1970*1000>=cached["serverNow"].double,Date().timeIntervalSince1970*1000-cached["serverNow"].double<5000 {
            workSnapshot=cached;workScope=scope;workProblem=nil;return
        }
        do {
            let result=try await store.get(path,refresh:refresh)
            guard !Task.isCancelled,scope==store.scope else{return}
            workSnapshot=result;workScope=scope;workProblem=nil
        } catch {
            guard !Task.isCancelled,scope==store.scope else{return}
            workProblem=error.localizedDescription
            if let error=error as? APIError,[401,403,404].contains(error.status){workSnapshot = .null}
        }
    }
    private var customer: some View {
        VStack(spacing:18) {
            DisclosureGroup("Kontakt a adresa") {
                APIReadFields(value:record,fields:resource.fields.filter{["name","contactKind","contacts","email","phones","addresses","contactNotes"].contains($0.id)})
                ForEach(Array(record["phones"].array.enumerated()),id:\.offset){_,p in if let url=URL(string:"tel:"+p["number"].string.filter{"+0123456789".contains($0)}){Link("Zavolat "+p["number"].string,destination:url).frame(minHeight:44)}}
            }.diaryCard()
            if store.manager && !store.isRolePreview && !record["reliabilityStatus"].string.isEmpty {
                VStack(alignment:.leading,spacing:10) {
                    Text("Interní hodnocení zákazníka").font(.headline)
                    APICustomerReliabilityBadge(status:record["reliabilityStatus"].string)
                    APIReadFields(value:record,fields:resource.fields.filter{["reliabilityReason","reliabilityNote"].contains($0.id)})
                    Text("Pouze pro správce a vlastníka.").font(.caption).foregroundStyle(.secondary)
                }.frame(maxWidth:.infinity,alignment:.leading).diaryCard()
            }
            link("Zahrady",.gardens,seed:.object(["customerId":.s(record.id)]))
            link("Zakázky",.jobs,seed:.object(["customerId":.s(record.id)]))
            if store.enabled("subscriptions") { link("Servisní předplatné",.subscriptions,seed:.object(["customerId":.s(record.id)])) }
            DisclosureGroup("Fakturační údaje"){APIReadFields(value:record["billing"],fields:APISchemas.billing)}.diaryCard()
            if store.manager,!store.me["workspace"].isNull { Button("Zařazení do oborů"){action=APIDomainAction.membership(record:record,kind:"customers")}.diaryBubble().frame(minHeight:44) }
        }
    }
    private var garden: some View {
        VStack(spacing:18) {
            DisclosureGroup("Kontakt a adresa") {
                Text(record["address"].string).textSelection(.enabled)
                if let url=APIFormat.navigation(record["address"].string){Link("Navigovat",destination:url).frame(minHeight:44)}
                if !record["customerId"].string.isEmpty { NavigationLink("Otevřít zákazníka"){APIEntityDetail(store:store,resource:APIResource(entity:.customers),initial:.object(["id":record["customerId"],"name":.s("Zákazník")]))}.frame(minHeight:44) }
                if store.manager { Button("Přiřadit existujícího zákazníka"){action=APIDomainAction.linkCustomer(garden:record)}.frame(minHeight:44) }
            }.diaryCard()
            link("Zakázky",.jobs,seed:.object(["gardenId":.s(record.id),"customerId":record["customerId"],"address":record["address"],"city":record["addressDetails"]["city"],"customerAddressId":record["addressDetails"]["customerAddressId"]]))
            if store.enabled("gardenHistory"){link("Historie a servis",.history,parent:record.id)}
            if store.enabled("defects"){link("Závady",.defects,seed:.object(["gardenId":.s(record.id)]))}
            if store.enabled("service"){link("Samostatné servisní zápisy",.services,parent:record.id)}
            if store.enabled("shafts"){link("Šachty a fotodokumentace",.shafts,seed:.object(["gardenId":.s(record.id)]))}
            if store.enabled("blowout"){NavigationLink{APIBlowoutView(store:store,garden:record)}label:{category("Vyfukování","wind")}}
            if store.enabled("plans"){NavigationLink{APIPlanView(store:store,garden:record)}label:{category("Plán zahrady","map")}}
            DisclosureGroup("Technické údaje"){APIReadFields(value:record,fields:resource.fields.filter{["notes","pumpType","sharedDescription"].contains($0.id)})}.diaryCard()
        }
    }
    private var defect: some View {
        VStack(alignment:.leading,spacing:16) {
            Label(record["status"].string == "resolved" ? "Vyřešená závada" : "Otevřená závada",systemImage:"exclamationmark.triangle").foregroundStyle(record["status"].string == "resolved" ? DiaryStyle.accent : DiaryStyle.warning)
            APIReadFields(value:record,fields:resource.fields.filter{!["repairJobIds","sourceJobId","gardenId"].contains($0.id)}).diaryCard()
            if !record["sourceJobId"].string.isEmpty { NavigationLink("Původní zakázka"){APIEntityDetail(store:store,resource:APIResource(entity:.jobs),initial:.object(["id":record["sourceJobId"],"title":.s("Zdrojová zakázka")]))} }
            if !record["repairJobs"].array.isEmpty{DisclosureGroup("Navazující opravné zakázky"){ForEach(record["repairJobs"].array,id:\.id){job in NavigationLink(job.title+" · "+APIFormat.status(job["status"].string)){APIEntityDetail(store:store,resource:APIResource(entity:.jobs),initial:job)}}}.diaryCard()}
            if record["hasOtherRepair"].bool{Text("Další oprava existuje mimo vaše oprávnění.").font(.footnote)}
            ForEach(record["photos"].array,id:\.id){photo in APIAuthenticatedImage(store:store,path:photo["url"].string)}
            if store.manager { Button("Naplánovat opravu"){if !record["repairJobs"].array.isEmpty || record["hasOtherRepair"].bool{repairConfirm=true}else{Task{await planRepair()}}}.diaryBubble(.primary).frame(minHeight:44) }
            DisclosureGroup("Historie změn") { ForEach(Array(detail["events"].array.enumerated()),id:\.offset){_,e in VStack(alignment:.leading){Text(e["actorName"].string).font(.headline);Text(APIFormat.status(e["record"]["status"].string));Text(e["record"]["nextStep"].string);Text(APIFormat.date(e["at"])).font(.caption).foregroundStyle(.secondary)}.padding(.vertical,6)} }.diaryCard()
        }
    }
    private var vehicle: some View {
        VStack(spacing:18) {
            if record["hasPhoto"].bool { APIAuthenticatedImage(store:store,path:resource.recordPath(record.id)+"/photo",version:record["photoVersion"]) }
            if store.writer && store.enabled("fleetFuel") { Button("Přidat tankování"){let r=APIResource(entity:.entries,parent:record.id,seed:.object(["odometer":record["odometer"]]));store.route=APIRoute(resource:r,value:r.initial(store),isNew:true)}.diaryBubble(.primary).frame(minHeight:44) }
            link("Tankování a provozní záznamy",.entries,parent:record.id)
            DisclosureGroup("Podrobnosti vozidla"){APIReadFields(value:record,fields:resource.fields)}.diaryCard()
            if store.enabled("fleetConsumption"),!detail["consumption"].isNull { DisclosureGroup("Spotřeba"){Text(detail["consumption"].string+" l / 100 km mezi plnými nádržemi")}.diaryCard() }
            if store.manager && store.enabled("fleetPhotos") && store.enabled("photoUploads") { APIFilesView(store:store,path:resource.recordPath(record.id)+"/photo",mode:.vehicle,record:record) }
        }
    }
    private func category(_ title:String,_ symbol:String)->some View { HStack{Label(title,systemImage:symbol).font(.headline);Spacer();Image(systemName:"chevron.right")}.foregroundStyle(DiaryStyle.accent).frame(minHeight:44).diaryCard() }
    private func link(_ title:String,_ entity:APIEntity,parent:String="",seed:APIValue = .object([:]))->some View { NavigationLink{APIResourceList(store:store,resource:APIResource(entity:entity,parent:parent,seed:seed))}label:{category(title,entity.symbol)} }
    func load() async {
        let scope=store.scope
        do {
            if [.jobs,.customers,.defects,.vehicles,.subscriptions].contains(resource.entity) {
                let archived = resource.entity == .customers && (initial["archived"].bool || record["archived"].bool)
                let path = resource.recordPath(initial.id) + (archived ? "?includeArchived=1" : "")
                let response=try await store.get(path);guard scope==store.scope else{return};detail=response;value=response[resource.recordKey].isNull ? response : response[resource.recordKey]
            } else {
                let response=try await store.get(resource.listPath);guard scope==store.scope else{return};detail=response;value=response[resource.listKey].array.first(where:{$0.id==initial.id}) ?? initial
            }
            let garden=resource.entity == .gardens ? record.id : record["gardenId"].string
            if !garden.isEmpty && store.enabled("defects") {do{let response=try await store.get("/api/defects?gardenId="+garden);guard scope==store.scope else{return};defects=response["defects"].array.filter{$0["status"].string != "resolved"};defectsLoaded=true;defectProblem=nil}catch{guard scope==store.scope else{return};defects=[];defectsLoaded=false;defectProblem="Závady se nepodařilo ověřit. "+error.localizedDescription}}
            unavailable=false;problem=nil
        }catch{guard !Task.isCancelled,scope==store.scope else{return};if let e=error as? APIError,[403,404].contains(e.status){unavailable=true;value = .null;detail = .null;defects=[];workSnapshot = .null};problem=error.localizedDescription}
    }
    func planRepair() async {
        do {
            let gardens=try await APIDomainLogic.referenceRows("gardens",store:store)
            guard let g=gardens.first(where:{$0.id==record["gardenId"].string}) else{throw APIError.local("Zahrada už není dostupná. Opravte nejdřív její vazbu.")}
            let seed=APIValue.object(["gardenId":.s(g.id),"customerId":g["customerId"],"customerAddressId":g["addressDetails"]["customerAddressId"],"address":g["address"],"city":g["addressDetails"]["city"],"title":.s("Oprava: "+record["title"].string),"description":.s([record["description"].string,record["location"].string].filter{!$0.isEmpty}.joined(separator:"\n")),"defectIds":.array([.s(record.id)])])
            let r=APIResource(entity:.jobs,seed:seed);store.route=APIRoute(resource:r,value:r.initial(store),isNew:true)
        }catch{problem=error.localizedDescription}
    }
    func remove() async {
        do {
            var body=APIValue.object(["version":record["version"]]);if resource.entity == .materials{body["remove"] = .bool(true)};if [.vehicles,.entries,.subscriptions].contains(resource.entity){body["operationId"] = .s(UUID().uuidString)}
            _=try await store.write(resource.recordPath(record.id),method:"DELETE",body:body);dismiss()
        }catch{problem=error.localizedDescription}
    }
}
struct APIReadFields: View {
    let value:APIValue
    let fields:[APIField]
    var body: some View {
        VStack(alignment:.leading,spacing:12){ForEach(fields){field in let v=value[field.id];if !v.isNull && (!v.string.isEmpty || !v.array.isEmpty || !v.object.isEmpty){
            VStack(alignment:.leading,spacing:5){Text(field.title).font(.caption).foregroundStyle(.secondary)
                if field.kind == .object { AnyView(APIReadFields(value:v,fields:field.children)) }
                else if field.kind == .array { ForEach(Array(v.array.enumerated()),id:\.offset){_,row in if row.object.isEmpty{Text(APIFormat.status(row.string))}else{AnyView(APIReadFields(value:row,fields:field.children))}} }
                else if field.kind == .money { Text(APIFormat.money(v)) }
                else if field.kind == .toggle { Text(v.bool ? "Ano" : "Ne") }
                else {Text(field.choices.first(where:{$0.id==v.string})?.title ?? APIFormat.status(v.string)).textSelection(.enabled)}
            }
        }}}
    }
}
struct APIDataPairs:View {
    let value:APIValue
    let labels:[String:String]
    var body:some View { VStack(alignment:.leading,spacing:10){ForEach(labels.keys.sorted(),id:\.self){key in if !value[key].isNull && !value[key].string.isEmpty {HStack{Text(labels[key]!).foregroundStyle(.secondary);Spacer();Text(value[key].string)}}}} }
}
