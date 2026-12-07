import SwiftUI
import CoreLocation
import MapKit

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
enum APIAttendanceWorkflow {
    @MainActor static func punch(store:APIStore,activeShift:APIValue,location:APILocation,operationID:String,offline:Bool=false,at:Double?=nil)async throws {
        try store.requireLiveRole()
        guard store.online || offline else{throw APIError.local("Příchod a odchod zaznamenejte s připojením, aby se uložil správný čas.")}
        let scope=store.scope
        store.beginEdit();defer{store.endEdit()}
        let position=store.enabled("location") && store.online ? await location.capture() : nil
        guard scope==store.scope else{throw APIError.local("Účet nebo oprávnění se změnily.")}
        var input=APIValue.object(["mutationId":.s(operationID),"kind":.s(activeShift.isNull ? "arrival" : "departure"),"gpsStatus":.s(!store.enabled("location") ? "disabled" : store.online ? location.status : "unavailable"),"position":APILocation.json(position)])
        if offline{input["at"] = .number((at ?? Date().timeIntervalSince1970*1000).rounded())}
        if !activeShift.isNull{input["shiftId"]=activeShift["id"];input["version"]=activeShift["version"]}
        _ = try await store.write("/api/attendance/punch",method:"POST",body:input,offline:offline,operationID:operationID,dependsOn:offline ? store.outbox.filter{$0.state=="pending" && ($0.path.hasPrefix("/api/attendance/") || $0.path.hasSuffix("/time/actions"))}.map(\.id) : [])
    }
}
enum APIAttendanceActions {
    static func correction(_ shift:APIValue,remove:Bool)->APIDomainAction{APIDomainAction(title:remove ? "Žádost o smazání" : "Oprava docházky",path:"/api/attendance/corrections",fields:[.field("reason","Důvod",.notes,true)],value:.object(["id":.s(UUID().uuidString),"kind":.s(remove ? "delete" : "edit"),"shiftId":.s(shift.id),"version":shift["version"],"userId":shift["userId"],"startAt":shift["startAt"].isNull ? .number(Date().timeIntervalSince1970*1000) : shift["startAt"],"endAt":shift["endAt"],"reason":.s("")]))}
    static func review(_ c:APIValue,approve:Bool)->APIDomainAction{APIDomainAction(title:approve ? "Schválit opravu" : "Zamítnout opravu",path:"/api/attendance/corrections/"+c.id+"/review",fields:[.field("note","Poznámka správce",.notes)],value:.object(["decision":.s(approve ? "approve" : "reject"),"kind":c["kind"],"note":.s("")]),confirmation:c["userName"].string+"\n"+c["reason"].string)}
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
    @State private var busy=false
    var correction:Bool{action.path=="/api/attendance/corrections" && action.value["kind"].string=="edit"}
    var body:some View{NavigationStack{Form{if correction{DatePicker("Příchod",selection:$start);Toggle("Směna má odchod",isOn:$closed);if closed{DatePicker("Odchod",selection:$end)}};APIFieldsView(fields:action.fields,value:$value);if let message=action.confirmation{Text(message)};if let problem{Text(problem).foregroundStyle(DiaryStyle.warning)};Button("Potvrdit"){Task{guard !busy else{return};busy=true;defer{busy=false};do{var body=value;if correction{body["startAt"] = .number((start.timeIntervalSince1970*1000).rounded());body["endAt"] = closed ? .number((end.timeIntervalSince1970*1000).rounded()) : .null};_=try await store.write(action.path,method:action.method,body:body,offline:correction,operationID:correction ? body["id"].string : nil);dismiss()}catch{problem=error.localizedDescription}}}.disabled(busy || store.isRolePreview)}.environment(\.locale,Locale(identifier:"cs_CZ")).environment(\.timeZone,APIAttendanceLogic.calendar.timeZone).navigationTitle(action.title).toolbar{ToolbarItem(placement:.cancellationAction){Button("Zavřít"){dismiss()}}}}.task{value=action.value;start=Date(timeIntervalSince1970:value["startAt"].double/1000);end=value["endAt"].isNull ? Date() : Date(timeIntervalSince1970:value["endAt"].double/1000);closed = !value["endAt"].isNull}}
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
