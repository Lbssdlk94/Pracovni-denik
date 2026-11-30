import Foundation

// Presentation decisions only. Every mutation is still authorized and versioned by the API.
enum APIJobPrimaryAction: String {
    case departure, start, complete, stopWork
    var title: String {
        switch self { case .departure: return "Jsem na cestě"; case .start: return "Probíhá"; case .complete: return "Hotovo";case .stopWork:return "Ukončit moji práci" }
    }
    var symbol: String {
        switch self { case .departure: return "location"; case .start: return "play.fill"; case .complete: return "checkmark";case .stopWork:return "stop.fill" }
    }
    var targetStatus: String? {
        switch self { case .departure: return nil; case .start: return "in_progress"; case .complete: return "done";case .stopWork:return nil }
    }
}
struct APIJobStatusRequest:Identifiable {
    let id=UUID()
    let targetStatus:String?
}
enum APIJobWorkflow {
    static func diaryRole(_ role:String)->Bool{["owner","administrator","admin","worker","reader"].contains(role)}
    static func canWriteDiary(_ job:APIValue,userID:String,role:String,preview:Bool)->Bool{
        !preview && diaryRole(role) && !userID.isEmpty && !job["cancelled"].bool && (["owner","administrator","admin"].contains(role) || job["assignedTo"].string==userID || job["assignedTos"].array.contains(.s(userID)))
    }
    static func isDiaryWrite(path:String,method:String,role:String)->Bool{
        method=="PUT" && diaryRole(role) && path.range(of:"^/api/jobs/[-\\w]{1,100}/diary/(?:[-\\w]{1,100}|photos/[-\\w]{1,100})$",options:.regularExpression) != nil
    }
    static func primary(_ job: APIValue, travelEnabled: Bool) -> APIJobPrimaryAction? {
        guard !job["cancelled"].bool else { return nil }
        if !job["myTime"].isNull,["on_way","in_progress"].contains(job["status"].string){let active=job["myTime"]["active"];return active["jobId"].string==job.id && active["kind"].string=="work" ? .stopWork : .start}
        switch job["status"].string {
        case "planned": return travelEnabled ? .departure : .start
        case "on_way": return .start
        case "in_progress": return .complete
        default: return nil
        }
    }
    static func requiresCompletionProtocol(_ job: APIValue) -> Bool {
        !job["servicePeriodId"].string.isEmpty
    }

    static func canFinish(_ job: APIValue, userID: String, writer: Bool, manager: Bool) -> Bool {
        canWork(job, userID: userID, writer: writer, manager: manager)
            && !["archived", "cancelled"].contains(APIJobsPresentation.workPhase(job))
            && ["planned", "on_way", "in_progress", "incomplete"].contains(job["status"].string)
            && (manager || job["serviceApproval"].isNull || job["serviceApproval"].string == "confirmed")
    }

    static func canWork(_ job: APIValue, userID: String, writer: Bool, manager: Bool) -> Bool {
        writer && !userID.isEmpty && !job["cancelled"].bool && (manager || job["assignedTo"].string == userID || job["assignedTos"].array.contains(.s(userID)))
    }
    static func canDeleteDiary(_ entry: APIValue, role: String, preview: Bool) -> Bool {
        !preview && ["owner", "administrator"].contains(role) && entry["canDelete"].bool && !entry["pending"].bool
    }
    static func diaryDeleteBody(_ entry: APIValue, operationID: String) -> APIValue {
        .object(["version": entry["version"], "operationId": .s(operationID), "confirm": .s("DELETE_JOB_DIARY_ENTRY")])
    }
    static func diaryEntries(_ saved: [APIValue], pending: [APIValue]) -> [APIValue] {
        var unique = Dictionary(saved.map { ($0.id, $0) }, uniquingKeysWith: { _, new in new })
        for row in pending { unique[row.id] = row }
        return unique.values.sorted { ($0["date"].string, $0.id) > ($1["date"].string, $1.id) }
    }
}

enum APIPhotoPaths {
    static func content(path: String, file: APIValue, jobGallery: Bool) -> String {
        jobGallery ? path + "/" + file.id + "/content" : path + "/photos/" + file.id
    }
    static func preview(_ photo: APIValue) -> String {
        photo["previewUrl"].string.isEmpty ? photo["url"].string : photo["previewUrl"].string
    }
    static func removalConfirmation(_ photo: APIValue) -> String {
        photo["storage"].string == "app" ? "REMOVE_APP_GALLERY_PHOTO" : "TRASH_GOOGLE_DRIVE_PHOTO"
    }
}
