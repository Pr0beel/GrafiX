import AppKit
import CryptoKit
import Foundation

/// Checks GitHub Releases for a newer OpenHand and, when the release carries a
/// macOS zip, replaces this app bundle after it quits and opens the new one.
@MainActor
final class UpdateChecker: NSObject {
    static let shared = UpdateChecker()

    /// Repository whose releases carry the builds.
    static let repository = "Pr0beel/OpenHard-by-ReNothingg-Pr0beel"
    private static let automaticInterval: TimeInterval = 20 * 60 * 60
    private static let lastCheckKey = "OpenHandUpdateLastCheck"
    private static let declinedKey = "OpenHandUpdateDeclined"

    private struct Asset {
        let name: String
        let url: URL
        let sha256: String?
    }

    private struct Release {
        let version: [Int]
        let versionText: String
        let notes: String
        let page: URL
        let assets: [Asset]
    }

    private var inFlight = false
    private var downloadTask: Task<URL, Error>?
    private var progressPanel: NSPanel?

    static var currentVersionText: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0.0.0"
    }

    func checkAutomaticallyIfDue() {
        let last = UserDefaults.standard.double(forKey: Self.lastCheckKey)
        guard Date().timeIntervalSince1970 - last > Self.automaticInterval else { return }
        check(userInitiated: false)
    }

    func check(userInitiated: Bool) {
        guard !inFlight else { return }
        inFlight = true
        Task {
            defer { inFlight = false }
            do {
                let release = try await fetchLatest()
                UserDefaults.standard.set(Date().timeIntervalSince1970, forKey: Self.lastCheckKey)
                let current = Self.parseVersion(Self.currentVersionText) ?? [0, 0, 0]
                guard let release, current.lexicographicallyPrecedes(release.version) else {
                    if userInitiated {
                        showMessage("Установлена последняя версия OpenHand (\(Self.currentVersionText)).")
                    }
                    return
                }
                if !userInitiated,
                   UserDefaults.standard.string(forKey: Self.declinedKey) == release.versionText { return }
                await offer(release)
            } catch {
                if userInitiated {
                    showMessage("Не удалось проверить обновления.", details: error.localizedDescription, style: .warning)
                }
            }
        }
    }

    private func offer(_ release: Release) async {
        let asset = release.assets.first {
            let name = $0.name.lowercased()
            return name.hasSuffix(".zip") && (name.contains("mac") || name.contains("darwin"))
        }
        let replaceable = asset != nil && Self.canReplaceBundle
        let alert = NSAlert()
        alert.messageText = "Доступна версия \(release.versionText)"
        var text = "Сейчас установлена \(Self.currentVersionText)."
        let notes = Self.summarize(release.notes)
        if !notes.isEmpty { text += "\n\n" + notes }
        if asset != nil && !replaceable {
            text += "\n\nПереместите OpenHand в папку «Программы», чтобы обновляться из приложения."
        }
        alert.informativeText = text
        alert.addButton(withTitle: replaceable ? "Установить и перезапустить" : "Открыть страницу выпуска")
        alert.addButton(withTitle: "Позже")
        guard alert.runModal() == .alertFirstButtonReturn else {
            UserDefaults.standard.set(release.versionText, forKey: Self.declinedKey)
            return
        }
        guard replaceable, let asset else {
            NSWorkspace.shared.open(release.page)
            return
        }
        guard readyToRestart() else { return }
        await install(asset, version: release.versionText)
    }

    /// A connected plotter must be released by the person, never by a restart.
    private func readyToRestart() -> Bool {
        guard NativeBridge.liveBridges.allObjects.contains(where: { $0.needsShutdown }) else { return true }
        showMessage("Сначала остановите запись и отключите плоттер, затем снова выберите «Проверить обновления…».")
        return false
    }

    private func install(_ asset: Asset, version: String) async {
        let work = FileManager.default.temporaryDirectory
            .appendingPathComponent("OpenHandUpdate-\(UUID().uuidString)", isDirectory: true)
        let identifier = Bundle.main.bundleIdentifier ?? ""
        let expected = asset.sha256
        let source = asset.url
        showProgress(version: version)
        let task = Task { () throws -> URL in
            try FileManager.default.createDirectory(at: work, withIntermediateDirectories: true)
            var request = URLRequest(url: source)
            request.setValue("OpenHand-Updater", forHTTPHeaderField: "User-Agent")
            let (downloaded, response) = try await URLSession.shared.download(for: request)
            let archive = work.appendingPathComponent("update.zip")
            try FileManager.default.moveItem(at: downloaded, to: archive)
            if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
                throw UpdateChecker.failure("Сервер ответил кодом \(http.statusCode).")
            }
            try Task.checkCancellation()
            // Hashing and unpacking take a moment; keep them off the main thread.
            return try await Task.detached {
                try UpdateChecker.unpack(archive: archive, into: work, expectedSHA256: expected, bundleIdentifier: identifier)
            }.value
        }
        downloadTask = task
        defer {
            downloadTask = nil
            closeProgress()
        }
        do {
            let app = try await task.value
            guard !task.isCancelled, readyToRestart() else {
                try? FileManager.default.removeItem(at: work)
                return
            }
            try relaunch(replacingWith: app, work: work)
        } catch {
            try? FileManager.default.removeItem(at: work)
            if task.isCancelled { return }
            showMessage("Не удалось обновить OpenHand.", details: error.localizedDescription, style: .warning)
        }
    }

    /// A helper waits for this process to exit, swaps the bundle and opens the new one.
    private func relaunch(replacingWith app: URL, work: URL) throws {
        let script = work.appendingPathComponent("install.sh")
        try """
        #!/bin/sh
        pid="$1"; target="$2"; source="$3"; work="$4"
        while kill -0 "$pid" 2>/dev/null; do sleep 0.2; done
        backup="$target.previous-$$"
        if mv "$target" "$backup"; then
          if mv "$source" "$target"; then rm -rf "$backup"; else mv "$backup" "$target"; fi
        fi
        open "$target"
        rm -rf "$work"
        """.write(to: script, atomically: true, encoding: .utf8)
        let helper = Process()
        helper.executableURL = URL(fileURLWithPath: "/bin/sh")
        helper.arguments = [
            script.path,
            String(ProcessInfo.processInfo.processIdentifier),
            Bundle.main.bundleURL.path,
            app.path,
            work.path
        ]
        try helper.run()
        NSApp.terminate(nil)
    }

    // MARK: - Progress

    private func showProgress(version: String) {
        let panel = NSPanel(
            contentRect: NSRect(x: 0, y: 0, width: 380, height: 112),
            styleMask: [.titled],
            backing: .buffered,
            defer: false)
        panel.title = "Обновление OpenHand"
        panel.isReleasedWhenClosed = false
        let label = NSTextField(labelWithString: "Загрузка версии \(version)…")
        let bar = NSProgressIndicator()
        bar.style = .bar
        bar.isIndeterminate = true
        bar.startAnimation(nil)
        let cancel = NSButton(title: "Отмена", target: self, action: #selector(cancelDownload))
        cancel.keyEquivalent = "\u{1b}"
        let stack = NSStackView(views: [label, bar, cancel])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 12
        stack.edgeInsets = NSEdgeInsets(top: 16, left: 20, bottom: 16, right: 20)
        stack.translatesAutoresizingMaskIntoConstraints = false
        let content = NSView()
        content.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            stack.topAnchor.constraint(equalTo: content.topAnchor),
            stack.bottomAnchor.constraint(equalTo: content.bottomAnchor),
            bar.widthAnchor.constraint(equalToConstant: 340)
        ])
        panel.contentView = content
        panel.center()
        panel.makeKeyAndOrderFront(nil)
        progressPanel = panel
    }

    @objc private func cancelDownload() {
        downloadTask?.cancel()
        closeProgress()
    }

    private func closeProgress() {
        progressPanel?.close()
        progressPanel = nil
    }

    // MARK: - Helpers

    private func showMessage(_ title: String, details: String? = nil, style: NSAlert.Style = .informational) {
        let alert = NSAlert()
        alert.alertStyle = style
        alert.messageText = title
        if let details { alert.informativeText = details }
        alert.runModal()
    }

    /// Replacing needs write access next to the bundle; a translocated copy cannot be replaced.
    private static var canReplaceBundle: Bool {
        let bundle = Bundle.main.bundleURL
        if bundle.path.contains("/AppTranslocation/") { return false }
        let manager = FileManager.default
        return manager.isWritableFile(atPath: bundle.deletingLastPathComponent().path) &&
            manager.isWritableFile(atPath: bundle.path)
    }

    static func parseVersion(_ text: String) -> [Int]? {
        guard let range = text.range(of: #"\d+\.\d+(\.\d+)?"#, options: .regularExpression) else { return nil }
        var parts = text[range].split(separator: ".").compactMap { Int($0) }
        while parts.count < 3 { parts.append(0) }
        return Array(parts.prefix(3))
    }

    private static func summarize(_ notes: String) -> String {
        let lines = notes.replacingOccurrences(of: "\r", with: "")
            .split(separator: "\n")
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
            .prefix(8)
        let text = lines.joined(separator: "\n")
        return text.count > 600 ? String(text.prefix(600)) + "…" : text
    }

    private func fetchLatest() async throws -> Release? {
        var request = URLRequest(url: URL(string: "https://api.github.com/repos/\(Self.repository)/releases/latest")!)
        request.timeoutInterval = 20
        request.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        // GitHub requires a User-Agent; it names the program only.
        request.setValue("OpenHand-Updater", forHTTPHeaderField: "User-Agent")
        let (data, response) = try await URLSession.shared.data(for: request)
        if let http = response as? HTTPURLResponse {
            if http.statusCode == 404 { return nil }
            if http.statusCode == 403 {
                throw Self.failure("GitHub временно ограничил число запросов. Попробуйте позже.")
            }
            guard (200..<300).contains(http.statusCode) else {
                throw Self.failure("Сервер ответил кодом \(http.statusCode).")
            }
        }
        guard let root = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let tag = root["tag_name"] as? String,
              let version = Self.parseVersion(tag) else { return nil }
        var assets: [Asset] = []
        for item in root["assets"] as? [[String: Any]] ?? [] {
            guard let name = item["name"] as? String,
                  let link = item["browser_download_url"] as? String,
                  let url = URL(string: link) else { continue }
            var sha256: String?
            if let digest = item["digest"] as? String, digest.lowercased().hasPrefix("sha256:") {
                sha256 = String(digest.dropFirst(7)).lowercased()
            }
            assets.append(Asset(name: name, url: url, sha256: sha256))
        }
        let fallbackPage = URL(string: "https://github.com/\(Self.repository)/releases")!
        let page = (root["html_url"] as? String).flatMap { URL(string: $0) } ?? fallbackPage
        return Release(
            version: version,
            versionText: version.map { String($0) }.joined(separator: "."),
            notes: root["body"] as? String ?? "",
            page: page,
            assets: assets)
    }

    // MARK: - Work off the main thread

    private nonisolated static func failure(_ message: String) -> NSError {
        NSError(domain: "OpenHandUpdate", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
    }

    /// Verifies the archive, unpacks it and returns the OpenHand.app inside.
    private nonisolated static func unpack(
        archive: URL,
        into work: URL,
        expectedSHA256: String?,
        bundleIdentifier: String
    ) throws -> URL {
        if let expectedSHA256 {
            let handle = try FileHandle(forReadingFrom: archive)
            defer { try? handle.close() }
            var hasher = SHA256()
            while let chunk = try handle.read(upToCount: 1 << 20), !chunk.isEmpty {
                hasher.update(data: chunk)
            }
            let actual = hasher.finalize().map { String(format: "%02x", $0) }.joined()
            guard actual == expectedSHA256 else { throw failure("Контрольная сумма обновления не совпадает.") }
        }
        let unpacked = work.appendingPathComponent("unpacked", isDirectory: true)
        let ditto = Process()
        ditto.executableURL = URL(fileURLWithPath: "/usr/bin/ditto")
        ditto.arguments = ["-x", "-k", archive.path, unpacked.path]
        try ditto.run()
        ditto.waitUntilExit()
        guard ditto.terminationStatus == 0 else {
            throw failure("Не удалось распаковать обновление (код \(ditto.terminationStatus)).")
        }
        let contents = try FileManager.default.contentsOfDirectory(at: unpacked, includingPropertiesForKeys: nil)
        guard let app = contents.first(where: { $0.pathExtension == "app" }),
              Bundle(url: app)?.bundleIdentifier == bundleIdentifier else {
            throw failure("В архиве обновления нет OpenHand.app.")
        }
        return app
    }
}
