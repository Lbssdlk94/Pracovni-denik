import SwiftUI

struct APIAdvanceBalances:View {
    @ObservedObject var store:APIStore
    @State private var balances:[APIValue]=[]
    @State private var history:[APIValue]=[]
    @State private var loadedScope=""
    @State private var error:String?
    @State private var partial=false
    @State private var selection:APIValue?
    @State private var showEditor=false
    private var allowed:Bool{store.authenticated && store.online && !store.isRolePreview && (store.manager || store.role=="worker")}
    var body:some View {
        List{
            if !allowed{Text("Vyúčtování vyžaduje připojení a příslušné oprávnění.")}
            else if loadedScope==store.scope{
                if balances.isEmpty{Text("Dosud nejsou evidovány žádné zálohy ani nákupy.")}
                ForEach(balances,id:\.id){row in
                    Section{
                        LabeledContent("Poskytnuté zálohy",value:APIFormat.money(row["advances"]))
                        LabeledContent("Schválené nákupy",value:APIFormat.money(row["purchases"]))
                        LabeledContent("Vrácené peníze",value:APIFormat.money(row["returned"]))
                        LabeledContent("Proplacené nákupy",value:APIFormat.money(row["reimbursed"]))
                        LabeledContent("Čeká na schválení",value:APIFormat.money(row["pending"]))
                        let remaining=row["balance"].int
                        LabeledContent(remaining>=0 ? "Zbývá pracovníkovi":"Firma dluží pracovníkovi",value:APIFormat.money(.n(abs(remaining)))).font(.headline)
                        if store.manager && remaining != 0{
                            Button(remaining>0 ? "Zaznamenat vrácení peněz":"Proplatit nákup"){selection=row;showEditor=true}
                        }
                    }header:{Text(row["name"].string+" · "+(row["discipline"].string=="garden" ? "Garden":row["discipline"].string=="irrigation" ? "Závlaha":"Firma"))}
                }
                Section("Historie vyúčtování"){
                    ForEach(history,id:\.id){item in
                        VStack(alignment:.leading,spacing:4){
                            Text(item["direction"].string=="returned" ? "Vrácené peníze":"Proplacený nákup").font(.headline)
                            Text(APIFormat.money(item["amountMinor"])+" · "+DiaryDate.localized(item["date"].string))
                            if store.manager,let row=balances.first(where:{$0["userId"]==item["userId"] && $0["discipline"]==item["discipline"]}){Text(row["name"].string).font(.caption)}
                            if !item["note"].string.isEmpty{Text(item["note"].string).font(.caption)}
                        }
                    }
                    if history.isEmpty{Text("Žádné vyúčtování.").foregroundStyle(.secondary)}
                    if partial{Text("Zobrazeno posledních 500 vyúčtování.")}
                }
            }else if error==nil{ProgressView()}
            if let error{Text(error).foregroundStyle(.secondary)}
        }.navigationTitle("Vyúčtování záloh")
        .task(id:store.scope+"|"+store.revision.uuidString+"|"+String(store.online)){await load()}
        .refreshable{await load()}
        .sheet(isPresented:$showEditor){if let selection{APIAdvanceSettlementEditor(store:store,row:selection)}}
        .onChange(of:store.scope){_,_ in showEditor=false;selection=nil;balances=[];history=[];loadedScope=""}
    }
    private func load()async{
        loadedScope="";balances=[];history=[];error=nil
        guard allowed else{return}
        let scope=store.scope,ticket=store.generation
        do{
            let result=try await store.officeRead("/api/finances/balances")
            let log=try await store.officeRead("/api/finances/settlements")
            guard scope==store.scope,ticket==store.generation,allowed,!Task.isCancelled else{return}
            balances=result["balances"].array.sorted{$0["name"].string.localizedCompare($1["name"].string) == .orderedAscending}
            history=log["items"].array;partial=log["partial"].bool;loadedScope=scope
        }catch{if scope==store.scope && !Task.isCancelled{self.error=error.localizedDescription}}
    }
}

private struct APIAdvanceSettlementEditor:View {
    @ObservedObject var store:APIStore
    let row:APIValue
    @Environment(\.dismiss) private var dismiss
    @State private var id=UUID().uuidString
    @State private var amount=""
    @State private var date=Date()
    @State private var note=""
    @State private var busy=false
    @State private var error:String?
    @State private var scope=""
    private var remaining:Int{row["balance"].int}
    var body:some View{
        NavigationStack{
            Form{
                LabeledContent("Pracovník",value:row["name"].string)
                LabeledContent("Maximum",value:APIFormat.money(.n(abs(remaining))))
                TextField("Částka v Kč",text:$amount).keyboardType(.decimalPad)
                DatePicker("Datum",selection:$date,displayedComponents:.date).environment(\.timeZone,TimeZone(identifier:"Europe/Prague")!)
                TextField("Poznámka",text:$note,axis:.vertical)
                Text("Potvrďte až po skutečném předání peněz.").font(.caption).foregroundStyle(.secondary)
                if let error{Text(error).foregroundStyle(.red)}
                if busy{ProgressView()}
            }.disabled(busy).navigationTitle(remaining>0 ? "Vrácení peněz":"Proplacení nákupu")
            .toolbar{
                ToolbarItem(placement:.cancellationAction){Button("Zrušit"){dismiss()}.disabled(busy)}
                ToolbarItem(placement:.confirmationAction){Button("Potvrdit"){Task{await save()}}.disabled(busy)}
            }
            .task{scope=store.scope;amount=NSDecimalNumber(decimal:Decimal(abs(remaining))/100).stringValue.replacingOccurrences(of:".",with:",")}
            .onChange(of:store.scope){_,_ in dismiss()}
        }
    }
    private func save()async{
        guard !busy,scope==store.scope,store.online,store.manager,!store.isRolePreview else{return}
        busy=true;defer{busy=false}
        do{
            guard let decimal=Decimal(string:amount.trimmingCharacters(in:.whitespacesAndNewlines).replacingOccurrences(of:",",with:"."),locale:Locale(identifier:"en_US_POSIX")),decimal>0,decimal*100<=Decimal(abs(remaining)) else{throw APIError.local("Zadejte částku do výše aktuálního zůstatku.")}
            var source=decimal*100,rounded=Decimal();NSDecimalRound(&rounded,&source,0,.plain)
            guard rounded==source else{throw APIError.local("Částka může mít nejvýše dvě desetinná místa.")}
            let body:APIValue = .object(["id":.s(id),"userId":row["userId"],"discipline":row["discipline"],"direction":.s(remaining>0 ? "returned":"reimbursed"),"amountMinor":.n(NSDecimalNumber(decimal:rounded).intValue),"date":.s(DiaryDate.iso(date)),"note":.s(note)])
            _=try await store.write("/api/finances/settlements",method:"POST",body:body)
            guard scope==store.scope else{return};dismiss()
        }catch{if scope==store.scope{self.error=error.localizedDescription}}
    }
}
