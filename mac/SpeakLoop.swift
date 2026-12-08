// SpeakLoop 메뉴 막대 앱
// 터미널 창 대신 화면 오른쪽 위 메뉴 막대에 살면서 스튜디오(pipeline/studio.py)를 뒤에서 켜 둔다.
//  · 상태(켜짐 · 준비 중 · 처리 중인 수업)를 아이콘과 메뉴로 보여 준다
//  · 📱 폰 연결: Mac 안의 CoreImage 로 QR 코드를 만들어 보여 준다 (공개 사이트 #/pair 링크)
//  · 처음에 리포트 AI(Claude 등)가 준비 안 됐으면 설정 화면(#/setup)을 열어 준다
//  · 충전 중일 때는 스튜디오가 켜진 동안 Mac 이 잠들지 않게 한다 (caffeinate -s)
// 만들기: mac/build.sh → ~/Applications/SpeakLoop.app. 저장소 위치는 Info.plist 의 SpeakLoopRoot.
import Cocoa
import CoreImage
import ServiceManagement

let home = NSHomeDirectory()
let root = (Bundle.main.object(forInfoDictionaryKey: "SpeakLoopRoot") as? String) ?? (home + "/SpeakLoop")
let localURL = "http://localhost:8765/"
let logDir = home + "/Library/Logs/SpeakLoop"
let logPath = logDir + "/studio.log"
let agentPath = home + "/Library/LaunchAgents/com.speakloop.menubar.plist"

typealias JSON = [String: Any]

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    var item: NSStatusItem!
    let menu = NSMenu()
    var studio: Process?
    var caffeinate: Process?
    var ping: JSON?
    var jobs: [JSON] = []
    var setup: JSON?
    var remote: JSON?
    var external = false          // 터미널(.command)로 켠 스튜디오에 붙어 있음
    var quitting = false
    var starts: [Date] = []
    var gaveUp = false
    var qrWindow: NSWindow?
    var timer: Timer?
    var lastSlow = Date.distantPast

    // MARK: 시작
    func applicationDidFinishLaunching(_ n: Notification) {
        NSApp.setActivationPolicy(.accessory)
        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        menu.delegate = self
        menu.autoenablesItems = false
        item.menu = menu
        draw()
        if !UserDefaults.standard.bool(forKey: "loginItemInit") {   // 처음 한 번: 로그인할 때 자동으로 켜기
            UserDefaults.standard.set(true, forKey: "loginItemInit")
            setLoginItem(true)
        }
        request("api/ping", timeout: 1.5) { j in
            if j == nil { self.startStudio() } else { self.external = true }
            self.poll()
        }
        timer = Timer.scheduledTimer(withTimeInterval: 2.5, repeats: true) { [weak self] _ in self?.poll() }
    }

    // MARK: 스튜디오 켜기 · 끄기
    func startStudio() {
        if let s = studio, s.isRunning { return }
        starts = starts.filter { $0.timeIntervalSinceNow > -120 } + [Date()]
        if starts.count > 3 { gaveUp = true; draw(); return }      // 2분 안에 세 번 넘게 꺼지면 멈추고 알림
        gaveUp = false
        let fm = FileManager.default
        try? fm.createDirectory(atPath: logDir, withIntermediateDirectories: true)
        if let a = try? fm.attributesOfItem(atPath: logPath), let size = a[.size] as? Int, size > 5_000_000 {
            try? fm.removeItem(atPath: logPath + ".1"); try? fm.moveItem(atPath: logPath, toPath: logPath + ".1")
        }
        if !fm.fileExists(atPath: logPath) { fm.createFile(atPath: logPath, contents: nil) }
        guard let log = FileHandle(forWritingAtPath: logPath) else { return }
        log.seekToEndOfFile()
        log.write("\n===== \(Date()) SpeakLoop 켜기 =====\n".data(using: .utf8)!)
        let p = Process()
        let py = root + "/.venv/bin/python"
        if fm.isExecutableFile(atPath: py) {
            p.executableURL = URL(fileURLWithPath: py)
            p.arguments = ["pipeline/studio.py", "--no-browser"]
        } else if let uv = ["/opt/homebrew/bin/uv", home + "/.local/bin/uv", "/usr/local/bin/uv"].first(where: { fm.isExecutableFile(atPath: $0) }) {
            p.executableURL = URL(fileURLWithPath: uv)
            p.arguments = ["run", "pipeline/studio.py", "--no-browser"]
        } else {
            log.write("uv 를 찾지 못했어요. 설치 명령을 다시 실행해 주세요.\n".data(using: .utf8)!)
            gaveUp = true; draw(); return
        }
        p.currentDirectoryURL = URL(fileURLWithPath: root)
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "\(home)/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        env["UV_NO_DEV"] = "1"
        env["PYTHONUNBUFFERED"] = "1"
        p.environment = env
        p.standardOutput = log
        p.standardError = log
        p.terminationHandler = { [weak self] _ in DispatchQueue.main.async { self?.studioEnded() } }
        do { try p.run() } catch { gaveUp = true; draw(); return }
        studio = p
        external = false
        // 충전 중이면 스튜디오가 켜진 동안 Mac 이 잠들지 않게 (배터리일 때는 평소대로)
        let c = Process()
        c.executableURL = URL(fileURLWithPath: "/usr/bin/caffeinate")
        c.arguments = ["-s", "-w", String(p.processIdentifier)]
        try? c.run()
        caffeinate = c
    }

    func studioEnded() {
        studio = nil
        ping = nil
        draw()
        if !quitting { DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.startStudio() } }
    }

    func stopStudio() {
        guard let p = studio, p.isRunning else { return }
        p.terminate()
        let until = Date().addingTimeInterval(4)
        while p.isRunning && Date() < until { RunLoop.current.run(until: Date().addingTimeInterval(0.1)) }
        if p.isRunning { kill(p.processIdentifier, SIGKILL) }
    }

    // MARK: 상태 받기
    func request(_ path: String, method: String = "GET", timeout: TimeInterval = 3, done: @escaping (JSON?) -> Void) {
        var r = URLRequest(url: URL(string: localURL + path)!)
        r.httpMethod = method
        r.timeoutInterval = timeout
        URLSession.shared.dataTask(with: r) { data, resp, _ in
            var j: JSON? = nil
            if let d = data, (resp as? HTTPURLResponse)?.statusCode ?? 0 < 500 { j = (try? JSONSerialization.jsonObject(with: d)) as? JSON }
            DispatchQueue.main.async { done(j) }
        }.resume()
    }

    func poll() {
        request("api/ping", timeout: 2) { j in
            let wasDown = self.ping == nil
            self.ping = (j?["app"] as? String) == "speakloop-studio" ? j : nil
            if self.ping == nil {
                self.jobs = []
                if self.external && self.studio == nil && !self.quitting { self.external = false; self.startStudio() }
                self.draw(); return
            }
            self.request("api/jobs") { jj in
                self.jobs = (jj?["jobs"] as? [JSON]) ?? []
                self.draw()
            }
            if wasDown || self.lastSlow.timeIntervalSinceNow < -60 { self.refreshSlow(first: wasDown) }
        }
    }

    // 리포트 AI · 폰 연결 상태 (명령을 돌려서 확인하므로 1분에 한 번 · 메뉴 열 때)
    func refreshSlow(first: Bool = false) {
        lastSlow = Date()
        request("api/setup", timeout: 20) { j in
            self.setup = j
            self.draw()
            if first, let r = j?["ready"] as? JSON, (r["ai"] as? Bool) == false || (r["models"] as? Bool) == false {
                // 처음 켰는데 리포트 AI · 모델이 준비 안 됨 → 설정 화면 (하루에 한 번까지)
                let last = UserDefaults.standard.double(forKey: "setupOpened")
                if Date().timeIntervalSince1970 - last > 86400 {
                    UserDefaults.standard.set(Date().timeIntervalSince1970, forKey: "setupOpened")
                    self.open(localURL + "#/setup")
                }
            }
        }
        request("api/remote", timeout: 20) { j in self.remote = j; self.draw() }
    }

    // MARK: 메뉴 · 아이콘
    func menuWillOpen(_ m: NSMenu) { refreshSlow() }

    func draw() {
        guard let b = item.button else { return }
        let active = jobs.filter { ["queued", "running", "need_speaker"].contains($0["status"] as? String ?? "") }
        let needs = active.contains { ($0["status"] as? String) == "need_speaker" }
        let svcBusy = (ping?["service"] as? JSON)?["job"] is String   // 카카오 계정 사용자의 수업을 처리 중
        var symbol = "waveform"
        if gaveUp { symbol = "exclamationmark.triangle" } else if ping == nil && studio == nil && !external { symbol = "waveform.slash" }
        let img = NSImage(systemSymbolName: symbol, accessibilityDescription: "SpeakLoop")
        img?.isTemplate = true
        b.image = img
        b.appearsDisabled = ping == nil && !gaveUp
        b.imagePosition = .imageLeading
        b.title = needs ? " 확인 필요" : (active.isEmpty && !svcBusy) ? "" : " 처리 중"
        b.toolTip = "SpeakLoop"
        buildMenu(active: active)
    }

    func buildMenu(active: [JSON]) {
        menu.removeAllItems()
        let head = NSMenuItem(title: "SpeakLoop", action: nil, keyEquivalent: "")
        head.attributedTitle = NSAttributedString(string: "SpeakLoop", attributes: [.font: NSFont.boldSystemFont(ofSize: 13)])
        head.isEnabled = false
        menu.addItem(head)
        let scorer = (ping?["scorer"] as? Bool) ?? false
        let st: String
        if gaveUp { st = "⚠️ 켜지지 않아요 — 아래 '문제 기록 보기'를 확인해 주세요" }
        else if ping == nil { st = "◌ 켜는 중…" }
        else if !scorer { st = "◌ 준비 중… (발음 모델 불러오는 중)" }
        else { st = "● 켜져 있어요 · 웹에서 올리기 · 정밀 분석 돼요" }
        add(st, nil)
        if gaveUp { add("▶ 다시 켜기", #selector(retryStart)) }
        for j in active {
            let lid = j["lid"] as? String ?? ""
            let date = lid.count == 10 ? "\(Int(lid.dropFirst(5).prefix(2)) ?? 0)월 \(Int(lid.suffix(2)) ?? 0)일 수업" : "수업"
            if (j["status"] as? String) == "need_speaker" {
                add("🙋 \(date) · 나/선생님 확인이 필요해요…", #selector(openAdd))
            } else {
                let step = (j["steps"] as? [JSON])?.first { ($0["id"] as? String) == (j["step"] as? String) }?["label"] as? String
                add("⏳ \(date) · " + (step.map { String($0.prefix(24)) } ?? "기다리는 중"), #selector(openAdd))
            }
        }
        menu.addItem(.separator())
        add("SpeakLoop 열기", #selector(openApp), key: "o")
        add("＋ 수업 올리기…", #selector(openAdd))
        if (ping?["mode"] as? String) != "personal" {   // 폰 연결은 사이트 주인 Mac 만 (remote.py)
            let pair = remote?["pair"] as? String
            add(pair != nil ? "📱 폰 연결 (QR 코드)…" : "📱 폰 연결 설정하기…", #selector(openPair))
        }
        menu.addItem(.separator())
        add(aiLine(), #selector(openSetup))
        if let sl = serviceLine() { add(sl, #selector(openLog)) }
        menu.addItem(.separator())
        let login = add("로그인할 때 자동으로 켜기", #selector(toggleLogin))
        login.state = loginItemOn() ? .on : .off
        add("문제 기록 보기", #selector(openLog))
        add("SpeakLoop 끄기", #selector(quit), key: "q")
    }

    func aiLine() -> String {
        guard let s = setup, let set = s["settings"] as? JSON, let eid = set["engine"] as? String,
              let e = (s["engines"] as? JSON)?[eid] as? JSON else { return "⚙️ 설정 · 리포트 AI…" }
        let name = (e["label"] as? String ?? "AI")
        if (e["installed"] as? Bool) != true { return "⚠️ 리포트 AI(\(name)) 설치가 필요해요…" }
        if (e["logged_in"] as? Bool) == false { return "⚠️ 리포트 AI(\(name)) 로그인이 필요해요…" }
        if let exp = e["expires"] as? String, let d = ISO8601DateFormatter.day(exp), d.timeIntervalSinceNow < 7 * 86400 {
            return "⚠️ \(name) 로그인이 \(exp.suffix(5).replacingOccurrences(of: "-", with: "/"))에 끝나요 — 다시 로그인…"
        }
        return "⚙️ 설정 · 리포트 AI: \(name) ✓"
    }

    @discardableResult
    func add(_ title: String, _ action: Selector?, key: String = "") -> NSMenuItem {
        let it = NSMenuItem(title: title, action: action, keyEquivalent: key)
        it.target = self
        it.isEnabled = action != nil
        menu.addItem(it)
        return it
    }

    // MARK: 메뉴 동작
    func open(_ s: String) { if let u = URL(string: s) { NSWorkspace.shared.open(u) } }
    @objc func openApp() { open(localURL) }
    @objc func openAdd() { open(localURL + "#/add") }
    @objc func openSetup() { open(localURL + "#/setup") }

    // 카카오 계정 서비스 워커 (service.py, 사이트 주인 Mac 만) — 운영은 notes/launch.md
    func serviceLine() -> String? {
        guard (ping?["mode"] as? String) == "owner", let s = ping?["service"] as? JSON else { return nil }
        if (s["configured"] as? Bool) != true { return "☁️ 계정 서비스: 꺼짐 (.env 설정 전)" }
        if let job = s["job"] as? String { return "☁️ 계정 서비스: 수업 처리 중 (\(job))" }
        if let e = s["error"] as? String, e.hasPrefix("연결 문제") { return "⚠️ 계정 서비스: 연결 문제 (다시 시도 중)" }
        let n = s["done"] as? Int ?? 0
        return "☁️ 계정 서비스: 켜짐" + (n > 0 ? " · 켠 뒤 \(n)개 처리" : " · 기다리는 중")
    }
    @objc func openLog() { NSWorkspace.shared.open(URL(fileURLWithPath: logPath)) }
    @objc func retryStart() { starts = []; gaveUp = false; startStudio(); draw() }
    @objc func openPair() {
        guard let pair = remote?["pair"] as? String else { open(localURL + "#/connect"); return }
        showQR(pair, base: remote?["url"] as? String ?? "")
    }
    @objc func toggleLogin() { setLoginItem(!loginItemOn()); draw() }
    @objc func quit() {
        let busy = jobs.contains { ["queued", "running", "need_speaker"].contains($0["status"] as? String ?? "") }
        if busy {
            NSApp.activate(ignoringOtherApps: true)
            let a = NSAlert()
            a.messageText = "처리 중인 수업이 있어요"
            a.informativeText = "지금 끄면 처리가 멈춰요. 다시 켠 뒤 '수업 올리기' 화면에서 [다시 시도]를 누르면 이어서 해요."
            a.addButton(withTitle: "그래도 끄기"); a.addButton(withTitle: "취소")
            if a.runModal() != .alertFirstButtonReturn { return }
        }
        quitting = true
        stopStudio()
        NSApp.terminate(nil)
    }

    // MARK: 폰 연결 QR (Mac 기본 CoreImage — 따로 설치할 것 없음)
    func qrImage(_ text: String, size: CGFloat) -> NSImage? {
        guard let f = CIFilter(name: "CIQRCodeGenerator") else { return nil }
        f.setValue(text.data(using: .utf8), forKey: "inputMessage")
        f.setValue("M", forKey: "inputCorrectionLevel")
        guard let out = f.outputImage else { return nil }
        let k = max(1, floor(size / out.extent.width))   // 정수 배로, 가장자리가 흐려지지 않게 (카메라가 잘 읽게)
        let scaled = out.samplingNearest().transformed(by: CGAffineTransform(scaleX: k, y: k))
        let rep = NSCIImageRep(ciImage: scaled)
        let img = NSImage(size: rep.size)
        img.addRepresentation(rep)
        return img
    }

    func showQR(_ pair: String, base: String) {
        qrWindow?.close()
        let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 360, height: 470), styleMask: [.titled, .closable], backing: .buffered, defer: false)
        w.title = "📱 폰 연결"
        w.isReleasedWhenClosed = false
        let iv = NSImageView()
        iv.image = qrImage(pair, size: 260)
        iv.imageScaling = .scaleNone
        iv.wantsLayer = true
        iv.layer?.backgroundColor = NSColor.white.cgColor
        iv.layer?.cornerRadius = 10
        let title = NSTextField(labelWithString: "폰 카메라로 찍으세요")
        title.font = .boldSystemFont(ofSize: 16)
        let sub = NSTextField(wrappingLabelWithString: "열린 링크에서 '연결됐어요'가 나오면 끝이에요.\n그 폰의 웹에서도 수업 올리기 · 정밀 발음 분석이 되고, 진도가 Mac과 맞춰져요.\n이 Mac이 켜져 있을 때만 돼요.")
        sub.font = .systemFont(ofSize: 12)
        sub.textColor = .secondaryLabelColor
        sub.alignment = .center
        let copy = NSButton(title: "링크 복사 (카톡 나에게 보내기)", target: self, action: #selector(copyPair))
        let more = NSButton(title: "연결 설정 열기", target: self, action: #selector(openConnect))
        let note = NSTextField(wrappingLabelWithString: "링크에는 연결 열쇠가 들어 있어요. 다른 사람에게 보내지 마세요.")
        note.font = .systemFont(ofSize: 11)
        note.textColor = .tertiaryLabelColor
        note.alignment = .center
        let st = NSStackView(views: [iv, title, sub, copy, more, note])
        st.orientation = .vertical
        st.alignment = .centerX
        st.spacing = 10
        st.edgeInsets = NSEdgeInsets(top: 20, left: 20, bottom: 20, right: 20)
        NSLayoutConstraint.activate([iv.widthAnchor.constraint(equalToConstant: 280), iv.heightAnchor.constraint(equalToConstant: 280),
                                     sub.widthAnchor.constraint(equalToConstant: 310), note.widthAnchor.constraint(equalToConstant: 310)])
        w.contentView = st
        w.center()
        w.level = .floating
        qrWindow = w
        pairText = pair
        NSApp.activate(ignoringOtherApps: true)
        w.makeKeyAndOrderFront(nil)
    }
    var pairText = ""
    @objc func copyPair() {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(pairText, forType: .string)
    }
    @objc func openConnect() { open(localURL + "#/connect") }

    // MARK: 로그인할 때 자동으로 켜기 (SMAppService, 안 되면 LaunchAgent)
    func loginItemOn() -> Bool {
        if SMAppService.mainApp.status == .enabled { return true }
        return FileManager.default.fileExists(atPath: agentPath)
    }

    func setLoginItem(_ on: Bool) {
        do {
            if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
            if !on { try? FileManager.default.removeItem(atPath: agentPath) }
            return
        } catch {}
        if on {
            let plist: JSON = ["Label": "com.speakloop.menubar", "RunAtLoad": true,
                               "ProgramArguments": ["/usr/bin/open", "-a", Bundle.main.bundlePath]]
            try? FileManager.default.createDirectory(atPath: home + "/Library/LaunchAgents", withIntermediateDirectories: true)
            (plist as NSDictionary).write(toFile: agentPath, atomically: true)
        } else {
            try? FileManager.default.removeItem(atPath: agentPath)
        }
    }

    func applicationWillTerminate(_ n: Notification) {
        if !quitting { quitting = true; stopStudio() }
    }
}

extension ISO8601DateFormatter {
    static func day(_ s: String) -> Date? {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        return f.date(from: String(s.prefix(10)))
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
