import AppIntents
import WidgetKit
import SwiftUI
#if !DIARY_WIDGET_EXTENSION
import CoreLocation
import UIKit
#endif

// AppIntent is compiled in the app target as well, so credentials remain
// in the existing app Keychain. No session token is copied into the widget.
struct DiaryPunchIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Zaznamenat docházku"
    static var openAppWhenRun = false
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
    @Parameter(title: "Příchod") var arrival: Bool
    init() {}
    init(arrival: Bool) { self.arrival = arrival }
    @MainActor func perform() async throws -> some IntentResult & ProvidesDialog {
        #if DIARY_WIDGET_EXTENSION
        return .result(dialog: "Otevřete Pracovní deník a ověřte přihlášení.")
        #else
        try await DiaryWidgetService.punch(arrival: arrival)
        WidgetCenter.shared.reloadAllTimelines()
        return .result(dialog: "Docházka byla uložena.")
        #endif
    }
}
struct DiaryJobIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Pracovní akce zakázky"
    static var openAppWhenRun = false
    static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
    @Parameter(title:"Zakázka") var jobID:String
    @Parameter(title:"Výjezd") var travel:Bool
    init(){}
    init(jobID:String,travel:Bool){self.jobID=jobID;self.travel=travel}
    @MainActor func perform() async throws -> some IntentResult & ProvidesDialog {
        #if DIARY_WIDGET_EXTENSION
        return .result(dialog: "Otevřete Pracovní deník a ověřte přihlášení.")
        #else
        try await DiaryWidgetService.jobAction(jobID:jobID,travel:travel)
        return .result(dialog:"Pracovní akce byla uložena.")
        #endif
    }
}
enum DiaryIntentError: LocalizedError {
    case unavailable
    var errorDescription: String? { "Otevřete Pracovní deník a ověřte přihlášení." }
}
#if !DIARY_WIDGET_EXTENSION
@MainActor
enum DiaryWidgetService {
    static weak var store: APIStore?
    static var busy = false
    static var lastRefresh = Date.distantPast
    static func refresh(_ current: APIStore, force: Bool = false) async {
        let now = Date()
        guard !current.fixture, current.authenticated, current.online, current.enabled("attendance"), !current.isRolePreview, current.writer, current.outbox.isEmpty else {
            DiaryWidgetState.publish(nil); return
        }
        guard force || now.timeIntervalSince(lastRefresh) >= 60 else{return}
        lastRefresh=now
        let ticket = current.generation
        do {
            let response = try await current.transport.request("/api/attendance?month=" + String(current.today.prefix(7)) + "&userId=" + current.userID)
            guard ticket == current.generation, current.authenticated else { return }
            var state=DiaryWidgetState(checkedAt:Date(),working:!response["activeShift"].isNull,canPunch:current.writer && (!current.enabled("location") || CLLocationManager().authorizationStatus == .authorizedAlways))
            if state.working,current.enabled("jobs"),let overview=try? await current.transport.request("/api/overview?mode=personal") {
                if let job=eligibleJob(overview,userID:current.userID) {
                    let active=overview["myState"]["active"]
                    state.jobID=job.id
                    state.canTravel=current.enabled("jobTravel") && active.isNull && job["status"].string=="planned"
                    state.canStart=(active.isNull || (active["jobId"].string==job.id && active["kind"].string=="travel"))
                }
            }
            guard ticket==current.generation,current.authenticated,current.online,!current.isRolePreview,current.outbox.isEmpty else{return}
            DiaryWidgetState.publish(state)
        } catch { if ticket == current.generation { DiaryWidgetState.publish(nil) } }
    }
    private static func eligibleJob(_ overview:APIValue,userID:String)->APIValue? {
        let active=overview["myState"]["active"]
        func eligible(_ job:APIValue)->Bool {
            !job.id.isEmpty && ["planned","on_way","in_progress"].contains(job["status"].string) && (job["assignedTo"].string==userID || job["assignedTos"].array.contains(.s(userID)))
        }
        if !active.isNull {
            let job=overview["currentJob"]
            return job.id==active["jobId"].string && eligible(job) ? job : nil
        }
        guard !overview["todayTruncated"].bool else{return nil}
        let jobs=overview["todayJobs"].array.filter(eligible)
        return jobs.count==1 ? jobs.first : nil
    }
    static func jobAction(jobID:String,travel:Bool)async throws {
        guard !busy,let current=store else{throw DiaryIntentError.unavailable}
        busy=true;defer{busy=false}
        await current.start()
        guard current.authenticated,current.online,current.writer,!current.isRolePreview,!current.editing,!current.fixture,current.outbox.isEmpty,current.enabled("jobs"),current.enabled("attendance") else{throw DiaryIntentError.unavailable}
        let scope=current.scope
        let live=try await current.transport.request("/api/me")
        guard live["user"]["id"].string==current.userID,live["permissions"]["write"].bool,live["features"]["jobs"].bool,live["features"]["attendance"].bool,(!travel || live["features"]["jobTravel"].bool) else{throw DiaryIntentError.unavailable}
        let overview=try await current.transport.request("/api/overview?mode=personal")
        guard !overview["attendance"]["activeShift"].isNull,let job=eligibleJob(overview,userID:current.userID),job.id==jobID else{throw APIError.local("Vyberte aktuální zakázku v aplikaci.")}
        let snapshot=try await current.transport.request("/api/jobs/"+jobID+"/time")
        guard let state=snapshot["states"].array.first(where:{$0["userId"].string==current.userID && $0["assigned"].bool}),scope==current.scope,current.authenticated,!current.isRolePreview,!current.editing,current.outbox.isEmpty else{throw DiaryIntentError.unavailable}
        let active=state["active"]
        guard travel ? (active.isNull && job["status"].string=="planned") : (active.isNull || (active["jobId"].string==jobID && active["kind"].string=="travel")) else{throw APIError.local("Pracovní stav se změnil. Otevřete aplikaci.")}
        let op=UUID().uuidString
        let body:APIValue = .object(["operationId":.s(op),"action":.s(travel ? "travel":"work"),"at":.number((Date().timeIntervalSince1970*1000).rounded(.down)),"workers":.array([.object(["userId":.s(current.userID),"version":state["version"]])]),"allowSwitch":.bool(false)])
        _=try await current.write("/api/jobs/"+jobID+"/time/actions",method:"POST",body:body,operationID:op)
        await refresh(current,force:true)
    }
    static func punch(arrival: Bool) async throws {
        guard !busy else { throw APIError.local("Probíhá předchozí operace.") }
        busy = true; defer { busy = false }
        guard let current = store else { throw DiaryIntentError.unavailable }
        await current.start()
        guard current.authenticated, current.online, current.writer,
              current.enabled("attendance"), !current.editing, !current.fixture, current.outbox.isEmpty else { throw DiaryIntentError.unavailable }
        try current.requireLiveRole()
        let scope = current.scope
        let live = try await current.transport.request("/api/me")
        guard live["user"]["id"].string == current.userID,
              live["permissions"]["write"].bool, live["user"]["role"].string != "reader",
              live["features"]["attendance"].bool else { throw DiaryIntentError.unavailable }
        let path = "/api/attendance?month=" + String(current.today.prefix(7)) + "&userId=" + current.userID
        let shift = try await current.transport.request(path)["activeShift"]
        guard shift.isNull == arrival, current.scope == scope, current.authenticated else {
            throw APIError.local("Docházka už má jiný stav. Ověřte ji v aplikaci.")
        }
        // Location collection is retained, including the existing permission
        // flow. Widget actions cannot prompt for new location authorization.
        let needsLocation = live["features"]["location"].bool
        let location = APILocation()
        if needsLocation {
            let authorization = CLLocationManager().authorizationStatus
            guard authorization == .authorizedAlways || (authorization == .authorizedWhenInUse && UIApplication.shared.applicationState == .active) else {
                throw APIError.local("Pro záznam polohy otevřete Pracovní deník.")
            }
        }
        guard current.scope == scope, current.authenticated, !current.isRolePreview, !current.editing else { throw DiaryIntentError.unavailable }
        try await APIAttendanceWorkflow.punch(store: current, activeShift: shift, location: location, operationID: UUID().uuidString)
        await refresh(current, force: true)
    }
}
#endif
