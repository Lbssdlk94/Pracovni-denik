import SwiftUI

enum OfficePlanningMode: String, CaseIterable, Identifiable {
    case week = "jobWeek", day = "jobTimeline", load = "jobWorkload", table = "jobTable", backlog = "jobBacklog"
    var id: String { rawValue }
    var title: String {
        switch self { case .week: "Týden"; case .day: "Časová osa"; case .load: "Vytížení týmu"; case .table: "Tabulka"; case .backlog: "Fronta zakázek" }
    }
}

struct APIPlanningBoard: View {
    @ObservedObject var store: APIStore
    @State var mode: OfficePlanningMode
    @State private var day = Date()
    @State private var rows: [APIValue] = []
    @State private var people: [APIValue] = []
    @State private var query = ""
    @State private var loading = true
    @State private var problem = ""
    @State private var move: PlanningMove?
    private var canMove:Bool { store.manager && !store.isRolePreview && store.online }
    private func movable(_ job:APIValue)->Bool { canMove && ["planned","incomplete"].contains(job["status"].string) && APIJobsPresentation.scheduleDates(job).count<=1 && job["terms"].array.count<=1 }
    private var modes: [OfficePlanningMode] { OfficePlanningMode.allCases.filter { store.enabled($0.rawValue) && ($0 != .backlog || store.manager) } }
    private var days: [String] {
        var calendar = Calendar(identifier: .iso8601)
        calendar.timeZone = TimeZone(identifier: "Europe/Prague")!
        let offset = (calendar.component(.weekday, from: day) + 5) % 7
        return (0..<7).map { DiaryDate.shifted(DiaryDate.iso(day), days: $0 - offset) }
    }
    private var request: URLComponents {
        var url = URLComponents()
        url.path = mode == .backlog ? "/api/jobs/backlog" : "/api/jobs"
        var parameters = ["q":query]
        if mode != .backlog { parameters["state"] = "all"; parameters["order"] = "schedule" }
        if mode == .week || mode == .load { parameters["from"] = days.first; parameters["to"] = days.last }
        if mode == .day { let key = DiaryDate.iso(day); parameters["month"] = String(key.prefix(7)); parameters["day"] = key }
        url.queryItems = parameters.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
        return url
    }

    var body: some View {
        List {
            Section {
                Picker("Zobrazení", selection: $mode) { ForEach(modes) { Text($0.title).tag($0) } }
                if [.day,.week,.load].contains(mode) { DatePicker("Datum", selection: $day, displayedComponents: .date) }
            }
            if loading { ProgressView("Načítám plán…") }
            if !problem.isEmpty { Text(problem).foregroundStyle(.red) }
            if !loading && rows.isEmpty && problem.isEmpty { ContentUnavailableView("Žádné zakázky", systemImage: "calendar") }
            if mode == .week {
                ForEach(days, id: \.self) { key in
                    let visits = rows.filter { APIJobsPresentation.scheduleDates($0).contains(key) }
                    Section(DiaryDate.localized(key)) {
                        ForEach(visits, id: \.id) { jobRow($0) }
                        if canMove {
                            Label("Přetáhnout zakázku sem",systemImage:"arrow.down.to.line").font(.caption).foregroundStyle(.secondary)
                                .frame(maxWidth:.infinity,minHeight:38)
                                .dropDestination(for:String.self){ids,_ in
                                    guard ids.count==1,let job=rows.first(where:{$0.id==ids[0]}),movable(job),job["dueDate"].string != key else{return false}
                                    move=PlanningMove(job:job,date:key);return true
                                }
                        }
                    }
                }
            } else if mode == .load || mode == .day {
                let ids = Array(Set(rows.flatMap { assigned($0) } + (store.manager ? people.map(\.id) : []))).sorted()
                ForEach(ids, id: \.self) { id in
                    let visits = rows.filter { assigned($0).contains(id) }
                    Section(people.first(where: { $0.id == id })?.title ?? (id == store.userID ? store.me["user"]["name"].string : id.isEmpty ? "Bez přiřazení" : "Přiřazený kolega")) {
                        if mode == .load {
                            let total = visits.reduce(0) { sum, job in sum + job["estimatedMinutes"].int * max(1, APIJobsPresentation.scheduleDates(job).filter { days.contains($0) }.count) }
                            LabeledContent("Naplánováno", value: "\(total / 60) h \(total % 60) min")
                            if visits.contains(where: { $0["estimatedMinutes"].isNull }) { Text("Část návštěv nemá zadanou délku.").font(.caption).foregroundStyle(.secondary) }
                        }
                        ForEach(visits, id: \.id) { jobRow($0) }
                    }
                }
            } else { ForEach(rows, id: \.id) { jobRow($0) } }
        }
        .navigationTitle("Plánování").navigationBarTitleDisplayMode(.inline)
        .searchable(text: $query, prompt: "Zakázka nebo zákazník")
        .task(id: (request.string ?? "") + mode.rawValue) { do { try await Task.sleep(for: .milliseconds(200)); await load() } catch {} }
        .refreshable { await load() }
        .sheet(item:$move){item in PlanningMoveSheet(store:store,move:item){Task{await load()}}}
    }
    private func assigned(_ row: APIValue) -> [String] {
        let list = row["assignedTos"].array.map(\.string)
        return list.isEmpty ? [row["assignedTo"].string] : list
    }
    @ViewBuilder private func jobRow(_ job: APIValue) -> some View {
        if movable(job) && mode == .week {
            jobLink(job).draggable(job.id).contextMenu{Button("Přesunout termín"){move=PlanningMove(job:job,date:job["dueDate"].string)}}
        }else{jobLink(job)}
    }
    private func jobLink(_ job: APIValue) -> some View {
        NavigationLink { APIEntityDetail(store: store, resource: APIResource(entity: .jobs), initial: job) } label: {
            VStack(alignment: .leading, spacing: 4) {
                Text(job.title).font(.headline)
                Text([job["customerName"].string, job["city"].string].filter { !$0.isEmpty }.joined(separator: " · "))
                if mode == .backlog {
                    Text(job["status"].string == "incomplete" ? "Nedokončená návštěva" : job["dueDate"].string.isEmpty ? "Chybí termín" : job["planningMissingAssignee"].bool ? "Chybí přiřazení" : "Upřesnit čas nebo délku").foregroundStyle(.secondary)
                } else {
                    Text([DiaryDate.localized(job["dueDate"].string), job["plannedStart"].string, APIFormat.status(job["status"].string)].filter { !$0.isEmpty }.joined(separator: " · ")).foregroundStyle(.secondary)
                }
            }.font(.subheadline).padding(.vertical, 2)
        }
    }
    private func load() async {
        let base = request
        loading = true
        do {
            var collected: [APIValue] = [], seen = Set<String>(), cursor = ""
            repeat {
                var page = base
                if !cursor.isEmpty { page.queryItems?.append(URLQueryItem(name: "cursor", value: cursor)) }
                let result = try await store.get(page.string!, refresh: true)
                try Task.checkCancellation()
                collected.append(contentsOf: result["jobs"].array)
                cursor = result["nextCursor"].string
                if !cursor.isEmpty && !seen.insert(cursor).inserted { throw APIError.local("Seznam se mezitím změnil. Obnovte plán.") }
            } while !cursor.isEmpty
            if store.manager && [.load,.day].contains(mode) { people = try await store.get("/api/jobs/people", refresh: true)["people"].array }
            try Task.checkCancellation()
            rows = collected
            problem = ""
        } catch {
            if Task.isCancelled { return }
            rows = []; problem = error.localizedDescription
        }
        loading = false
    }
}

private struct PlanningMove:Identifiable {
    let job:APIValue
    let date:String
    var id:String {job.id}
}
private struct PlanningMoveSheet:View {
    @ObservedObject var store:APIStore
    let move:PlanningMove
    let onSaved:()->Void
    @Environment(\.dismiss) private var dismiss
    @State private var date=Date()
    @State private var preview:APIValue = .null
    @State private var changes:APIValue = .null
    @State private var operation=UUID().uuidString
    @State private var accepted=false
    @State private var busy=false
    @State private var error=""
    private var warnings:Bool {!preview["warnings"].array.isEmpty || !preview["overlaps"].array.isEmpty}
    var body:some View {
        NavigationStack {
            Form {
                Text(move.job.title).font(.headline)
                DatePicker("Nový termín",selection:$date,displayedComponents:.date).disabled(busy)
                if !preview.isNull {
                    Text("Původně: "+DiaryDate.localized(move.job["dueDate"].string))
                    Text("Nově: "+DiaryDate.iso(date))
                    ForEach(Array(preview["warnings"].array.enumerated()),id:\.offset){_,w in Text(w["message"].string).foregroundStyle(.orange)}
                    ForEach(Array(preview["overlaps"].array.enumerated()),id:\.offset){_,w in Text(w["title"].string+" ↔ "+w["otherTitle"].string).foregroundStyle(.orange)}
                    if warnings {Toggle("Zkontroloval jsem upozornění",isOn:$accepted)}
                    Button("Potvrdit a uložit"){Task{await submit(commit:true)}}.disabled(busy || (warnings && !accepted))
                }else{Button("Zkontrolovat změnu"){Task{await submit(commit:false)}}.disabled(busy)}
                if !error.isEmpty {Text(error).foregroundStyle(.red)}
            }.navigationTitle("Přesunout zakázku").toolbar{ToolbarItem(placement:.cancellationAction){Button("Zavřít"){dismiss()}.disabled(busy)}}
        }.interactiveDismissDisabled(busy).onChange(of:date){_,_ in preview = .null;accepted=false;operation=UUID().uuidString}
        .onAppear{
            let f=DateFormatter();f.calendar=Calendar(identifier:.gregorian);f.locale=Locale(identifier:"en_US_POSIX");f.timeZone=TimeZone(identifier:"Europe/Prague");f.dateFormat="yyyy-MM-dd"
            date=f.date(from:move.date) ?? Date()
        }
    }
    private func submit(commit:Bool)async{
        guard !busy,store.manager,!store.isRolePreview,store.online else{return}
        busy=true;defer{busy=false};error=""
        let scope=store.scope
        do{
            try store.requireLiveRole()
            if !commit {
                let fresh=try await store.get("/api/jobs/"+move.job.id,refresh:true)["job"]
                guard scope==store.scope, fresh["version"]==move.job["version"], fresh["terms"].array.isEmpty, APIJobsPresentation.scheduleDates(fresh).count<=1 else{throw APIError.local("Zakázka se změnila nebo má samostatné termíny. Upravte ji v detailu.")}
                changes = .array([.object(["id":.s(move.job.id),"version":fresh["version"],"dueDate":.s(DiaryDate.iso(date))])])
            }
            var body:APIValue = .object(["operationId":.s(operation),"changes":changes])
            if commit {body["commit"] = .bool(true);body["previewRevision"]=preview["revision"];body["allowOverlaps"] = .bool(accepted)}
            if commit {
                _=try await store.write("/api/jobs/schedule",method:"POST",body:body,operationID:operation)
                guard scope==store.scope else{return};onSaved();dismiss()
            }else{
                let result=try await store.transport.request("/api/jobs/schedule",method:"POST",body:body)
                guard scope==store.scope else{return};preview=result
            }
        }catch{error=error.localizedDescription}
    }
}
