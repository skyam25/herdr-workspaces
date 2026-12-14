// One line per request from the docked window. Read window metadata only.
// Don't pass other apps' identities, titles or bounds back to the host.
import AppKit
import CoreGraphics

let surface = Int(CommandLine.arguments[1])!
let bundle = "dev.herdr.app"

func sample() -> [String: Any] {
    guard let rows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else {
        return ["error": true]
    }
    let apps = NSRunningApplication.runningApplications(withBundleIdentifier: bundle)
    let owners = Set(apps.map { Int($0.processIdentifier) })
    let windows = rows.filter { ($0["kCGWindowLayer"] as? Int) == 0 && ($0["kCGWindowAlpha"] as? Double ?? 1) > 0 }
    func bounds(_ row: [String: Any]) -> CGRect {
        guard let rect = row["kCGWindowBounds"] as? [String: Any] else { return .zero }
        return CGRect(dictionaryRepresentation: rect as CFDictionary) ?? .zero
    }
    let targets = windows.indices.filter {
        owners.contains(windows[$0]["kCGWindowOwnerPID"] as? Int ?? -1) && bounds(windows[$0]).width >= 480
    }
    guard targets.count == 1, let index = targets.first else {
        return ["missing": true, "ambiguous": targets.count > 1]
    }
    let host = windows[index]
    let box = bounds(host)
    let above = windows[..<index]
    let covered = above.contains { ($0["kCGWindowNumber"] as? Int) != surface && box.intersects(bounds($0)) }
    return ["id": host["kCGWindowNumber"]!, "x": box.minX, "y": box.minY,
            "width": box.width, "height": box.height, "covered": covered,
            "behind": !above.contains { ($0["kCGWindowNumber"] as? Int) == surface }]
}

// EOF also ends the helper if Electron dies.
while readLine() != nil {
    autoreleasepool {
        let data = try! JSONSerialization.data(withJSONObject: sample())
        FileHandle.standardOutput.write(data + Data([10]))
    }
}
