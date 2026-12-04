import SwiftUI

struct APIOfficeScreen:View {
    @ObservedObject var store:APIStore
    let inquiries:Bool
    @State private var rows:[APIValue]=[]
    @State private var month=Date()
    @State private var filter="all"
    @State private var showAdd=false
    @State private var problem:String?
    @State private var loading=false
    @State private var loadedScope=""
    @State private var partial=false
    @State private var requestID=UUID()
    private var allowed:Bool{!store.isRolePreview && (store.manager || !inquiries && store.role=="worker")}
    private var path:String{inquiries ? "/api/inquiries":"/api/finances"}
    private var selectedMonth:String{String(DiaryDate.iso(month).prefix(7))}
    private var items:[APIValue]{loadedScope==store.scope && allowed && store.online ? rows:[]}
    private var visible:[APIValue]{items.filter{filter=="all" || $0[inquiries ? "status":"kind"].string==filter}}
    private var income:Int{items.filter{$0["kind"].string=="income" && $0["status"].string=="approved"}.reduce(0){$0+$1["amountMinor"].int}}
    private var expenses:Int{items.filter{["expense","purchase"].contains($0["kind"].string) && $0["status"].string=="approved"}.reduce(0){$0+$1["amountMinor"].int}}
    var body:some View {
        List {
            if !allowed || !store.online{Text("Tato agenda vyžaduje oprávnění a připojení k internetu.").foregroundStyle(.secondary)}
            else {
                if !inquiries{
                    Section{
                        DatePicker("Měsíc",selection:$month,displayedComponents:.date).environment(\.timeZone,TimeZone(identifier:"Europe/Prague")!)
                        if store.manager{
                            LabeledContent("Příjmy",value:APIFormat.money(.n(income)))
                            LabeledContent("Výdaje a schválené nákupy",value:APIFormat.money(.n(expenses)))
                            LabeledContent("Rozdíl",value:APIFormat.money(.n(income-expenses)))
                            Text("Zálohy se do výdajů nezapočítávají automaticky.").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
                Picker("Filtr",selection:$filter){
                    Text("Vše").tag("all")
                    if inquiries{
                        Text("Nové").tag("new");Text("Kontaktované").tag("contacted");Text("Převedené").tag("converted");Text("Zamítnuté").tag("rejected")
                    }else{
                        if store.manager{Text("Příjmy").tag("income");Text("Výdaje").tag("expense")}
                        Text("Nákupy").tag("purchase");Text("Zálohy").tag("advance")
                    }
                }
                if loading{ProgressView()}
                if partial{Text("Zobrazeno prvních 500 záznamů. Součty nejsou úplné.").foregroundStyle(.orange)}
                if let problem{Text(problem).foregroundStyle(.secondary)}
                if !loading && visible.isEmpty && problem==nil{Text("Žádné záznamy.").foregroundStyle(.secondary)}
                ForEach(visible,id:\.id){item in
                    NavigationLink{APIOfficeDetail(store:store,inquiries:inquiries,item:item)}label:{
                        VStack(alignment:.leading,spacing:6){
                            Text(item[inquiries ? "name":"title"].string).font(.headline)
                            if inquiries{Text(item["address"].string).font(.caption)}
                            else{Text(APIFormat.money(item["amountMinor"])+" · "+DiaryDate.localized(item["date"].string)).font(.subheadline)}
                            Text(officeStatus(item["status"].string)).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            }
        }.navigationTitle(inquiries ? "Poptávky":store.manager ? "Finanční evidence":"Nákupy a zálohy")
        .toolbar{if allowed && store.online{ToolbarItem(placement:.topBarTrailing){Button{showAdd=true}label:{Image(systemName:"plus")}.accessibilityLabel("Přidat záznam")}}}
        .sheet(isPresented:$showAdd){APIOfficeEditor(store:store,inquiries:inquiries)}
        .task(id:store.scope+"|"+String(store.online)+"|"+store.revision.uuidString+"|"+selectedMonth){await load()}
        .refreshable{await load()}
    }
    private func load()async{
        let token=UUID();requestID=token;rows=[];loadedScope="";problem=nil;partial=false
        guard allowed,store.online else{return}
        let scope=store.scope;loading=true
        defer{if token==requestID{loading=false}}
        do{
            let value=try await store.officeRead(path+(inquiries ? "":"?month="+selectedMonth))
            guard token==requestID,scope==store.scope,!Task.isCancelled,allowed,store.online else{return}
            rows=value["items"].array;partial=value["partial"].bool;loadedScope=scope
        }catch{if token==requestID && scope==store.scope && !Task.isCancelled{problem=error.localizedDescription}}
    }
}

private func officeStatus(_ status:String)->String{
    ["new":"Nová","contacted":"Kontaktována","converted":"Převedena na zakázku","rejected":"Zamítnuto","pending":"Čeká na schválení","approved":"Schváleno"][status] ?? status
}

private struct APIOfficeDetail:View {
    @ObservedObject var store:APIStore
    let inquiries:Bool
    let item:APIValue
    @State private var current:APIValue = .null
    @State private var problem:String?
    @State private var busy=false
    @State private var jobID=""
    @State private var confirmConversion=false
    @State private var jobs:[APIValue]=[]
    private var path:String{(inquiries ? "/api/inquiries/":"/api/finances/")+item.id}
    private var record:APIValue{current}
    private var allowed:Bool{!store.isRolePreview && store.online && (store.manager || !inquiries && store.role=="worker")}
    var body:some View{
        List{
            if !allowed{Text("Přístup není dostupný.")}
            else if !record.isNull{
                Section("Údaje"){
                    Text(record[inquiries ? "name":"title"].string).font(.headline)
                    if inquiries{
                        ForEach(["phone","email","address","description"],id:\.self){key in if !record[key].string.isEmpty{Text(record[key].string).textSelection(.enabled)}}
                    }else{
                        Text(APIFormat.money(record["amountMinor"])).font(.title2.bold())
                        Text(DiaryDate.localized(record["date"].string))
                        Text(record["note"].string)
                    }
                    Text(officeStatus(record["status"].string))
                }
                if !inquiries && ["purchase","expense"].contains(record["kind"].string){
                    APIFinanceReceipts(store:store,record:record).id(store.scope+"|"+record.id)
                }
                if store.manager{
                    if inquiries && record["jobId"].string.isEmpty{
                        Section("Vyřízení"){
                            Button("Označit jako kontaktovanou"){Task{await update("contacted")}}
                            Button("Zamítnout",role:.destructive){Task{await update("rejected")}}
                            if store.enabled("jobs"){
                                Button("Načíst zakázky k propojení"){Task{await loadJobs()}}
                                if !jobs.isEmpty{
                                    Picker("Zakázka",selection:$jobID){Text("Vyberte zakázku").tag("");ForEach(jobs,id:\.id){Text($0.title).tag($0.id)}}
                                    Button("Propojit a označit jako převedenou"){Task{await update("converted")}}.disabled(jobID.isEmpty)
                                }
                                Button("Převést na zakázku"){confirmConversion=true}.disabled(record["status"].string=="rejected")
                                if record["status"].string=="rejected"{Button("Znovu otevřít"){Task{await update("new")}}}

                            }
                        }.disabled(busy)
                    }else if !inquiries && record["status"].string=="pending"{
                        Section("Schválení"){
                            Button("Schválit"){Task{await update("approved")}}
                            Button("Zamítnout",role:.destructive){Task{await update("rejected")}}
                        }.disabled(busy)
                    }
                }
                if inquiries && !record["jobId"].string.isEmpty{
                    NavigationLink("Otevřít zakázku"){APIEntityDetail(store:store,resource:APIResource(entity:.jobs),initial:.object(["id":record["jobId"],"title":.s("Zakázka")]))}
                }
            }
            if busy{ProgressView()}
            if let problem{Text(problem).foregroundStyle(.secondary)}
        }.navigationTitle(inquiries ? "Detail poptávky":"Detail záznamu")
        .task(id:store.scope+"|"+String(store.online)){await load()}
        .confirmationDialog("Vytvořit zakázku z poptávky?",isPresented:$confirmConversion,titleVisibility:.visible){
            Button("Zaměření"){Task{await convert("survey")}}
            Button("Realizace"){Task{await convert("installation")}}
            Button("Servis"){Task{await convert("service")}}
            Button("Zrušit",role:.cancel){}
        }message:{Text("Zakázka bude založena bez termínu a přiřazeného pracovníka.")}
    }
    private func load()async{
        current = .null;jobs=[];jobID="";guard allowed else{return}
        let scope=store.scope;busy=true;defer{busy=false}
        do{let result=try await store.officeRead(path);guard scope==store.scope,!Task.isCancelled,allowed else{return};current=result["item"]}catch{if scope==store.scope{problem=error.localizedDescription}}
    }
    private func loadJobs()async{
        let scope=store.scope;busy=true;defer{busy=false}
        do{let result=try await store.officeRead("/api/jobs?state=all&order=schedule");guard scope==store.scope,allowed else{return};jobs=result["jobs"].array.filter{$0["discipline"].string.isEmpty || $0["discipline"]==record["discipline"]}}catch{if scope==store.scope{problem=error.localizedDescription}}
    }
    private func convert(_ kind:String)async{
        guard allowed,store.manager,!busy else{return}
        let scope=store.scope;busy=true;defer{busy=false}
        do{
            let result=try await store.write(path,method:"POST",body:.object(["version":record["version"],"jobType":.s(kind)]))
            guard scope==store.scope,allowed else{return}
            current=result["item"];problem=nil
        }catch{if scope==store.scope{problem=error.localizedDescription}}
    }
    private func update(_ status:String)async{
        let scope=store.scope;busy=true;defer{busy=false}
        do{
            var payload:APIValue = .object(["version":record["version"],"status":.s(status)])
            if status=="converted"{payload["jobId"] = .s(jobID)}
            let result=try await store.write(path,method:"PATCH",body:payload)
            guard scope==store.scope,allowed else{return};current=result["item"];problem=nil
        }catch{if scope==store.scope{problem=error.localizedDescription}}
    }
}

private struct APIOfficeEditor:View {
    @ObservedObject var store:APIStore
    let inquiries:Bool
    @Environment(\.dismiss) private var dismiss
    @State private var id=UUID().uuidString
    @State private var title=""
    @State private var phone=""
    @State private var email=""
    @State private var address=""
    @State private var note=""
    @State private var kind="purchase"
    @State private var amount=""
    @State private var date=Date()
    @State private var discipline="irrigation"
    @State private var userId=""
    @State private var people:[APIValue]=[]
    @State private var busy=false
    @State private var problem:String?
    @State private var scope=""
    @State private var receiptDrafts:[OfficeReceiptDraft]=[]
    @State private var entryCreated=false
    var body:some View{
        NavigationStack{Form{
            if inquiries{
                TextField("Jméno zákazníka",text:$title)
                TextField("Telefon",text:$phone).keyboardType(.phonePad)
                TextField("E-mail",text:$email).keyboardType(.emailAddress).textInputAutocapitalization(.never)
                TextField("Adresa realizace",text:$address)
                TextField("Popis poptávky",text:$note,axis:.vertical).lineLimit(4...8)
            }else{
                Picker("Druh",selection:$kind){if store.manager{Text("Příjem").tag("income");Text("Výdaj").tag("expense");Text("Záloha").tag("advance")};Text("Nákup").tag("purchase")}
                TextField("Název",text:$title)
                TextField("Částka v Kč",text:$amount).keyboardType(.decimalPad)
                DatePicker("Datum",selection:$date,displayedComponents:.date)
                if store.manager && ["purchase","advance"].contains(kind){
                    Picker("Pracovník",selection:$userId){Text("Já").tag("");ForEach(people,id:\.id){Text($0.title).tag($0.id)}}
                }
                TextField("Poznámka",text:$note,axis:.vertical)
            }
            if !inquiries && ["purchase","expense"].contains(kind){
                Section("Účtenky"){OfficeReceiptPicker(store:store,drafts:$receiptDrafts).disabled(busy)}
            }
            if !store.me["workspace"].isNull{
                Picker("Obor",selection:$discipline){ForEach(store.me["workspace"]["disciplines"].array.map(\.string),id:\.self){key in Text(key=="garden" ? "Garden":"Závlaha").tag(key)}}
            }
            if let problem{Text(problem).foregroundStyle(.red)}
            if busy{ProgressView()}
        }.disabled(busy).navigationTitle(inquiries ? "Nová poptávka":"Nový finanční záznam")
        .toolbar{ToolbarItem(placement:.cancellationAction){Button("Zrušit"){dismiss()}.disabled(busy)};ToolbarItem(placement:.confirmationAction){Button("Uložit"){Task{await save()}}.disabled(busy || title.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)}}
        .task{scope=store.scope;if let first=store.me["workspace"]["disciplines"].array.first{discipline=first.string};if store.manager && !inquiries{do{let result=try await store.officeRead("/api/jobs/people");guard scope==store.scope else{return};people=result["people"].array}catch{problem=error.localizedDescription}}}
        .onChange(of:store.scope){_,_ in dismiss()}
        }
    }
    private func save()async{
        guard scope==store.scope,store.online,!store.isRolePreview else{return}
        busy=true;defer{busy=false}
        do{
            var payload:APIValue = .object(["version":.n(0),"discipline":.s(discipline)])
            if inquiries{
                payload=payload.merged(["name":.s(title),"phone":.s(phone),"email":.s(email),"address":.s(address),"description":.s(note)])
            }else{
                let normalized=amount.trimmingCharacters(in:.whitespacesAndNewlines).replacingOccurrences(of:",",with:".")
                guard let decimal=Decimal(string:normalized,locale:Locale(identifier:"en_US_POSIX")),decimal>0,decimal<=1_000_000_000 else{throw APIError.local("Zadejte platnou částku.")}
                let minor=decimal*100
                var rounded=Decimal(),source=minor;NSDecimalRound(&rounded,&source,0,.plain)
                guard rounded==minor else{throw APIError.local("Částka může mít nejvýše dvě desetinná místa.")}
                payload=payload.merged(["kind":.s(kind),"title":.s(title),"amountMinor":.number(NSDecimalNumber(decimal:rounded).doubleValue),"date":.s(DiaryDate.iso(date)),"note":.s(note),"userId":.s(userId)])
            }
            if !entryCreated{
                _=try await store.write((inquiries ? "/api/inquiries/":"/api/finances/")+id,method:"PUT",body:payload)
                guard scope==store.scope else{return};entryCreated=true
            }
            if !inquiries{
                for draft in receiptDrafts where ["purchase","expense"].contains(kind){
                    guard scope==store.scope else{return}
                    try await store.upload("/api/finances/"+id+"/receipts/"+draft.id,bytes:draft.data,type:"image/jpeg")
                    guard scope==store.scope else{return}
                    receiptDrafts.removeAll{$0.id==draft.id}
                }
            }
            guard scope==store.scope else{return};dismiss()
        }catch{if scope==store.scope{problem=error.localizedDescription}}
    }
}
