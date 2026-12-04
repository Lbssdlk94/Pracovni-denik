import SwiftUI
import CoreLocation
import MapKit
import UniformTypeIdentifiers

@MainActor
final class APILocation:NSObject,ObservableObject,@preconcurrency CLLocationManagerDelegate {
    @Published var position:CLLocation?
    @Published var status="unavailable"
    private let manager=CLLocationManager()
    private var continuation:CheckedContinuation<CLLocation?,Never>?
    private var timeout:Task<Void,Never>?
    override init(){super.init();manager.delegate=self;manager.desiredAccuracy=kCLLocationAccuracyHundredMeters}
    func capture()async->CLLocation?{
        guard continuation==nil else{return nil}
        return await withCheckedContinuation{continuation=$0;timeout=Task{try? await Task.sleep(for:.seconds(12));if !Task.isCancelled{finish(nil,status:"timeout")}};switch manager.authorizationStatus{case .notDetermined:manager.requestWhenInUseAuthorization();case .authorizedWhenInUse,.authorizedAlways:manager.requestLocation();default:finish(nil,status:"denied")}}

    }
    func finish(_ p:CLLocation?,status:String){position=p;self.status=status;timeout?.cancel();timeout=nil;continuation?.resume(returning:p);continuation=nil}
    func locationManagerDidChangeAuthorization(_ manager:CLLocationManager){guard continuation != nil else{return};if [.authorizedWhenInUse,.authorizedAlways].contains(manager.authorizationStatus){manager.requestLocation()}else if manager.authorizationStatus != .notDetermined{finish(nil,status:"denied")}}
    func locationManager(_ manager:CLLocationManager,didUpdateLocations locations:[CLLocation]){finish(locations.last,status:"captured")}
    func locationManager(_ manager:CLLocationManager,didFailWithError error:Error){finish(nil,status:"unavailable")}
    static func json(_ location:CLLocation?)->APIValue{location.map{.object(["latitude":.number($0.coordinate.latitude),"longitude":.number($0.coordinate.longitude),"accuracy":.number(max(0,$0.horizontalAccuracy))])} ?? .null}
}
struct APIAttendanceView:View {
    @ObservedObject var store:APIStore
    @StateObject private var location=APILocation()
    @State private var month=""
    @State private var selectedUser=""
    @State private var data:APIValue = .null
    @State private var problem:String?
    @State private var busy=false
    @State private var punchID=UUID().uuidString
    @State private var action:APIDomainAction?
    @State private var exportOpen=false
    @State private var exportDocument=AttendanceCSVDocument()
    private var key:String{month+selectedUser+store.scope+store.revision.uuidString}
    var body:some View{List{
        Section("Moje dnešní docházka"){
            Text(data["activeShift"].isNull ? "Práce není zahájená" : "V práci od "+Self.time(data["activeShift"]["startAt"]))
            Button(data["activeShift"].isNull ? "Zaznamenat příchod" : "Zaznamenat odchod"){Task{await punch()}}.buttonStyle(.borderedProminent).disabled(busy || data.isNull || !store.online || !store.writer || store.isRolePreview).frame(minHeight:44)
            if !data["overview"].isNull {
                LabeledContent("Dnes odpracováno",value:Self.hours(data["overview"]["todayMs"].double))
                LabeledContent("Tento měsíc",value:Self.hours(data["overview"]["monthMs"].double))
            }
        }
        Section{TextField("Měsíc RRRR-MM",text:$month).textInputAutocapitalization(.never);if store.manager{Picker("Pracovník",selection:$selectedUser){Text("Všichni").tag("all");ForEach(Array(data["employees"].array.enumerated()),id:\.offset){_,p in Text(p["name"].string).tag(p.id)}}}}
        if !data.isNull {
            Section("Měsíční výkaz") {
                LabeledContent("Uzavřené směny",value:Self.hours(data["summary"].array.reduce(0){$0+$1["durationMs"].double}))
                Text("Neukončené směny a čekající opravy nejsou součástí výkazu.").font(.caption).foregroundStyle(.secondary)
                if store.manager && selectedUser == "all" {
                    ForEach(Array(data["summary"].array.enumerated()),id:\.offset){_,row in
                        LabeledContent(row["userName"].string,value:Self.hours(row["durationMs"].double))
                    }
                }
                Button("Exportovat výkaz CSV"){exportDocument=AttendanceCSVDocument(text:Self.csv(month:data["month"].string,rows:data["summary"].array));exportOpen=true}
            }
        }
        Section("Pracovní dny"){
            ForEach(Array(data["shifts"].array.enumerated()),id:\.offset){_,shift in
                NavigationLink{List{Text(shift["userName"].string).font(.headline);Text(Self.date(shift["startAt"]));Text(Self.time(shift["startAt"])+"–"+(shift["endAt"].isNull ? "dosud" : Self.time(shift["endAt"])));DisclosureGroup("Poloha a podrobnosti"){if store.manager{APIDataPairs(value:shift["startPosition"],labels:["latitude":"Zeměpisná šířka","longitude":"Zeměpisná délka","accuracy":"Přesnost (m)"]);APIDataPairs(value:shift["endPosition"],labels:["latitude":"Odchod – šířka","longitude":"Odchod – délka"])};Text("GPS příchodu: "+shift["startGpsStatus"].string);Text("GPS odchodu: "+shift["endGpsStatus"].string)};Button("Navrhnout opravu"){action=correction(shift,remove:false)};Button("Požádat o smazání",role:.destructive){action=correction(shift,remove:true)}}.navigationTitle("Pracovní den")} label:{VStack(alignment:.leading,spacing:5){Text(Self.date(shift["startAt"])).font(.headline);Text(Self.time(shift["startAt"])+"–"+(shift["endAt"].isNull ? "dosud" : Self.time(shift["endAt"]))).font(.subheadline);if store.manager{Text(shift["userName"].string).font(.caption).foregroundStyle(.secondary)}}.padding(.vertical,6)}
            }
            Button("Doplnit chybějící den"){action=correction(.object(["id":.s(UUID().uuidString),"version":.n(0),"userId":.s(store.userID)]),remove:false)}
        }
        if store.manager && !data["pendingCorrections"].array.isEmpty{Section("Čeká na schválení"){ForEach(Array(data["pendingCorrections"].array.enumerated()),id:\.offset){_,c in VStack(alignment:.leading){Text(c["userName"].string).font(.headline);Text(c["reason"].string);HStack{Button("Schválit"){action=review(c,approve:true)};Button("Zamítnout"){action=review(c,approve:false)}}}}}}
        let history=data["corrections"].array.filter{$0["status"].string != "pending"}
        if !history.isEmpty {
            Section("Vyřízené opravy") {
                ForEach(Array(history.enumerated()),id:\.offset){_,row in
                    VStack(alignment:.leading,spacing:4){Text(row["userName"].string).font(.headline);Text(row["reason"].string);Text(["approved":"Schváleno","rejected":"Zamítnuto"][row["status"].string] ?? row["status"].string).font(.caption).foregroundStyle(.secondary)}
                }
            }
        }
        if let problem{Text(problem).foregroundStyle(DiaryStyle.warning)}
    }.navigationTitle("Docházka").listStyle(.insetGrouped).scrollContentBackground(.hidden).background(DiaryStyle.background)
        .task(id:key){if month.isEmpty{month=String(store.today.prefix(7));selectedUser=store.userID};await load()}.refreshable{await store.resume();await load()}
        .sheet(item:$action){APIAttendanceAction(store:store,action:$0)}
        .fileExporter(isPresented:$exportOpen,document:exportDocument,contentType:.commaSeparatedText,defaultFilename:"dochazka-"+month){result in if case .failure(let error)=result{problem=error.localizedDescription}}
    }
    static func hours(_ milliseconds:Double)->String{let minutes=Int(max(0,milliseconds)/60000);return String(format:"%d h %02d min",minutes/60,minutes%60)}
    static func csv(month:String,rows:[APIValue])->String {
        func cell(_ raw:String)->String {
            let safe=raw.first.map{"=+@-\t\r\n".contains($0)} == true ? "\u{27}"+raw : raw
            return "\"" + safe.replacingOccurrences(of:"\"",with:"\"\"") + "\""
        }
        let header=["Měsíc","Kolega","Odpracováno","Hodiny (desetinně)","Ukončené směny","Neukončené směny"]
        let values=rows.map{row in [month,row["userName"].string,hours(row["durationMs"].double),String(format:"%.2f",locale:Locale(identifier:"en_US_POSIX"),row["durationMs"].double/3600000).replacingOccurrences(of:".",with:","),row["closedShifts"].string,row["openShifts"].string]}
        return "\u{FEFF}"+([header]+values).map{$0.map(cell).joined(separator:";")}.joined(separator:"\r\n")+"\r\n"
    }
    static func time(_ value:APIValue)->String{guard !value.isNull else{return ""};let f=DateFormatter();f.timeZone=TimeZone(identifier:"Europe/Prague");f.dateFormat="HH:mm";return f.string(from:Date(timeIntervalSince1970:value.double/1000))}
    static func date(_ value:APIValue)->String{let f=DateFormatter();f.timeZone=TimeZone(identifier:"Europe/Prague");f.dateFormat="d. M. yyyy";return f.string(from:Date(timeIntervalSince1970:value.double/1000))}
    func load()async{do{data=try await store.get("/api/attendance?month="+month+"&userId="+(selectedUser.isEmpty ? store.userID : selectedUser));problem=nil}catch{problem=error.localizedDescription}}
    func punch()async{guard !busy,!data.isNull,store.writer,!store.isRolePreview,store.online else{problem="Příchod a odchod zaznamenejte s připojením, aby se uložil správný čas.";return};busy=true;defer{busy=false};do{let p=store.enabled("location") ? await location.capture() : nil;var body=APIValue.object(["mutationId":.s(punchID),"kind":.s(data["activeShift"].isNull ? "arrival" : "departure"),"gpsStatus":.s(store.enabled("location") ? location.status : "disabled"),"position":APILocation.json(p)]);if !data["activeShift"].isNull{body["shiftId"]=data["activeShift"]["id"];body["version"]=data["activeShift"]["version"]};_=try await store.write("/api/attendance/punch",method:"POST",body:body);punchID=UUID().uuidString;await load()}catch{problem=error.localizedDescription}}
    func correction(_ shift:APIValue,remove:Bool)->APIDomainAction{APIDomainAction(title:remove ? "Žádost o smazání" : "Oprava docházky",path:"/api/attendance/corrections",fields:[.field("reason","Důvod",.notes,true)],value:.object(["id":.s(UUID().uuidString),"kind":.s(remove ? "delete" : "edit"),"shiftId":.s(shift.id),"version":shift["version"],"userId":shift["userId"],"startAt":shift["startAt"].isNull ? .number(Date().timeIntervalSince1970*1000) : shift["startAt"],"endAt":shift["endAt"],"reason":.s("")]))}
    func review(_ c:APIValue,approve:Bool)->APIDomainAction{APIDomainAction(title:approve ? "Schválit opravu" : "Zamítnout opravu",path:"/api/attendance/corrections/"+c.id+"/review",fields:[.field("note","Poznámka správce",.notes)],value:.object(["decision":.s(approve ? "approve" : "reject"),"kind":c["kind"],"note":.s("")]),confirmation:c["userName"].string+"\n"+c["reason"].string)}
}
struct AttendanceCSVDocument:FileDocument {
    static var readableContentTypes:[UTType]{[.commaSeparatedText]}
    var text:String=""
    init(text:String=""){self.text=text}
    init(configuration:ReadConfiguration)throws{guard let bytes=configuration.file.regularFileContents,let decoded=String(data:bytes,encoding:.utf8) else{throw CocoaError(.fileReadCorruptFile)};text=decoded}
    func fileWrapper(configuration:WriteConfiguration)throws->FileWrapper{FileWrapper(regularFileWithContents:Data(text.utf8))}
}
struct APIAttendanceAction:View {
    @ObservedObject var store:APIStore
    let action:APIDomainAction
    @Environment(\.dismiss) private var dismiss
    @State private var value:APIValue = .null
    @State private var start=Date()
    @State private var end=Date()
    @State private var closed=true
    @State private var problem:String?
    var correction:Bool{action.path=="/api/attendance/corrections" && action.value["kind"].string=="edit"}
    var body:some View{NavigationStack{Form{if correction{DatePicker("Příchod",selection:$start);Toggle("Směna má odchod",isOn:$closed);if closed{DatePicker("Odchod",selection:$end)}};APIFieldsView(fields:action.fields,value:$value);if let message=action.confirmation{Text(message)};if let problem{Text(problem).foregroundStyle(DiaryStyle.warning)};Button("Potvrdit"){Task{do{var body=value;if correction{body["startAt"] = .number((start.timeIntervalSince1970*1000).rounded());body["endAt"] = closed ? .number((end.timeIntervalSince1970*1000).rounded()) : .null};_=try await store.write(action.path,method:action.method,body:body);dismiss()}catch{problem=error.localizedDescription}}}}.navigationTitle(action.title).toolbar{ToolbarItem(placement:.cancellationAction){Button("Zavřít"){dismiss()}}}}.task{value=action.value;start=Date(timeIntervalSince1970:value["startAt"].double/1000);end=value["endAt"].isNull ? Date() : Date(timeIntervalSince1970:value["endAt"].double/1000);closed = !value["endAt"].isNull}}
}


struct OverviewAttendanceCard:View {
    @ObservedObject var store:APIStore
    @StateObject private var location=APILocation()
    @State private var data:APIValue = .null
    @State private var ready=false
    @State private var busy=false
    @State private var problem:String?
    @State private var mutationID=UUID().uuidString
    private var active:Bool{ready && !data["activeShift"].isNull}
    var body:some View {
        VStack(alignment:.leading,spacing:12){
            HStack{Image(systemName:"clock").font(.title2).foregroundStyle(DiaryStyle.accent);VStack(alignment:.leading){Text("Moje docházka").font(.headline);Text("Evidence pracovní doby").font(.caption).foregroundStyle(.secondary)};Spacer();Text(!ready ? "Načítání" : active ? "V práci" : "Mimo práci").font(.caption.bold()).padding(8).background(DiaryStyle.soft,in:Capsule())}
            HStack{
                Button{Task{await punch()}}label:{VStack(spacing:4){Label("PŘÍCHOD",systemImage:"rectangle.portrait.and.arrow.right").font(.caption.bold());if active{Text(APIAttendanceView.time(data["activeShift"]["startAt"])).font(.subheadline)}}.frame(maxWidth:.infinity,minHeight:52).foregroundStyle(active ? DiaryStyle.accent : .white).background(active ? DiaryStyle.soft : DiaryStyle.actionFill,in:RoundedRectangle(cornerRadius:14))}.disabled(!ready || busy || active || !store.writer)
                Button{Task{await punch()}}label:{Label("ODCHOD",systemImage:"rectangle.portrait.and.arrow.right").font(.caption.bold()).frame(maxWidth:.infinity,minHeight:52).foregroundStyle(active ? .white : DiaryStyle.accent).background(active ? DiaryStyle.actionFill : DiaryStyle.soft,in:RoundedRectangle(cornerRadius:14))}.disabled(!ready || busy || !active || !store.writer)
            }.buttonStyle(.plain)
            if ready && !data["overview"].isNull {
                HStack{VStack(alignment:.leading){Text("Dnes odpracováno").font(.caption).foregroundStyle(.secondary);Text(APIAttendanceView.hours(data["overview"]["todayMs"].double)).font(.headline)};Spacer();VStack(alignment:.leading){Text("Tento měsíc").font(.caption).foregroundStyle(.secondary);Text(APIAttendanceView.hours(data["overview"]["monthMs"].double)).font(.headline)}}
            }
            if let problem{Text(problem).font(.caption).foregroundStyle(DiaryStyle.warning)}
        }.diaryCard().task(id:store.scope+store.revision.uuidString){await load()}
    }
    private func load()async{
        ready=false
        let scope=store.scope
        do{let result=try await store.get("/api/attendance?month="+String(store.today.prefix(7))+"&userId="+store.userID);guard scope==store.scope else{return};data=result;ready=true;problem=nil}catch{problem=error.localizedDescription}
    }
    private func punch()async{
        guard ready,!busy,store.writer,store.online else{problem="Pro záznam docházky je potřeba připojení.";return}
        busy=true;defer{busy=false}
        let scope=store.scope
        let p=store.enabled("location") ? await location.capture() : nil
        guard scope==store.scope else{return}
        var body=APIValue.object(["mutationId":.s(mutationID),"kind":.s(active ? "departure" : "arrival"),"gpsStatus":.s(store.enabled("location") ? location.status : "disabled"),"position":APILocation.json(p)])
        if active{body["shiftId"]=data["activeShift"]["id"];body["version"]=data["activeShift"]["version"]}
        do{_=try await store.write("/api/attendance/punch",method:"POST",body:body);mutationID=UUID().uuidString;await load()}catch{problem=error.localizedDescription;ready=false}
    }
}
