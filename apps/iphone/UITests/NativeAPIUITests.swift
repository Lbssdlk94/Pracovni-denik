import XCTest

final class NativeAPIUITests:XCTestCase {
    func launch(extra:[String]=[])->XCUIApplication{let app=XCUIApplication();app.launchArguments=["--native-api-testing"]+extra;app.launch();XCTAssertTrue(app.staticTexts["native-overview-title"].waitForExistence(timeout:15));XCTAssertEqual(app.webViews.count,0,"Native client must never embed a web application");return app}
    func capture(_ name:String,_ app:XCUIApplication){let image=XCTAttachment(screenshot:app.screenshot());image.name=name;image.lifetime = .keepAlways;add(image)}
    func openMenu(_ item:String,_ app:XCUIApplication){app.tabBars.buttons["Více"].tap();let link=app.buttons[item].firstMatch;for _ in 0..<8{if link.exists && link.isHittable{link.tap();return};app.swipeUp()};XCTAssertTrue(link.waitForExistence(timeout:5));link.tap()}
    func testOverviewAndPersistentTabs(){let app=launch();for tab in ["Dnes","Asistent","Finance","Více"]{XCTAssertTrue(app.tabBars.buttons[tab].exists)};openMenu("Zakázky",app);XCTAssertTrue(app.navigationBars["Zakázky"].waitForExistence(timeout:10));app.tabBars.buttons["Více"].tap();XCTAssertTrue(app.buttons["Docházka"].firstMatch.waitForExistence(timeout:5));XCTAssertTrue(app.buttons["Zákazníci"].firstMatch.exists);capture("prehled-api",app)}
    func testJobTimeIsNativeAndKeepsDetailFocus(){
        let app=launch();openMenu("Zakázky",app);let job=app.buttons["native-job-fixture-progress"];XCTAssertTrue(job.waitForExistence(timeout:10));job.tap()
        let time=app.buttons["Pracovní doba"];if !time.isHittable{app.swipeUp()};XCTAssertTrue(time.waitForExistence(timeout:10));time.tap()
        XCTAssertTrue(app.staticTexts["Člověkohodiny · doprava a přestávky jsou zvlášť."].waitForExistence(timeout:10));XCTAssertFalse(app.tabBars.buttons["Zákazníci"].exists);XCTAssertEqual(app.webViews.count,0);capture("pracovni-doba-api",app)
    }
    func testJobsAndNativeDetail(){let app=launch();openMenu("Zakázky",app);let job=app.buttons["native-job-fixture-progress"];XCTAssertTrue(job.waitForExistence(timeout:10));job.tap();XCTAssertTrue(app.buttons["Servisní protokol"].waitForExistence(timeout:10));XCTAssertFalse(app.tabBars.buttons["Přehled"].exists);XCTAssertEqual(app.webViews.count,0);capture("detail-api",app)}
    func testCompletionEstimateUsesNativeSheetAndStaysInJobDetail(){
        continueAfterFailure=false
        let app=launch();openMenu("Zakázky",app);let job=app.buttons["native-job-fixture-progress"];XCTAssertTrue(job.waitForExistence(timeout:10));job.tap()
        let edit=app.buttons["Upravit odhad"],bar=app.buttons["job-primary-action"];XCTAssertTrue(edit.waitForExistence(timeout:10))
        // XCTest can report a scrolled control as hittable even when its center is
        // behind the safe-area action bar. Bring its whole frame into the content.
        let top=app.navigationBars.firstMatch.frame.maxY+16,bottom=bar.frame.minY-16
        for _ in 0..<8{
            let frame=edit.frame
            if edit.isHittable && frame.minY>=top && frame.maxY<=bottom{break}
            let movement:CGFloat=frame.maxY>bottom ? -min(140,frame.maxY-bottom+40) : min(140,top-frame.minY+40)
            let start=app.coordinate(withNormalizedOffset:CGVector(dx:0.8,dy:0.5))
            start.press(forDuration:0.1,thenDragTo:start.withOffset(CGVector(dx:0,dy:movement)),withVelocity:.slow,thenHoldForDuration:0.2)
        }
        XCTAssertTrue(edit.isHittable,app.debugDescription);XCTAssertGreaterThanOrEqual(edit.frame.minY,top);XCTAssertLessThanOrEqual(edit.frame.maxY,bottom);edit.tap()
        XCTAssertTrue(app.navigationBars["Dokončení zakázky"].waitForExistence(timeout:10),app.debugDescription)
        let slider=app.sliders["Odhad dokončení v procentech"];XCTAssertTrue(slider.waitForExistence(timeout:10));slider.adjust(toNormalizedSliderPosition:0.3)
        capture("odhad-dokonceni-api",app);app.buttons["Uložit odhad"].tap()
        XCTAssertTrue(app.buttons["Upravit odhad"].waitForExistence(timeout:10));XCTAssertFalse(app.tabBars.buttons["Zákazníci"].exists);XCTAssertTrue(app.buttons["Servisní protokol"].exists);XCTAssertEqual(app.webViews.count,0)
        capture("detail-s-odhadem-api",app)
    }
    func testCustomerContactAndTwoGardens(){let app=launch();openMenu("Zákazníci",app);let row=app.staticTexts["Jan Kortus – ukázka"].firstMatch;XCTAssertTrue(row.waitForExistence(timeout:10));capture("zakaznici-api",app);row.tap();XCTAssertTrue(app.staticTexts["Zahrady"].waitForExistence(timeout:10));XCTAssertEqual(app.webViews.count,0);capture("zakaznik-detail-api",app)}
    func testMoreAndSettingsProgressiveDisclosure(){let app=launch();app.tabBars.buttons["Více"].tap();XCTAssertTrue(app.buttons["Nastavení"].waitForExistence(timeout:10));capture("vice-api",app);let settings=app.buttons["Nastavení"].firstMatch;for _ in 0..<6{if settings.isHittable{break};app.swipeUp()};settings.tap();XCTAssertTrue(app.staticTexts["Moje přihlášení"].waitForExistence(timeout:10));XCTAssertEqual(app.webViews.count,0);capture("nastaveni-api",app)}
    func testNewJobCanCloseWithoutCreatingRecord(){let app=launch();openMenu("Zakázky",app);let add=app.buttons["Nová zakázka"];XCTAssertTrue(add.waitForExistence(timeout:10));add.tap();XCTAssertTrue(app.buttons["Zavřít"].waitForExistence(timeout:10));app.buttons["Zavřít"].tap();app.buttons["Zahodit koncept"].tap();XCTAssertTrue(app.buttons["Nová zakázka"].waitForExistence(timeout:10));XCTAssertEqual(app.webViews.count,0)}
    func testProtocolFormIsNativeAndReturnsToFocusedDetail(){let app=launch();openMenu("Zakázky",app);let job=app.buttons["native-job-fixture-progress"];XCTAssertTrue(job.waitForExistence(timeout:10));job.tap();app.buttons["Servisní protokol"].tap();let work=app.descendants(matching:.any).matching(identifier:"protocol-work").firstMatch;XCTAssertTrue(work.waitForExistence(timeout:10));work.tap();work.typeText("Kontrola a seřízení systému.");XCTAssertEqual(app.webViews.count,0);capture("protokol-api",app);app.buttons["Zavřít"].tap();XCTAssertTrue(app.buttons["Servisní protokol"].waitForExistence(timeout:10));XCTAssertFalse(app.tabBars.buttons["Zakázky"].exists)}
    func testAttendanceDaysAndMoreNativeModules(){let app=launch();openMenu("Docházka",app);XCTAssertTrue(app.navigationBars["Docházka"].waitForExistence(timeout:10));let days=app.staticTexts["Pracovní dny"].firstMatch;for _ in 0..<12{if days.exists && days.isHittable{break};app.swipeUp()};XCTAssertTrue(days.exists);capture("dochazka-api",app);app.tabBars.buttons["Více"].tap();let material=app.buttons["Materiál"];for _ in 0..<5{if material.isHittable{break};app.swipeUp()};material.tap();XCTAssertTrue(app.staticTexts["Rotační tryska"].waitForExistence(timeout:10));XCTAssertEqual(app.webViews.count,0);capture("material-api",app)}

    func testQuickDepartureRequiresExactTimeAndCanBeCancelled(){
        let app=launch(extra:["--native-api-legacy-jobs-testing"]);openMenu("Zakázky",app)
        let depart=app.buttons["Jsem na cestě"].firstMatch
        XCTAssertTrue(depart.waitForExistence(timeout:10));depart.tap()
        XCTAssertTrue(app.navigationBars["Jsem na cestě"].waitForExistence(timeout:10))
        app.buttons["Potvrdit odjezd"].tap()
        XCTAssertTrue(app.staticTexts["Zadejte přesný čas HH:mm."].waitForExistence(timeout:10))
        capture("odjezd-api",app);app.buttons["Zavřít"].tap()
        XCTAssertTrue(app.buttons["native-job-fixture-progress"].waitForExistence(timeout:10))
        XCTAssertEqual(app.webViews.count,0)
    }
    func testSavedProtocolCanBeReopenedWithoutWebRuntime(){
        let app=launch();openMenu("Zakázky",app)
        let job=app.buttons["native-job-fixture-progress"];XCTAssertTrue(job.waitForExistence(timeout:10));job.tap()
        app.buttons["Servisní protokol"].tap()
        let work=app.descendants(matching:.any).matching(identifier:"protocol-work").firstMatch;XCTAssertTrue(work.waitForExistence(timeout:10));work.tap();work.typeText("Ověřený nativní zápis.")
        app.buttons["Možnosti protokolu"].tap();let save=app.buttons["Uložit rozpracovaný protokol"];XCTAssertTrue(save.waitForExistence(timeout:10));save.tap();let saved=app.staticTexts["protocol-save-state"];expectation(for:NSPredicate(format:"label == %@","Uloženo"),evaluatedWith:saved);waitForExpectations(timeout:15);app.buttons["Zavřít"].tap()
        XCTAssertTrue(app.buttons["Servisní protokol"].waitForExistence(timeout:10));app.buttons["Servisní protokol"].tap()
        let restored=app.descendants(matching:.any).matching(identifier:"protocol-work").firstMatch;XCTAssertTrue(restored.waitForExistence(timeout:10));XCTAssertEqual(restored.value as? String,"Ověřený nativní zápis.");XCTAssertEqual(app.webViews.count,0)
    }

    func testReaderAppearancePreviewHasAnAlwaysAvailableReturnToActualRole(){
        let app=launch();let picker=app.buttons["role-preview-picker"].firstMatch;XCTAssertTrue(picker.waitForExistence(timeout:10));picker.tap();app.buttons["Čtenář"].tap()
        XCTAssertTrue(app.staticTexts["Náhled: Čtenář"].waitForExistence(timeout:10));XCTAssertTrue(app.buttons["Zpět k mojí roli"].exists)
        app.tabBars.buttons["Více"].tap();XCTAssertFalse(app.buttons["Tým"].exists);capture("nahled-ctenar-api",app)
        app.buttons["Zpět k mojí roli"].firstMatch.tap();XCTAssertTrue(app.staticTexts["native-overview-title"].waitForExistence(timeout:10));XCTAssertFalse(app.staticTexts["Náhled: Čtenář"].exists)
    }

    func testPersonalDepartureOpensInsideDetailWithoutCompletingJob(){
        let app=launch();openMenu("Zakázky",app)
        let job=app.buttons["native-job-fixture-progress"];XCTAssertTrue(job.waitForExistence(timeout:10));job.tap()
        let primary=app.buttons["job-primary-action"];XCTAssertTrue(primary.waitForExistence(timeout:10));XCTAssertEqual(primary.label,"Vyrazit na zakázku")
        primary.tap();XCTAssertTrue(app.navigationBars["Výjezd"].waitForExistence(timeout:10))
        app.buttons["Zavřít"].tap()
        XCTAssertTrue(app.buttons["job-primary-action"].waitForExistence(timeout:10));XCTAssertFalse(app.tabBars.buttons["Zákazníci"].exists)
        XCTAssertEqual(app.webViews.count,0);capture("detail-osobni-vyjezd-api",app)
    }
    func testGalleryRemainsAvailableWithDriveDisabled(){
        let app=launch();openMenu("Zakázky",app)
        let job=app.buttons["native-job-fixture-progress"];XCTAssertTrue(job.waitForExistence(timeout:10));job.tap()
        let gallery=app.buttons["job-quick-photos"];if !gallery.isHittable{app.swipeUp()}
        XCTAssertTrue(gallery.waitForExistence(timeout:10));gallery.tap()
        XCTAssertTrue(app.buttons["Vybrat fotografii"].waitForExistence(timeout:10))
        XCTAssertFalse(app.tabBars.buttons["Přehled"].exists)
        XCTAssertEqual(app.webViews.count,0);capture("fotodokumentace-bez-disku-api",app)
    }

    func testReaderCanOpenDiaryEditorWithoutJobManagementActions(){
        let app=XCUIApplication();app.launchArguments=["--native-api-testing","--native-api-reader-testing"];app.launch()
        XCTAssertTrue(app.staticTexts["native-overview-title"].waitForExistence(timeout:15));openMenu("Zakázky",app)
        let job=app.buttons["native-job-fixture-progress"];XCTAssertTrue(job.waitForExistence(timeout:10));job.tap()
        let diary=app.buttons["Deník realizace"];XCTAssertTrue(diary.waitForExistence(timeout:10));if !diary.isHittable{app.swipeUp()};diary.tap()
        let add=app.buttons["Přidat dnešní zápis"];XCTAssertTrue(add.waitForExistence(timeout:10));add.tap()
        XCTAssertTrue(app.textViews["Co se udělalo"].waitForExistence(timeout:10))
        for _ in 0..<3{if app.buttons["Vybrat fotografii"].exists{break};app.swipeUp()};XCTAssertTrue(app.buttons["Vybrat fotografii"].exists);XCTAssertFalse(app.buttons["Smazat zápis"].exists);XCTAssertEqual(app.webViews.count,0)
        capture("denik-ctenar-api",app)
    }

}

final class NativeOfficeUITests: XCTestCase {
    func testOpenInquiryAndPreviewCustomerImport() {
        let app = launch()
        app.tabBars.buttons["Více"].tap()
        tap("Poptávky", in: app)
        let request = app.staticTexts["Marie Nováková"].firstMatch
        XCTAssertTrue(request.waitForExistence(timeout: 10)); request.tap()
        XCTAssertTrue(app.navigationBars["P-1001"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["Uložit změny"].exists)
        app.tabBars.buttons["Více"].tap()
        tap("Zákazníci", in: app)
        tap("Import tabulky", in: app)
        XCTAssertTrue(app.buttons["Vybrat tabulku ze Souborů"].waitForExistence(timeout: 10))
        XCTAssertEqual(app.webViews.count, 0)
    }

    func testCreatePurchaseInFinance() {
        let app = launch()
        app.tabBars.buttons["Více"].tap()
        tap("Finance", in: app); tap("Nákupy", in: app); tap("Přidat záznam", in: app)
        let title = app.textFields["Název"]
        XCTAssertTrue(title.waitForExistence(timeout: 8)); title.tap(); title.typeText("Spojky")
        if app.keyboards.buttons["Return"].exists { app.keyboards.buttons["Return"].tap() }
        tap("Uložit", in: app)
        let purchase = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "Spojky")).firstMatch
        XCTAssertTrue(purchase.waitForExistence(timeout: 10))
        purchase.tap()
        XCTAssertTrue(app.staticTexts["Spojky"].firstMatch.waitForExistence(timeout: 10))
        XCTAssertEqual(app.webViews.count, 0)
    }

    private func launch() -> XCUIApplication {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["--native-api-testing"]
        app.launch()
        XCTAssertTrue(app.tabBars.buttons["Více"].waitForExistence(timeout: 15))
        return app
    }

    private func tap(_ label: String, in app: XCUIApplication) {
        let button = app.buttons[label].firstMatch
        for _ in 0..<7 {
            if button.exists && button.isHittable { button.tap(); return }
            app.swipeUp()
        }
        XCTFail("Chybí tlačítko " + label)
    }
}

final class NativeJobVisitUITests: XCTestCase {
    private func openJob() -> XCUIApplication {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["--native-api-testing", "--native-visit-actions-testing"]
        app.launch()
        let more = app.tabBars.buttons["Více"]
        XCTAssertTrue(more.waitForExistence(timeout: 15))
        more.tap()
        let jobsLink = app.buttons["Zakázky"].firstMatch
        for _ in 0..<7 {
            if jobsLink.exists && jobsLink.isHittable { jobsLink.tap(); break }
            app.swipeUp()
        }
        let job = app.buttons["native-job-fixture-progress"]
        XCTAssertTrue(job.waitForExistence(timeout: 10))
        job.tap()
        return app
    }

    func testPhotoClosesBackToTheGallery() {
        let app = openJob()
        app.buttons["job-quick-photos"].tap()
        let photo = app.buttons["Otevřít fotografii Zahrada.png"]
        XCTAssertTrue(photo.waitForExistence(timeout: 10))
        photo.tap()
        let close = app.buttons["file-preview-close"]
        XCTAssertTrue(close.waitForExistence(timeout: 10))
        close.tap()
        XCTAssertTrue(app.navigationBars["Fotodokumentace"].waitForExistence(timeout: 10))
        XCTAssertTrue(photo.isHittable)
    }

    func testCancelThenFinishWithoutAProtocol() {
        let app = openJob()
        let finish = app.buttons["job-finish-visit"]
        XCTAssertTrue(finish.waitForExistence(timeout: 10))
        if !finish.isHittable { app.swipeUp() }
        finish.tap()
        let confirm = app.buttons["Dokončit bez protokolu"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 10))
        app.buttons["Zavřít"].tap()
        XCTAssertTrue(finish.waitForExistence(timeout: 10))
        finish.tap()
        confirm.tap()
        let done = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Stav zakázky: Hotovo")).firstMatch
        XCTAssertTrue(done.waitForExistence(timeout: 10))
        XCTAssertFalse(finish.exists)
    }
}
