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
    @State private var selecting=false
    @State private var selected:Set<String>=[]
    private var canMove:Bool { store.manager && !store.isRolePreview && store.online && store.outbox.isEmpty }
    private func movable(_ job:APIValue)->Bool { canMove && ["planned","incomplete"].contains(job["status"].string) && APIJobsPresentation.scheduleDates(job).count<=1 && job["terms"].array.isEmpty }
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
                if canMove {
                    Button(selecting ? "Zrušit výběr":"Vybrat více zakázek"){selecting.toggle();selected=[]}
                    if selecting {Button("Upravit vybrané (\(selected.count))"){let jobs=rows.filter{selected.contains($0.id)&&movable($0)};if !jobs.isEmpty{move=PlanningMove(job:jobs[0],date:jobs[0]["dueDate"].string,additional:Array(jobs.dropFirst()))}}.disabled(selected.isEmpty)}
                }
            }
            if loading { ProgressView("Načítám plán…") }
            if !problem.isEmpty { Text(problem).foregroundStyle(.red) }
            if !loading && rows.isEmpty && problem.isEmpty { ContentUnavailableView("Žádné zakázky", systemImage: "calendar") }
            if mode == .week {
                ForEach(days, id: \.self) { key in
                    let visits = rows.filter { APIJobsPresentation.scheduleDates($0).contains(key) }
                    Section(DiaryDate.localized(key)) {
                        ForEach(visits, id: \.id) { jobRow($0) }
                        if canMove && !selecting {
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
        .onChange(of:mode){_,_ in selecting=false;selected=[]}
        .onChange(of:day){_,_ in selecting=false;selected=[]}
        .onChange(of:query){_,_ in selecting=false;selected=[]}
        .onChange(of:store.scope){_,_ in selecting=false;selected=[];move=nil}
        .sheet(item:$move){item in PlanningMoveSheet(store:store,move:item){Task{await load()}}}
    }
    private func assigned(_ row: APIValue) -> [String] {
        let list = row["assignedTos"].array.map(\.string)
        return list.isEmpty ? [row["assignedTo"].string] : list
    }
    @ViewBuilder private func jobRow(_ job: APIValue) -> some View {
        if selecting {
            Button {
                if selected.contains(job.id){selected.remove(job.id)}
                else if selected.count<50 && movable(job){selected.insert(job.id)}
            }label:{Label(job.title,systemImage:selected.contains(job.id) ? "checkmark.circle.fill":"circle")}
            .disabled(!movable(job))
        }else if movable(job) {
            if mode == .week {
                jobLink(job).draggable(job.id).contextMenu{Button("Upravit plán"){move=PlanningMove(job:job,date:job["dueDate"].string)}}
            }else{
                jobLink(job).swipeActions{Button("Plán"){move=PlanningMove(job:job,date:job["dueDate"].string)}.tint(.blue)}
                    .contextMenu{Button("Upravit plán"){move=PlanningMove(job:job,date:job["dueDate"].string)}}
            }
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
    var additional:[APIValue]=[]
    var jobs:[APIValue]{[job]+additional}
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
    @State private var setDate=true
    @State private var setTime=false
    @State private var startTime=Date()
    @State private var minutes=60
    @State private var changePeople=false
    @State private var mainPerson=""
    @State private var extraPeople:Set<String>=[]
    @State private var keepOthers=true
    @State private var people:[APIValue]=[]
    @State private var ready=false
    private var warnings:Bool {!preview["warnings"].array.isEmpty || !preview["overlaps"].array.isEmpty}
    var body:some View {
        NavigationStack {
            Form {
                Section("Zakázky"){ForEach(move.jobs,id:\.id){Text($0.title).font(.headline)}}
                Section("Změny"){
                    Toggle("Změnit den",isOn:$setDate)
                    if setDate{DatePicker("Nový termín",selection:$date,displayedComponents:.date)}
                    Toggle("Změnit čas a délku",isOn:$setTime)
                    if setTime {
                        DatePicker("Začátek práce",selection:$startTime,displayedComponents:.hourAndMinute)
                        Stepper("Délka: \(minutes) min",value:$minutes,in:15...720,step:15)
                    }
                    Toggle("Změnit pracovníky",isOn:$changePeople)
                    if changePeople{
                        Picker("Hlavní pracovník",selection:$mainPerson){Text("Vyberte").tag("");ForEach(people,id:\.id){Text($0["name"].string).tag($0.id)}}
                        if move.jobs.count>1{Toggle("Zachovat další pracovníky",isOn:$keepOthers)}
                        else{ForEach(people.filter{$0.id != mainPerson},id:\.id){person in Toggle(person["name"].string,isOn:Binding(get:{extraPeople.contains(person.id)},set:{if $0{extraPeople.insert(person.id)}else{extraPeople.remove(person.id)}}))}}
                    }
                }.disabled(busy || !preview.isNull)
                if !ready{ProgressView("Načítám pracovníky…")}
                if !preview.isNull {
                    ForEach(preview["changes"].array,id:\.id){change in
                        VStack(alignment:.leading){Text(change["title"].string).font(.headline);Text("Původně: "+DiaryDate.localized(change["old"]["dueDate"].string));Text("Nově: "+DiaryDate.localized(change["dueDate"].string)+" "+change["plannedStart"].string);Text(change["assignedNames"].array.map(\.string).joined(separator:", "))}
                    }
                    Button("Upravit změny znovu"){preview = .null;accepted=false;operation=UUID().uuidString}.disabled(busy)
                    ForEach(Array(preview["warnings"].array.enumerated()),id:\.offset){_,w in Text(w["message"].string).foregroundStyle(.orange)}
                    ForEach(Array(preview["overlaps"].array.enumerated()),id:\.offset){_,w in Text(w["title"].string+" ↔ "+w["otherTitle"].string).foregroundStyle(.orange)}
                    if warnings {Toggle("Zkontroloval jsem upozornění",isOn:$accepted)}
                    Button("Potvrdit a uložit"){Task{await submit(commit:true)}}.disabled(busy || (warnings && !accepted))
                }else{Button("Zkontrolovat změnu"){Task{await submit(commit:false)}}.disabled(busy || !ready || (!setDate && !setTime && !changePeople) || (changePeople && mainPerson.isEmpty))}
                if !error.isEmpty {Text(error).foregroundStyle(.red)}
            }.navigationTitle("Přesunout zakázku").toolbar{ToolbarItem(placement:.cancellationAction){Button("Zavřít"){dismiss()}.disabled(busy)}}
        }.interactiveDismissDisabled(busy).onChange(of:date){_,_ in preview = .null;accepted=false;operation=UUID().uuidString}
        .onAppear{
            let f=DateFormatter();f.calendar=Calendar(identifier:.gregorian);f.locale=Locale(identifier:"en_US_POSIX");f.timeZone=TimeZone(identifier:"Europe/Prague");f.dateFormat="yyyy-MM-dd"
            date=f.date(from:move.date) ?? Date()
            setDate=move.jobs.count==1
            mainPerson=move.job["assignedTo"].string
            extraPeople=Set(move.job["assignedTos"].array.map(\.string).filter{$0 != mainPerson})
            minutes=max(15,min(720,move.job["estimatedMinutes"].int > 0 ? move.job["estimatedMinutes"].int:60))
            f.dateFormat="HH:mm";startTime=f.date(from:move.job["plannedStart"].string) ?? Date()
        }.environment(\.timeZone,TimeZone(identifier:"Europe/Prague")!).task{do{people=try await store.get("/api/jobs/people",refresh:true)["people"].array;ready=true}catch{self.error=error.localizedDescription;ready=true}}
    }
    private func submit(commit:Bool)async{
        guard !busy,store.manager,!store.isRolePreview,store.online,store.outbox.isEmpty else{return}
        busy=true;defer{busy=false};error=""
        let scope=store.scope
        do{
            try store.requireLiveRole()
            if !commit {
                var patches:[APIValue]=[]
                guard move.jobs.count<=50 else{throw APIError.local("Vyberte nejvýše 50 zakázek.")}
                for job in move.jobs{
                    let fresh=try await store.get("/api/jobs/"+job.id,refresh:true)["job"]
                    guard scope==store.scope, fresh["version"]==job["version"], fresh["terms"].array.isEmpty, APIJobsPresentation.scheduleDates(fresh).count<=1 else{throw APIError.local("Zakázka se změnila nebo má samostatné termíny. Upravte ji v detailu.")}
                    var patch:APIValue = .object(["id":.s(job.id),"version":fresh["version"]])
                    if setDate {patch["dueDate"] = .s(DiaryDate.iso(date))}
                    if setTime{
                        let f=DateFormatter();f.timeZone=TimeZone(identifier:"Europe/Prague");f.dateFormat="HH:mm"
                        patch["plannedStart"] = .s(f.string(from:startTime));patch["estimatedMinutes"] = .number(Double(minutes))
                    }
                    if changePeople {
                        guard people.contains(where:{$0.id==mainPerson})else{throw APIError.local("Vyberte dostupného pracovníka.")}
                        let old=fresh["assignedTos"].array.map(\.string).filter{$0 != fresh["assignedTo"].string}
                        let extras=move.jobs.count==1 ? Array(extraPeople) : keepOthers ? old : []
                        patch["assignedTo"] = .s(mainPerson);patch["assignedTos"] = .array(([mainPerson]+Set(extras.filter{$0 != mainPerson}).sorted()).map{.s($0)})
                    }
                    patches.append(patch)
                }
                changes = .array(patches)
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
        }catch{self.error=error.localizedDescription}
    }
}
