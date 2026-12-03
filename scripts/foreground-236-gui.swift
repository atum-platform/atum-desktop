import AppKit
import ApplicationServices

func stop(_ message: String) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(2)
}

func attr(_ element: AXUIElement, _ key: String) -> CFTypeRef? {
    var value: CFTypeRef?
    return AXUIElementCopyAttributeValue(element, key as CFString, &value) == .success ? value : nil
}

func windows(_ app: NSRunningApplication) -> [AXUIElement] {
    attr(AXUIElementCreateApplication(app.processIdentifier), kAXWindowsAttribute) as? [AXUIElement] ?? []
}

func dockItem(_ element: AXUIElement, title: String, depth: Int = 0) -> AXUIElement? {
    if attr(element, kAXSubroleAttribute) as? String == "AXApplicationDockItem",
       attr(element, kAXTitleAttribute) as? String == title { return element }
    guard depth < 5 else { return nil }
    for child in attr(element, kAXChildrenAttribute) as? [AXUIElement] ?? [] {
        if let found = dockItem(child, title: title, depth: depth + 1) { return found }
    }
    return nil
}

func onScreenOwners() -> [pid_t] {
    let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
        as? [[String: Any]] ?? []
    return rows.compactMap { row in
        guard row[kCGWindowLayer as String] as? Int == 0 else { return nil }
        return row[kCGWindowOwnerPID as String] as? pid_t
    }
}

func emit(_ object: [String: Any]) {
    print(String(decoding: try! JSONSerialization.data(withJSONObject: object, options: .sortedKeys), as: UTF8.self))
}

let arguments = Array(CommandLine.arguments.dropFirst())
guard let command = arguments.first else { stop("missing command") }
let canPost = CGPreflightPostEventAccess()
let canAX = AXIsProcessTrusted()
let front = NSWorkspace.shared.frontmostApplication
if command == "capabilities" {
    let aqua = CGSessionCopyCurrentDictionary() as? [String: Any] ?? [:]
    // The SDK macro kCGSessionOnConsoleKey expands to this dictionary key.
    let console = aqua["kCGSSessionOnConsoleKey"] as? Bool
    emit(["aquaConsole": console.map { $0 as Any } ?? NSNull(), "frontmostPID": front?.processIdentifier ?? 0,
          "onScreenNormalWindows": onScreenOwners().count, "canPost": canPost, "accessibility": canAX])
    exit(0)
}

if command == "require-desktop" {
    for _ in 0..<40 {
        if let finder = NSWorkspace.shared.frontmostApplication,
           finder.bundleIdentifier == "com.apple.finder",
           onScreenOwners().contains(finder.processIdentifier) {
            print("Finder is frontmost and its window is present in the on-screen stack")
            exit(0)
        }
        Thread.sleep(forTimeInterval: 0.25)
    }
    stop("runner did not expose a frontmost on-screen Finder window")
}

guard arguments.count >= 2 else { stop("missing fixture identity") }
let id = arguments[1]
guard let app = NSRunningApplication.runningApplications(withBundleIdentifier: id).first else {
    if command == "state" { emit(["running": false]); exit(0) }
    stop("fixture app is not running")
}

switch command {
case "state":
    let occlusion = onScreenOwners()
    let minimized = canAX && windows(app).contains { attr($0, kAXMinimizedAttribute) as? Bool == true }
    emit(["running": true, "pid": app.processIdentifier, "active": front?.processIdentifier == app.processIdentifier,
          "frontmostBundle": front?.bundleIdentifier ?? "",
          "hidden": app.isHidden, "onScreen": occlusion.contains(app.processIdentifier),
          "topNormal": occlusion.first == app.processIdentifier, "minimized": minimized,
          "canPost": canPost, "accessibility": canAX])
case "hide":
    guard app.hide() else { stop("NSRunningApplication.hide failed") }
case "minimize":
    guard canAX, let window = windows(app).first,
          AXUIElementSetAttributeValue(window, kAXMinimizedAttribute as CFString, kCFBooleanTrue) == .success
    else { stop("AX could not minimize the candidate window") }
case "dock-click":
    guard canAX && canPost, arguments.count == 3,
          let dock = NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.dock").first,
          let item = dockItem(AXUIElementCreateApplication(dock.processIdentifier), title: arguments[2]),
          let positionRef = attr(item, kAXPositionAttribute),
          let sizeRef = attr(item, kAXSizeAttribute),
          CFGetTypeID(positionRef) == AXValueGetTypeID(), CFGetTypeID(sizeRef) == AXValueGetTypeID()
    else { stop("Dock item or input permission is unavailable") }
    var topLeft = CGPoint.zero
    var size = CGSize.zero
    guard AXValueGetValue(positionRef as! AXValue, .cgPoint, &topLeft),
          AXValueGetValue(sizeRef as! AXValue, .cgSize, &size),
          size.width > 0 && size.height > 0 else { stop("Dock item has no screen bounds") }
    let point = CGPoint(x: topLeft.x + size.width / 2, y: topLeft.y + size.height / 2)
    guard let down = CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown, mouseCursorPosition: point, mouseButton: .left),
          let up = CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: point, mouseButton: .left)
    else { stop("cannot construct Dock pointer input") }
    down.post(tap: .cghidEventTap)
    up.post(tap: .cghidEventTap)
    print("Posted a macOS pointer click to the candidate's Dock item")
default:
    stop("unknown fixture command")
}
