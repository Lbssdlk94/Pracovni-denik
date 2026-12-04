import SwiftUI
import PhotosUI
import Photos
import UIKit

struct OfficeReceiptDraft:Identifiable {
    let id=UUID().uuidString
    let data:Data
}

struct OfficeReceiptPicker:View {
    @ObservedObject var store:APIStore
    @Binding var drafts:[OfficeReceiptDraft]
    @State private var picked:PhotosPickerItem?
    @State private var camera=false
    @State private var working=false
    @State private var message:String?
    @State private var bindingScope=""
    var limit=5
    var body:some View{
        Group{
            ForEach(drafts){draft in
                HStack{
                    if let image=APIImage.thumbnail(draft.data){Image(uiImage:image).resizable().scaledToFit().frame(width:76,height:100)}
                    Text("Účtenka")
                    Spacer()
                    Button(role:.destructive){drafts.removeAll{$0.id==draft.id}}label:{Image(systemName:"trash")}.buttonStyle(.borderless)
                }
            }
            if drafts.count<limit && store.enabled("photoUploads"){
                if UIImagePickerController.isSourceTypeAvailable(.camera){
                    Button{bindingScope=store.scope;camera=true}label:{Label("Vyfotit účtenku",systemImage:"camera")}.disabled(working)
                }
                PhotosPicker(selection:$picked,matching:.images){Label("Vybrat z Fotek",systemImage:"photo")}.disabled(working)
            }
            Text("Vyfocené účtenky ukládáme také do Fotek v iPhonu, pokud to povolíte.").font(.caption).foregroundStyle(.secondary)
            if let message{Text(message).font(.caption).foregroundStyle(.secondary)}
            if working{ProgressView()}
        }
        .sheet(isPresented:$camera){APICamera{data in let scope=bindingScope;Task{working=true;defer{working=false};await accept(data,saveCopy:true,scope:scope)}}}
        .onChange(of:picked){_,item in
            guard let item else{return}
            let scope=store.scope
            Task{
                working=true;defer{working=false;picked=nil}
                do{
                    guard let bytes=try await item.loadTransferable(type:Data.self),let image=APIImage.thumbnail(bytes,maxPixels:2048),let jpeg=APIImage.jpeg(image) else{throw APIError.local("Fotografii nelze načíst.")}
                    await accept(jpeg,saveCopy:false,scope:scope)
                }catch{if scope==store.scope{message=error.localizedDescription}}
            }
        }
    }
    private func accept(_ data:Data,saveCopy:Bool,scope:String)async{
        guard scope==store.scope,!store.isRolePreview,store.authenticated,drafts.count<limit else{return}
        drafts.append(OfficeReceiptDraft(data:data))
        if saveCopy{
            let status=await PHPhotoLibrary.requestAuthorization(for:.addOnly)
            guard scope==store.scope else{return}
            if status == .authorized || status == .limited{
                do{try await PHPhotoLibrary.shared().performChanges{let request=PHAssetCreationRequest.forAsset();request.addResource(with:.photo,data:data,options:nil)};if scope==store.scope{message="Kopie uložena do Fotek."}}
                catch{if scope==store.scope{message="Kopii do Fotek se nepodařilo uložit. Účtenku lze přesto odeslat."}}
            }else{message="Uložení do Fotek není povolené. Účtenku lze přesto odeslat."}
        }
    }
}

struct APIFinanceReceipts:View {
    @ObservedObject var store:APIStore
    let record:APIValue
    @State private var receipts:[APIValue]=[]
    @State private var drafts:[OfficeReceiptDraft]=[]
    @State private var images:[String:UIImage]=[:]
    @State private var message:String?
    @State private var busy=false
    private var path:String{"/api/finances/"+record.id+"/receipts"}
    private var writable:Bool{store.online && !store.isRolePreview && store.enabled("photoUploads") && (store.manager || store.role=="worker" && record["userId"].string==store.userID && record["status"].string=="pending")}
    var body:some View{
        Section("Účtenky"){
            ForEach(receipts,id:\.id){receipt in
                if let image=images[receipt.id]{
                    Image(uiImage:image).resizable().scaledToFit()
                }else{Button("Zobrazit účtenku"){Task{await open(receipt.id)}}}
            }
            if writable && receipts.count<5{
                OfficeReceiptPicker(store:store,drafts:$drafts,limit:max(0,5-receipts.count)).disabled(busy)
                if !drafts.isEmpty{Button("Uložit účtenky"){Task{await upload()}}.disabled(busy)}
            }
            if busy{ProgressView()}
            if let message{Text(message).font(.caption).foregroundStyle(.secondary)}
        }.task(id:store.scope+"|"+store.revision.uuidString){await load()}
    }
    private func load()async{
        let scope=store.scope
        do{let result=try await store.officeRead(path);guard scope==store.scope,!Task.isCancelled else{return};receipts=result["receipts"].array}catch{if scope==store.scope{message=error.localizedDescription}}
    }
    private func open(_ id:String)async{
        let scope=store.scope
        do{let bytes=try await store.officeReceiptBytes(path+"/"+id);guard scope==store.scope else{return};images[id]=UIImage(data:bytes.data)}catch{if scope==store.scope{message=error.localizedDescription}}
    }
    private func upload()async{
        guard writable,!busy else{return};let scope=store.scope;busy=true;defer{busy=false}
        do{for draft in drafts{try await store.upload(path+"/"+draft.id,bytes:draft.data,type:"image/jpeg");guard scope==store.scope else{return};drafts.removeAll{$0.id==draft.id}};await load()}catch{if scope==store.scope{message=error.localizedDescription}}
    }
}
