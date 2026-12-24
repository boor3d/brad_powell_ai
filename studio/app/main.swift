// Resume Studio for Mac: a window around the local server in studio/server.mjs.
// It starts the server, shows it, and stops it on quit. Build and install with: npm run app
import Cocoa
import WebKit

let info = Bundle.main.infoDictionary ?? [:]
let project = info["StudioProject"] as? String ?? ""
let node = info["StudioNode"] as? String ?? ""
let base = "http://localhost:4321"

final class App: NSObject, NSApplicationDelegate, NSWindowDelegate, WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandler {
  var window: NSWindow!
  var web: WKWebView!
  var server: Process?
  let lifeline = Pipe() // the server exits when this closes, even if the app crashes
  var serverLog = ""
  var titleWatch: NSKeyValueObservation?

  func applicationDidFinishLaunching(_ n: Notification) {
    buildMenu()
    let config = WKWebViewConfiguration()
    config.userContentController.add(self, name: "studio")
    web = WKWebView(frame: .zero, configuration: config)
    web.uiDelegate = self
    web.navigationDelegate = self
    web.underPageBackgroundColor = .black
    window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1440, height: 900),
                      styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    window.title = "Resume Studio"
    window.appearance = NSAppearance(named: .darkAqua)
    window.backgroundColor = .black
    window.minSize = NSSize(width: 900, height: 560)
    window.isReleasedWhenClosed = false
    window.contentView = web
    window.delegate = self
    window.center()
    window.setFrameAutosaveName("main")
    titleWatch = web.observe(\.title) { [weak self] w, _ in
      guard let self, let t = w.title, !t.isEmpty else { return }
      self.window.title = t.replacingOccurrences(of: "* ", with: "")
      self.window.isDocumentEdited = t.hasPrefix("* ")
    }
    window.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    start()
  }

  // MARK: Server

  func start() {
    isStudioUp { up in
      if up { self.load(); return } // already running from a terminal: use it, and leave it alone on quit
      guard FileManager.default.fileExists(atPath: project + "/studio/server.mjs") else {
        return self.fail("The project folder has moved.", "It was at \(project). Open a terminal in its new location and run: npm run app")
      }
      guard FileManager.default.isExecutableFile(atPath: node) else {
        return self.fail("Node.js was not found.", "It was at \(node). Install Node, then run this in the project folder: npm run app")
      }
      let p = Process()
      p.executableURL = URL(fileURLWithPath: node)
      p.arguments = ["studio/server.mjs"]
      p.currentDirectoryURL = URL(fileURLWithPath: project)
      p.environment = ProcessInfo.processInfo.environment.merging(["NO_OPEN": "1", "STUDIO_APP": "1", "PORT": "4321"]) { $1 }
      p.standardInput = self.lifeline
      let out = Pipe()
      p.standardOutput = out
      p.standardError = out
      out.fileHandleForReading.readabilityHandler = { h in
        let s = String(decoding: h.availableData, as: UTF8.self)
        DispatchQueue.main.async { self.serverLog = String((self.serverLog + s).suffix(1500)) }
      }
      do { try p.run() } catch { return self.fail("Resume Studio could not start.", error.localizedDescription) }
      self.server = p
      self.waitUntilUp(tries: 60)
    }
  }

  func isStudioUp(_ done: @escaping (Bool) -> Void) {
    var r = URLRequest(url: URL(string: base + "/api/files")!)
    r.timeoutInterval = 1
    URLSession.shared.dataTask(with: r) { data, res, _ in
      let ok = (res as? HTTPURLResponse)?.statusCode == 200 && data?.first == UInt8(ascii: "[")
      DispatchQueue.main.async { done(ok) }
    }.resume()
  }

  func waitUntilUp(tries: Int) {
    isStudioUp { up in
      if up { return self.load() }
      if tries == 0 || self.server?.isRunning != true {
        return self.fail("Resume Studio could not start.", self.serverLog.isEmpty ? "The local server did not answer." : self.serverLog)
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { self.waitUntilUp(tries: tries - 1) }
    }
  }

  func load() { web.load(URLRequest(url: URL(string: base)!)) }

  func fail(_ title: String, _ detail: String) {
    let a = NSAlert()
    a.alertStyle = .critical
    a.messageText = title
    a.informativeText = detail
    a.addButton(withTitle: "Quit")
    a.runModal()
    exit(1)
  }

  // MARK: Closing

  var unsaved: Bool { web.title?.hasPrefix("* ") ?? false }

  func applicationShouldTerminate(_ s: NSApplication) -> NSApplication.TerminateReply {
    if unsaved {
      let a = NSAlert()
      a.messageText = "Quit without saving?"
      a.informativeText = "Your last changes to this resume are not saved."
      a.addButton(withTitle: "Go Back")
      a.addButton(withTitle: "Quit Without Saving")
      if a.runModal() == .alertFirstButtonReturn { return .terminateCancel }
    }
    return .terminateNow
  }
  func windowShouldClose(_ w: NSWindow) -> Bool { NSApp.terminate(nil); return false }
  func applicationWillTerminate(_ n: Notification) {
    server?.terminate()
    server?.waitUntilExit()
  }

  // MARK: PDFs, sent by studio.js

  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
    guard m.frameInfo.isMainFrame, m.frameInfo.securityOrigin.host == "localhost",
          let b = m.body as? [String: String], let data = Data(base64Encoded: b["data"] ?? "") else { return }
    let name = ((b["name"] ?? "resume.pdf") as NSString).lastPathComponent
    if b["action"] == "print" {
      let dir = FileManager.default.temporaryDirectory.appendingPathComponent("ResumeStudio")
      let file = dir.appendingPathComponent(name)
      do {
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try data.write(to: file)
        NSWorkspace.shared.open(file)
      } catch { NSAlert(error: error).runModal() }
    } else {
      let p = NSSavePanel()
      p.nameFieldStringValue = name
      p.allowedContentTypes = [.pdf]
      p.beginSheetModal(for: window) { r in
        guard r == .OK, let url = p.url else { return }
        do { try data.write(to: url) } catch { NSAlert(error: error).runModal() }
      }
    }
  }

  // MARK: Browser features a web view leaves to the app

  func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let u = a.request.url, ["http", "https"].contains(u.scheme) { NSWorkspace.shared.open(u) }
    return nil
  }
  // Links inside a PDF or page open in the normal browser, so the editor is never replaced.
  func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
    guard let u = a.request.url, ["http", "https", "mailto"].contains(u.scheme), !u.absoluteString.hasPrefix(base) else { return decisionHandler(.allow) }
    NSWorkspace.shared.open(u)
    decisionHandler(.cancel)
  }
  func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping @MainActor ([URL]?) -> Void) {
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = p.allowsMultipleSelection
    panel.message = "Choose a photo, PDF or Word file. For several pages, select them all."
    panel.beginSheetModal(for: window) { completionHandler($0 == .OK ? panel.urls : nil) }
  }
  func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping @MainActor () -> Void) {
    let a = NSAlert(); a.messageText = m
    a.beginSheetModal(for: window) { _ in completionHandler() }
  }
  func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping @MainActor (Bool) -> Void) {
    let a = NSAlert(); a.messageText = m
    a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
    a.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
  }
  func webView(_ w: WKWebView, runJavaScriptTextInputPanelWithPrompt m: String, defaultText d: String?, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping @MainActor (String?) -> Void) {
    let a = NSAlert(); a.messageText = m
    let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 260, height: 24))
    field.stringValue = d ?? ""
    a.accessoryView = field
    a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
    a.window.initialFirstResponder = field
    a.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn ? field.stringValue : nil) }
  }

  // MARK: Menus (these also make Cmd+C, Cmd+V, Cmd+Z and Cmd+Q work)

  @objc func click(_ s: NSMenuItem) { web.evaluateJavaScript("document.getElementById('\(s.representedObject as! String)').click()") }
  @objc func reveal() { NSWorkspace.shared.open(URL(fileURLWithPath: project + "/resumes")) }

  func buildMenu() {
    let bar = NSMenu()
    func menu(_ title: String, _ items: [NSMenuItem]) {
      let top = NSMenuItem(), m = NSMenu(title: title)
      items.forEach(m.addItem); top.submenu = m; bar.addItem(top)
    }
    func item(_ t: String, _ a: Selector?, _ k: String = "", _ shift: Bool = false) -> NSMenuItem {
      let i = NSMenuItem(title: t, action: a, keyEquivalent: k)
      if shift { i.keyEquivalentModifierMask = [.command, .shift] }
      return i
    }
    func page(_ t: String, _ id: String, _ k: String = "") -> NSMenuItem {
      let i = item(t, #selector(click(_:)), k); i.target = self; i.representedObject = id; return i
    }
    let folder = item("Show Resumes in Finder", #selector(reveal)); folder.target = self
    menu("Resume Studio", [item("About Resume Studio", #selector(NSApplication.orderFrontStandardAboutPanel(_:))), .separator(),
      item("Hide Resume Studio", #selector(NSApplication.hide(_:)), "h"), .separator(), item("Quit Resume Studio", #selector(NSApplication.terminate(_:)), "q")])
    menu("File", [page("Save", "save", "s"), page("Save as New…", "copy"), page("Upload…", "upload", "o"), .separator(),
      page("Download PDF…", "download", "e"), page("Open PDF to Print", "print", "p"), .separator(),
      page("Update Website", "site"), page("View Website", "view"), .separator(), folder])
    menu("Edit", [item("Undo", Selector(("undo:")), "z"), item("Redo", Selector(("redo:")), "z", true), .separator(),
      item("Cut", #selector(NSText.cut(_:)), "x"), item("Copy", #selector(NSText.copy(_:)), "c"),
      item("Paste", #selector(NSText.paste(_:)), "v"), item("Select All", #selector(NSText.selectAll(_:)), "a")])
    menu("Window", [item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"), item("Full Screen", #selector(NSWindow.toggleFullScreen(_:)))])
    NSApp.mainMenu = bar
  }
}

let app = NSApplication.shared
let delegate = App()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
