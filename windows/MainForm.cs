using System.Diagnostics;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace OpenHand;

internal sealed class MainForm : Form, IMessageFilter
{
    private const string ApplicationHost = "app.openhand.local";
    private const long MaximumDocumentBytes = 64L * 1024 * 1024;
    private const int HealthCheckAttempts = 80; // × 250 ms = 20 s
    private const int DwmwaUseImmersiveDarkModeBefore20H1 = 19;
    private const int DwmwaUseImmersiveDarkMode = 20;
    private const int DwmwaBorderColor = 34;
    private const int DwmwaCaptionColor = 35;
    private const int DwmwaTextColor = 36;
    private const int DwmColorDefault = -1;
    private static readonly HashSet<string> SupportedDocumentExtensions =
        new(StringComparer.OrdinalIgnoreCase) { ".gcode", ".nc", ".tap" };

    private readonly WebView2 _webView = new() { Dock = DockStyle.Fill };
    private readonly string? _initialDocument;
    private NativeBridge? _nativeBridge;
    private PendingDocument? _pendingDocument;
    private readonly Dictionary<string, ToolStripMenuItem> _menuItems = new();
    private string _menuWorkspace = "document";
    private bool _menuLocked;
    private bool _menuReady;
    private bool _menuEditor = true;
    private bool _menuSettings = true;
    private string _menuAppearance = "system";
    private bool _runtimeReady;
    private bool _loadingErrorShown;
    private bool _escapePressed;
    private bool _awaitingClose;
    private bool _allowClose;
    private bool _pageRecoveryInFlight;
    private string? _permittedNavigation;
    private ulong? _recoveryNavigationId;
    private bool _updateInFlight;
    private bool _automaticUpdateScheduled;
    private WebAssets? _webAssets;

    private async Task ReplacePageAfterStoppingAsync(string? url = null)
    {
        if (_pageRecoveryInFlight || _awaitingClose || _allowClose || IsDisposed) return;
        _pageRecoveryInFlight = true;
        _recoveryNavigationId = null;
        _runtimeReady = false;
        _menuReady = false;
        UpdateMenu();
        var destination = url ?? _webView.Source?.AbsoluteUri ?? $"https://{ApplicationHost}/index.html";
        try
        {
            try { if (_nativeBridge is not null) await _nativeBridge.PrepareForPageChangeAsync(); }
            catch (Exception error) { Debug.WriteLine($"STOP before page recovery: {error.Message}"); }
            if (_awaitingClose || _allowClose || IsDisposed)
            {
                _pageRecoveryInFlight = false;
                _permittedNavigation = null;
                _recoveryNavigationId = null;
                _nativeBridge?.FinishPageChange();
                return;
            }
            _permittedNavigation = destination;
            _webView.CoreWebView2.Navigate(destination);
        }
        catch (Exception error)
        {
            _pageRecoveryInFlight = false;
            _permittedNavigation = null;
            _recoveryNavigationId = null;
            _nativeBridge?.FinishPageChange();
            ShowFatalError($"Не удалось восстановить интерфейс. Перезапустите GrafiX.\n\n{error.Message}");
        }
    }

    public MainForm(string? initialDocument)
    {
        _initialDocument = initialDocument;
        Text = "GrafiX";
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(1440, 900);
        MinimumSize = new Size(980, 680);
        AutoScaleMode = AutoScaleMode.Dpi;
        AllowDrop = true;
        Controls.Add(_webView);
        var menu = new MenuStrip { Renderer = new FlatMenuRenderer() };
        ToolStripMenuItem Add(ToolStripMenuItem parent, string label, string action, Keys shortcut = Keys.None) {
            var item = new ToolStripMenuItem(label) { ShortcutKeys = shortcut };
            item.Click += async (_, _) => await RunMenuCommand(action);
            parent.DropDownItems.Add(item); _menuItems[action] = item; return item;
        }
        var fileMenu = new ToolStripMenuItem("Файл");
        Add(fileMenu, "Открыть G-code…", "open", Keys.Control | Keys.O);
        Add(fileMenu, "Печать…", "print", Keys.Control | Keys.P);
        menu.Items.Add(fileMenu);
        var workspaceMenu = new ToolStripMenuItem("Рабочее пространство");
        Add(workspaceMenu, "Документ", "document", Keys.Control | Keys.Shift | Keys.D1);
        Add(workspaceMenu, "Мастерская плоттера", "workshop", Keys.Control | Keys.Shift | Keys.D2);
        Add(workspaceMenu, "Плоттер", "device", Keys.Control | Keys.Shift | Keys.D3);
        workspaceMenu.DropDownItems.Add(new ToolStripSeparator());
        Add(workspaceMenu, "Редактор текста", "editor", Keys.Control | Keys.Alt | Keys.E);
        Add(workspaceMenu, "Панель настроек", "settings", Keys.Control | Keys.Alt | Keys.S);
        workspaceMenu.DropDownItems.Add(new ToolStripSeparator());
        var themeMenu = new ToolStripMenuItem("Оформление");
        Add(themeMenu, "Как в системе", "appearance:system");
        Add(themeMenu, "Светлое", "appearance:light");
        Add(themeMenu, "Тёмное", "appearance:dark");
        workspaceMenu.DropDownItems.Add(themeMenu);
        menu.Items.Add(workspaceMenu);
        UpdateMenu();

        var plotterMenu = new ToolStripMenuItem("Плоттер");
        var stopItem = new ToolStripMenuItem("СТОП — отменить движения") { ShortcutKeys = Keys.Control | Keys.OemPeriod };
        stopItem.Click += async (_, _) => { if (_nativeBridge is { } bridge) await bridge.StopFromNativeUIAsync(); };
        plotterMenu.DropDownItems.Add(stopItem);
        menu.Items.Add(plotterMenu);

        var helpMenu = new ToolStripMenuItem("Справка");
        var checkUpdates = new ToolStripMenuItem("Проверить обновления…");
        checkUpdates.Click += async (_, _) => await CheckForUpdatesAsync(userInitiated: true);
        helpMenu.DropDownItems.Add(checkUpdates);
        helpMenu.DropDownItems.Add(new ToolStripMenuItem($"Версия {UpdateService.CurrentVersionText}") { Enabled = false });
        helpMenu.DropDownItems.Add(new ToolStripSeparator());
        var contact = new ToolStripMenuItem("Связаться с разработчиком");
        contact.Click += (_, _) => OpenExternalUri(new Uri(UpdateService.IssuesPage));
        helpMenu.DropDownItems.Add(contact); menu.Items.Add(helpMenu);
        MainMenuStrip = menu;
        Controls.Add(menu);
        Application.AddMessageFilter(this);
        LoadApplicationIcon();
        Shown += async (_, _) => await InitializeWebViewAsync();
        DragEnter += HandleDragEnter;
        DragDrop += HandleDragDrop;
    }

    private void ReceiveMenuState(object? sender, CoreWebView2WebMessageReceivedEventArgs args) {
        try {
            using var doc = JsonDocument.Parse(args.WebMessageAsJson);
            var root = doc.RootElement;
            if (!root.TryGetProperty("bridge", out var bridge) || bridge.GetString() != "menu") return;
            if (root.TryGetProperty("print", out var print) && print.ValueKind == JsonValueKind.True) {
                _webView.CoreWebView2?.ShowPrintUI(CoreWebView2PrintDialogKind.Browser);
                return;
            }
            if (root.TryGetProperty("workspace", out var workspace) && workspace.ValueKind == JsonValueKind.String) { _menuWorkspace = workspace.GetString() ?? "document"; _menuReady = true; }
            if (TryReadBoolean(root, "locked", out var locked)) _menuLocked = locked;
            if (TryReadBoolean(root, "editor", out var editor)) _menuEditor = editor;
            if (TryReadBoolean(root, "settings", out var settings)) _menuSettings = settings;
            if (root.TryGetProperty("appearance", out var appearance) && appearance.ValueKind == JsonValueKind.String) _menuAppearance = appearance.GetString() ?? "system";
            UpdateMenu();
        } catch (JsonException) { }
    }
    private static bool TryReadBoolean(JsonElement root, string property, out bool value) {
        value = false;
        if (!root.TryGetProperty(property, out var element) ||
            element.ValueKind is not (JsonValueKind.True or JsonValueKind.False)) return false;
        value = element.GetBoolean();
        return true;
    }
    private void UpdateMenu() {
        foreach (var (action, item) in _menuItems) {
            item.Enabled = _menuReady && (!_menuLocked || action.StartsWith("appearance:"));
            if (action is "editor" or "settings" or "print") item.Enabled &= _menuWorkspace == "document";
            item.Checked = action switch {
                "document" => _menuWorkspace == "document", "workshop" => _menuWorkspace == "workshop",
                "device" => _menuWorkspace == "device",
                "editor" => _menuEditor, "settings" => _menuSettings,
                _ => action == "appearance:" + _menuAppearance
            };
        }
    }
    private async Task RunMenuCommand(string action) {
        var core = _webView.CoreWebView2;
        if (core is null) return;
        if (action == "open") {
            using var dialog = new OpenFileDialog { Filter = "G-code|*.gcode;*.nc;*.tap", Multiselect = false };
            if (dialog.ShowDialog(this) == DialogResult.OK) await OpenDocumentAsync(dialog.FileName);
        } else if (action == "print") core.ShowPrintUI(CoreWebView2PrintDialogKind.Browser);
        else {
            var eventName = action is "document" or "workshop" or "device" ? "openhand:workspace" : "openhand:menu-command";
            await core.ExecuteScriptAsync($"window.dispatchEvent(new CustomEvent('{eventName}',{{detail:{JsonSerializer.Serialize(action)}}}));");
        }
    }

    private async Task InitializeWebViewAsync()
    {
        string? webRoot = null;
        try
        {
            _webAssets = WebAssets.OpenEmbedded();
            if (_webAssets is null) webRoot = WebAssets.FolderBesideProgram();
        }
        catch (Exception error)
        {
            ShowFatalError($"Не удалось прочитать интерфейс GrafiX.\n\n{error.Message}");
            return;
        }
        if (_webAssets is null && webRoot is null)
        {
            ShowFatalError(
                "Не найдены ресурсы GrafiX.\n\n" +
                "Выполните «npm run build:web» в корне проекта и пересоберите Windows-приложение.");
            return;
        }

        try
        {
            var userDataFolder = AppStorage.WebViewProfile();
            Directory.CreateDirectory(userDataFolder);
            var environment = await CoreWebView2Environment.CreateAsync(
                userDataFolder: userDataFolder);
            await _webView.EnsureCoreWebView2Async(environment);
        }
        catch (WebView2RuntimeNotFoundException)
        {
            ShowFatalError(
                "Не найден Microsoft Edge WebView2 Runtime.\n\n" +
                "Установите Evergreen WebView2 Runtime и снова запустите GrafiX.");
            return;
        }
        catch (Exception error)
        {
            ShowFatalError($"Не удалось запустить WebView2: {error.Message}");
            return;
        }

        var core = _webView.CoreWebView2;
        ConfigureWebView(core, webRoot);
        _nativeBridge = new NativeBridge(this, core, ApplyWindowTheme);
        _webView.KeyDown += (_, args) => {
            if (args.KeyCode != Keys.Escape || _nativeBridge?.HasActiveConnection != true) return;
            args.Handled = true;
            if (!_escapePressed) {
                _escapePressed = true;
                _nativeBridge.LatchEmergencyStop();
                BeginInvoke(new Action(() => { _ = _nativeBridge.StopFromNativeUIAsync(); }));
            }
        };
        _webView.KeyUp += (_, args) => { if (args.KeyCode == Keys.Escape) _escapePressed = false; };
        _webView.LostFocus += (_, _) => _escapePressed = false;
        core.WebMessageReceived += _nativeBridge.HandleWebMessage;
        core.WebMessageReceived += ReceiveMenuState;
        await core.AddScriptToExecuteOnDocumentCreatedAsync(
            NativeScripts.SerialShim);
        core.Navigate($"https://{ApplicationHost}/index.html");

        if (_initialDocument is not null)
        {
            await OpenDocumentAsync(_initialDocument);
        }
    }

    private void ConfigureWebView(CoreWebView2 core, string? webRoot)
    {
        if (_webAssets is not null)
        {
            core.AddWebResourceRequestedFilter($"https://{ApplicationHost}/*", CoreWebView2WebResourceContext.All);
            core.WebResourceRequested += ServeEmbeddedAsset;
        }
        else if (webRoot is not null)
        {
            core.SetVirtualHostNameToFolderMapping(
                ApplicationHost,
                webRoot,
                CoreWebView2HostResourceAccessKind.DenyCors);
        }

        core.Settings.IsScriptEnabled = true;
        core.Settings.AreDefaultScriptDialogsEnabled = true;
        core.Settings.AreDefaultContextMenusEnabled = true;
        core.Settings.IsZoomControlEnabled = false;
        core.Settings.IsPinchZoomEnabled = false;
        _webView.ZoomFactor = 1.0;
#if DEBUG
        core.Settings.AreDevToolsEnabled = true;
#else
        core.Settings.AreDevToolsEnabled = false;
#endif
        core.Settings.IsStatusBarEnabled = false;

        core.NavigationStarting += HandleNavigationStarting;
        core.NavigationCompleted += HandleNavigationCompleted;
        core.NewWindowRequested += HandleNewWindowRequested;
        core.DownloadStarting += HandleDownloadStarting;
        core.ProcessFailed += async (_, failure) =>
        {
            if (failure.ProcessFailedKind is not (CoreWebView2ProcessFailedKind.RenderProcessExited or
                CoreWebView2ProcessFailedKind.RenderProcessUnresponsive or CoreWebView2ProcessFailedKind.BrowserProcessExited)) return;
            if (_pageRecoveryInFlight && _recoveryNavigationId is not null)
            {
                _pageRecoveryInFlight = false;
                _permittedNavigation = null;
                _recoveryNavigationId = null;
                _nativeBridge?.FinishPageChange();
                ShowFatalError("Интерфейс снова завершился во время восстановления. Перезапустите GrafiX.");
                return;
            }
            await ReplacePageAfterStoppingAsync();
        };
    }

    /// <summary>Answers every request to the application host from the interface inside the program.</summary>
    private async void ServeEmbeddedAsset(object? sender, CoreWebView2WebResourceRequestedEventArgs eventArgs)
    {
        var assets = _webAssets;
        if (assets is null || !Uri.TryCreate(eventArgs.Request.Uri, UriKind.Absolute, out var uri) ||
            !string.Equals(uri.Host, ApplicationHost, StringComparison.OrdinalIgnoreCase))
        {
            return;
        }

        var path = Uri.UnescapeDataString(uri.AbsolutePath).TrimStart('/');
        if (path.Length == 0) path = WebAssets.EntryFile;
        var deferral = eventArgs.GetDeferral();
        try
        {
            // Fonts are several megabytes; unpack them off the window's thread.
            var data = await Task.Run(() => assets.Read(path));
            var environment = _webView.CoreWebView2?.Environment;
            if (environment is null) return;
            eventArgs.Response = data is null
                ? environment.CreateWebResourceResponse(null, 404, "Not Found", "Content-Type: text/plain; charset=utf-8")
                : environment.CreateWebResourceResponse(
                    new MemoryStream(data, writable: false),
                    200,
                    "OK",
                    $"Content-Type: {WebAssets.ContentType(path)}\r\nCache-Control: no-cache");
        }
        catch (Exception error)
        {
            Debug.WriteLine($"Embedded asset {path} failed: {error.Message}");
        }
        finally
        {
            deferral.Complete();
        }
    }

    private void HandleNavigationStarting(
        object? sender,
        CoreWebView2NavigationStartingEventArgs eventArgs)
    {
        if (!Uri.TryCreate(eventArgs.Uri, UriKind.Absolute, out var uri))
        {
            eventArgs.Cancel = true;
            return;
        }

        var allowed =
            (uri.Scheme == Uri.UriSchemeHttps &&
             string.Equals(uri.Host, ApplicationHost, StringComparison.OrdinalIgnoreCase)) ||
            uri.Scheme == "about" ||
            uri.Scheme == "blob";
        if (allowed)
        {
            if (string.Equals(_permittedNavigation, uri.AbsoluteUri, StringComparison.Ordinal))
            {
                _permittedNavigation = null;
                _recoveryNavigationId = eventArgs.NavigationId;
                return;
            }
            if (_pageRecoveryInFlight) { eventArgs.Cancel = true; return; }
            var current = _webView.Source;
            var fragmentOnly = current is not null && current.Fragment != uri.Fragment &&
                new UriBuilder(current) { Fragment = "" }.Uri == new UriBuilder(uri) { Fragment = "" }.Uri;
            if (_nativeBridge?.NeedsPageTransitionStop == true && !fragmentOnly)
            {
                eventArgs.Cancel = true;
                _ = ReplacePageAfterStoppingAsync(uri.AbsoluteUri);
            }
            return;
        }

        eventArgs.Cancel = true;
        OpenExternalUri(uri);
    }

    private async void HandleNavigationCompleted(
        object? sender,
        CoreWebView2NavigationCompletedEventArgs eventArgs)
    {
        if (_pageRecoveryInFlight && (_recoveryNavigationId is null || eventArgs.NavigationId != _recoveryNavigationId)) return;
        if (!eventArgs.IsSuccess)
        {
            if (eventArgs.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
            _pageRecoveryInFlight = false;
            _permittedNavigation = null;
            _recoveryNavigationId = null;
            _nativeBridge?.FinishPageChange();
            ShowLoadingError($"Ошибка навигации WebView2: {eventArgs.WebErrorStatus}.");
            return;
        }

        _pageRecoveryInFlight = false;
        _permittedNavigation = null;
        _recoveryNavigationId = null;
        _nativeBridge?.FinishPageChange();
        _loadingErrorShown = false;

        // A slow computer may need a few seconds to unpack and start the interface.
        for (var attempt = 0; attempt < HealthCheckAttempts; attempt++)
        {
            if (IsDisposed || _allowClose || _webView.CoreWebView2 is not { } core) return;
            try
            {
                var encoded = await core.ExecuteScriptAsync(
                    """
                    JSON.stringify({
                      rootChildren: document.getElementById("root")?.childElementCount ?? 0,
                      serialReady: Boolean(navigator.serial),
                      title: document.title
                    })
                    """);
                var json = JsonSerializer.Deserialize<string>(encoded);
                if (json is not null)
                {
                    using var health = JsonDocument.Parse(json);
                    var root = health.RootElement;
                    var rootReady =
                        root.GetProperty("rootChildren").GetInt32() > 0;
                    var serialReady =
                        root.GetProperty("serialReady").GetBoolean();
                    if (rootReady && serialReady)
                    {
                        _runtimeReady = true;
                        await DeliverPendingDocumentAsync();
                        ScheduleAutomaticUpdateCheck();
                        return;
                    }
                }
            }
            catch (Exception error)
            {
                // The page may still be starting or already replaced; an exception
                // here must not escape this async void handler and end the program.
                Debug.WriteLine($"Interface health check failed: {error.Message}");
            }

            await Task.Delay(250);
        }

        if (IsDisposed || _allowClose) return;
        ShowLoadingError(
            "React-интерфейс или нативный Serial API не инициализировались.");
    }

    private static void HandleNewWindowRequested(
        object? sender,
        CoreWebView2NewWindowRequestedEventArgs eventArgs)
    {
        eventArgs.Handled = true;
        if (Uri.TryCreate(eventArgs.Uri, UriKind.Absolute, out var uri))
        {
            OpenExternalUri(uri);
        }
    }

    private void HandleDownloadStarting(
        object? sender,
        CoreWebView2DownloadStartingEventArgs eventArgs)
    {
        var proposedName = Path.GetFileName(eventArgs.ResultFilePath);
        using var panel = new SaveFileDialog
        {
            FileName = string.IsNullOrWhiteSpace(proposedName)
                ? "grafix-file"
                : proposedName,
            Filter = "Все файлы (*.*)|*.*",
            OverwritePrompt = true,
            RestoreDirectory = true
        };

        if (panel.ShowDialog(this) != DialogResult.OK)
        {
            eventArgs.Cancel = true;
            return;
        }

        eventArgs.ResultFilePath = panel.FileName;
        eventArgs.Handled = true;
    }

    private void HandleDragEnter(object? sender, DragEventArgs eventArgs)
    {
        eventArgs.Effect = TryGetDroppedDocument(eventArgs, out _)
            ? DragDropEffects.Copy
            : DragDropEffects.None;
    }

    private async void HandleDragDrop(object? sender, DragEventArgs eventArgs)
    {
        if (TryGetDroppedDocument(eventArgs, out var path))
        {
            await OpenDocumentAsync(path);
        }
    }

    private static bool TryGetDroppedDocument(
        DragEventArgs eventArgs,
        out string path)
    {
        path = string.Empty;
        if (!eventArgs.Data!.GetDataPresent(DataFormats.FileDrop) ||
            eventArgs.Data.GetData(DataFormats.FileDrop) is not string[] files)
        {
            return false;
        }

        var selected = files.FirstOrDefault(file =>
            File.Exists(file) &&
            SupportedDocumentExtensions.Contains(Path.GetExtension(file)));
        if (selected is null)
        {
            return false;
        }

        path = selected;
        return true;
    }

    private async Task OpenDocumentAsync(string path)
    {
        if (!SupportedDocumentExtensions.Contains(Path.GetExtension(path)))
        {
            MessageBox.Show(
                this,
                "Поддерживаются файлы .gcode, .nc и .tap.",
                "Не удалось открыть G-code",
                MessageBoxButtons.OK,
                MessageBoxIcon.Warning);
            return;
        }

        try
        {
            var fileInfo = new FileInfo(path);
            if (fileInfo.Length > MaximumDocumentBytes)
            {
                MessageBox.Show(
                    this,
                    "Файл G-code больше 64 МБ. Разделите задание на несколько файлов.",
                    "Не удалось открыть G-code",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning);
                return;
            }
            var bytes = await File.ReadAllBytesAsync(path);
            if (bytes.LongLength > MaximumDocumentBytes)
            {
                MessageBox.Show(
                    this,
                    "Файл G-code больше 64 МБ. Разделите задание на несколько файлов.",
                    "Не удалось открыть G-code",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning);
                return;
            }
            _pendingDocument = new PendingDocument(
                Path.GetFileName(path),
                "text/plain;charset=utf-8",
                Convert.ToBase64String(bytes));
            await DeliverPendingDocumentAsync();
        }
        catch (Exception error)
        {
            MessageBox.Show(
                this,
                $"Не удалось прочитать файл: {error.Message}",
                "Не удалось открыть G-code",
                MessageBoxButtons.OK,
                MessageBoxIcon.Warning);
        }
    }

    private async Task DeliverPendingDocumentAsync()
    {
        if (!_runtimeReady || _pendingDocument is null ||
            _webView.CoreWebView2 is null)
        {
            return;
        }

        var payload = JsonSerializer.Serialize(_pendingDocument);
        var delivered = await _webView.CoreWebView2.ExecuteScriptAsync(
            $"""
             window.__openhandReceiveFile
               ? (window.__openhandReceiveFile({payload}), true)
               : false
             """);
        if (string.Equals(delivered, "true", StringComparison.OrdinalIgnoreCase))
        {
            _pendingDocument = null;
        }
    }

    private async void ScheduleAutomaticUpdateCheck()
    {
        if (_automaticUpdateScheduled || !UpdateService.AutomaticCheckDue()) return;
        _automaticUpdateScheduled = true;
        // Let the interface settle before any network request or prompt.
        await Task.Delay(TimeSpan.FromSeconds(8));
        if (!IsDisposed) await CheckForUpdatesAsync(userInitiated: false);
    }

    /// <summary>
    /// Asks GitHub for the latest release. An automatic check stays silent unless
    /// there is a version the person has not turned down yet.
    /// </summary>
    private async Task CheckForUpdatesAsync(bool userInitiated)
    {
        if (_updateInFlight || IsDisposed || _awaitingClose || _allowClose) return;
        _updateInFlight = true;
        try
        {
            ReleaseInfo? release;
            using (var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20)))
                release = await UpdateService.FetchLatestAsync(timeout.Token);
            UpdateService.MarkChecked();
            var current = UpdateService.CurrentVersionText;
            if (release is null || release.Version <= UpdateService.CurrentVersion)
            {
                if (userInitiated)
                    MessageBox.Show(this, $"Установлена последняя версия GrafiX ({current}).",
                        "Обновления", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            if (!userInitiated && UpdateService.WasDeclined(release.Version)) return;

            var available = release.Version.ToString(3);
            var asset = UpdateService.PickWindowsExecutable(release);
            var replaceable = asset is not null && UpdateService.CanReplaceExecutable();
            var notes = SummarizeReleaseNotes(release.Notes);
            var question = replaceable
                ? "Скачать и установить сейчас? GrafiX перезапустится, документ и настройки сохранятся."
                : "Открыть страницу выпуска, чтобы скачать его вручную?";
            var answer = MessageBox.Show(
                this,
                $"Доступна версия {available}. Сейчас установлена {current}.\n\n" +
                (notes.Length > 0 ? notes + "\n\n" : "") + question,
                "Доступно обновление GrafiX",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Information);
            if (answer != DialogResult.Yes)
            {
                UpdateService.MarkDeclined(release.Version);
                return;
            }
            if (!replaceable || asset is null)
            {
                if (Uri.TryCreate(release.PageUrl, UriKind.Absolute, out var page)) OpenExternalUri(page);
                return;
            }
            if (!ReadyToRestart()) return;

            var downloaded = await DownloadWithProgressAsync(asset, available);
            if (downloaded is null) return;
            if (!ReadyToRestart())
            {
                try { File.Delete(downloaded); } catch { }
                return;
            }

            UpdateService.InstallDownloaded(downloaded);
            try
            {
                var restart = new ProcessStartInfo(UpdateService.CurrentExecutable) { UseShellExecute = false };
                restart.ArgumentList.Add("--updated-from");
                restart.ArgumentList.Add(Environment.ProcessId.ToString());
                Process.Start(restart);
            }
            catch (Exception error)
            {
                MessageBox.Show(this,
                    $"Обновление {available} установлено, но новую версию не удалось запустить: {error.Message}\n\nЗакройте GrafiX и откройте его снова.",
                    "Обновление GrafiX", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            Close();
        }
        catch (Exception error) when (!userInitiated)
        {
            Debug.WriteLine($"Automatic update check failed: {error.Message}");
        }
        catch (Exception error)
        {
            var reason = error is OperationCanceledException ? "Сервер не ответил вовремя." : error.Message;
            MessageBox.Show(this, $"Не удалось обновить GrafiX.\n\n{reason}",
                "Обновления", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
        finally
        {
            _updateInFlight = false;
        }
    }

    /// <summary>A connected plotter must be released by the person, never by a restart.</summary>
    private bool ReadyToRestart()
    {
        if (_nativeBridge?.NeedsShutdown != true) return true;
        MessageBox.Show(this,
            "Сначала остановите запись и отключите плоттер, затем снова выберите «Справка → Проверить обновления…».",
            "Обновление GrafiX", MessageBoxButtons.OK, MessageBoxIcon.Information);
        return false;
    }

    private static string SummarizeReleaseNotes(string notes)
    {
        var lines = notes.Replace("\r", "").Split('\n')
            .Select(line => line.Trim())
            .Where(line => line.Length > 0)
            .Take(8)
            .ToList();
        var text = string.Join("\n", lines);
        return text.Length > 600 ? text[..600].TrimEnd() + "…" : text;
    }

    /// <summary>Returns the downloaded file, or null when the person cancelled.</summary>
    private async Task<string?> DownloadWithProgressAsync(ReleaseAsset asset, string version)
    {
        using var cancel = new CancellationTokenSource();
        using var dialog = new Form
        {
            Text = "Обновление GrafiX",
            FormBorderStyle = FormBorderStyle.FixedDialog,
            StartPosition = FormStartPosition.CenterParent,
            MinimizeBox = false,
            MaximizeBox = false,
            ShowInTaskbar = false,
            ClientSize = new Size(420, 132),
            AutoScaleMode = AutoScaleMode.Dpi,
            Font = Font
        };
        var label = new Label
        {
            Text = $"Загрузка версии {version}…",
            AutoSize = false,
            Location = new Point(16, 16),
            Size = new Size(388, 22)
        };
        var bar = new ProgressBar
        {
            Location = new Point(16, 44),
            Size = new Size(388, 18),
            Minimum = 0,
            Maximum = 1000,
            Style = asset.Size > 0 ? ProgressBarStyle.Continuous : ProgressBarStyle.Marquee
        };
        var cancelButton = new Button
        {
            Text = "Отмена",
            DialogResult = DialogResult.Cancel,
            Location = new Point(316, 88),
            Size = new Size(88, 28)
        };
        cancelButton.Click += (_, _) => cancel.Cancel();
        dialog.FormClosing += (_, _) => cancel.Cancel();
        dialog.Controls.AddRange(new Control[] { label, bar, cancelButton });
        dialog.CancelButton = cancelButton;

        var megabytes = asset.Size / 1048576d;
        var progress = new Progress<double>(fraction =>
        {
            if (dialog.IsDisposed) return;
            bar.Value = (int)Math.Round(fraction * 1000);
            if (megabytes > 0)
                label.Text = $"Загрузка версии {version}: {fraction * megabytes:0} из {megabytes:0} МБ";
        });

        var download = UpdateService.DownloadAsync(asset, progress, cancel.Token);
        dialog.Shown += async (_, _) =>
        {
            try { await download; } catch { }
            if (!dialog.IsDisposed && dialog.Visible) dialog.DialogResult = DialogResult.OK;
        };
        var result = dialog.ShowDialog(this);
        string downloaded;
        try
        {
            downloaded = await download;
        }
        catch (OperationCanceledException) when (cancel.IsCancellationRequested)
        {
            return null;
        }
        if (result == DialogResult.OK) return downloaded;
        // Cancelled in the same moment the download finished.
        try { File.Delete(downloaded); } catch { }
        return null;
    }

    private void ShowLoadingError(string reason)
    {
        if (_loadingErrorShown)
        {
            return;
        }
        _loadingErrorShown = true;
        ShowFatalError($"Не удалось загрузить GrafiX.\n\n{reason}");
    }

    private void ShowFatalError(string message)
    {
        MessageBox.Show(
            this,
            message,
            "GrafiX",
            MessageBoxButtons.OK,
            MessageBoxIcon.Error);
    }

    private void LoadApplicationIcon()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "app-icon.png");
        if (!File.Exists(path))
        {
            // A lone GrafiX.exe carries its icon inside.
            try
            {
                if (Environment.ProcessPath is { } program)
                    Icon = Icon.ExtractAssociatedIcon(program);
            }
            catch
            {
            }
            return;
        }

        using var source = new Bitmap(path);
        using var bitmap = new Bitmap(source, new Size(256, 256));
        var handle = bitmap.GetHicon();
        try
        {
            Icon = (Icon)Icon.FromHandle(handle).Clone();
        }
        finally
        {
            DestroyIcon(handle);
        }
    }

    private void ApplyWindowTheme(bool dark)
    {
        if (!IsHandleCreated || IsDisposed)
        {
            return;
        }

        if (MainMenuStrip is { } menu)
        {
            menu.BackColor = dark ? Color.FromArgb(27, 27, 27) : Color.FromArgb(247, 247, 248);
            menu.ForeColor = dark ? Color.FromArgb(252, 252, 252) : Color.FromArgb(13, 13, 13);
            foreach (ToolStripItem item in menu.Items)
                PaintMenuItem(item, menu.BackColor, menu.ForeColor);
        }

        var darkMode = dark ? 1 : 0;
        var darkModeResult = DwmSetWindowAttribute(
            Handle,
            DwmwaUseImmersiveDarkMode,
            ref darkMode,
            sizeof(int));
        if (darkModeResult != 0)
        {
            DwmSetWindowAttribute(
                Handle,
                DwmwaUseImmersiveDarkModeBefore20H1,
                ref darkMode,
                sizeof(int));
        }

        var captionColor = dark
            ? ColorTranslator.ToWin32(Color.FromArgb(27, 27, 27))
            : DwmColorDefault;
        var textColor = dark
            ? ColorTranslator.ToWin32(Color.FromArgb(252, 252, 252))
            : DwmColorDefault;
        var borderColor = dark
            ? ColorTranslator.ToWin32(Color.FromArgb(27, 27, 27))
            : DwmColorDefault;

        DwmSetWindowAttribute(
            Handle,
            DwmwaCaptionColor,
            ref captionColor,
            sizeof(int));
        DwmSetWindowAttribute(
            Handle,
            DwmwaTextColor,
            ref textColor,
            sizeof(int));
        DwmSetWindowAttribute(
            Handle,
            DwmwaBorderColor,
            ref borderColor,
            sizeof(int));

        _webView.DefaultBackgroundColor = dark
            ? Color.FromArgb(17, 17, 17)
            : Color.White;
    }

    /// <summary>Colours an item and, at any depth, the submenus under it (such as «Оформление»).</summary>
    private static void PaintMenuItem(ToolStripItem item, Color back, Color fore)
    {
        item.BackColor = back;
        item.ForeColor = fore;
        if (item is not ToolStripMenuItem { HasDropDownItems: true } parent) return;
        parent.DropDown.BackColor = back;
        parent.DropDown.ForeColor = fore;
        foreach (ToolStripItem child in parent.DropDownItems)
            PaintMenuItem(child, back, fore);
    }

    private static void OpenExternalUri(Uri uri)
    {
        if (uri.Scheme is not ("http" or "https" or "mailto"))
        {
            return;
        }
        try
        {
            Process.Start(new ProcessStartInfo(uri.AbsoluteUri)
            {
                UseShellExecute = true
            });
        }
        catch
        {
        }
    }

    public bool PreFilterMessage(ref Message message)
    {
        // Common file dialogs run their own message loop; Form.KeyDown misses it.
        if (message.Msg is not (0x100 or 0x104) || message.WParam.ToInt64() != (long)Keys.Escape ||
            _nativeBridge?.HasActiveConnection != true) return false;
        if ((message.LParam.ToInt64() & (1L << 30)) == 0) _ = _nativeBridge.StopFromNativeUIAsync();
        return true;
    }

    protected override async void OnFormClosing(FormClosingEventArgs args)
    {
        base.OnFormClosing(args);
        if (args.Cancel)
        {
            _allowClose = false;
            _nativeBridge?.CancelCloseRequest();
            return;
        }
        if (_allowClose || _nativeBridge is null || !_nativeBridge.NeedsShutdown) return;
        args.Cancel = true;
        if (_awaitingClose) return;
        _awaitingClose = true;
        try
        {
            await _nativeBridge.PrepareForCloseAsync();
            _allowClose = true;
            BeginInvoke(new Action(Close));
        }
        catch (Exception error)
        {
            MessageBox.Show(this, error.Message + "\nПриложение оставлено открытым. Если плоттер движется или визжит, отключите питание и USB.",
                "Не удалось подтвердить остановку", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
        finally { _awaitingClose = false; }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            Application.RemoveMessageFilter(this);
            if (_webView.CoreWebView2 is not null && _nativeBridge is not null)
            {
                _webView.CoreWebView2.WebMessageReceived -=
                    _nativeBridge.HandleWebMessage;
            }
            _nativeBridge?.Dispose();
            _webView.Dispose();
            _webAssets?.Dispose();
            Icon?.Dispose();
        }
        base.Dispose(disposing);
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool DestroyIcon(IntPtr handle);

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(
        IntPtr window,
        int attribute,
        ref int value,
        int valueSize);

    private sealed class FlatMenuRenderer : ToolStripProfessionalRenderer
    {
        protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs e)
        {
            using var brush = new SolidBrush(e.ToolStrip.BackColor);
            e.Graphics.FillRectangle(brush, e.AffectedBounds);
        }

        protected override void OnRenderImageMargin(ToolStripRenderEventArgs e)
        {
            using var brush = new SolidBrush(e.ToolStrip.BackColor);
            e.Graphics.FillRectangle(brush, e.AffectedBounds);
        }

        protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e)
        {
            var color = e.Item.BackColor;
            if (e.Item.Selected || e.Item.Pressed)
                color = color.GetBrightness() < 0.5f ? Color.FromArgb(55, 55, 55) : Color.FromArgb(226, 226, 226);
            using var brush = new SolidBrush(color);
            e.Graphics.FillRectangle(brush, new Rectangle(Point.Empty, e.Item.Size));
        }

        protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e) { }

        /// <summary>A plain check in the item's text colour, readable in both themes.</summary>
        protected override void OnRenderItemCheck(ToolStripItemImageRenderEventArgs e)
        {
            var bounds = e.ImageRectangle;
            if (bounds.Width <= 0 || bounds.Height <= 0)
                bounds = new Rectangle(4, Math.Max(0, (e.Item.Height - 16) / 2), 16, 16);
            var side = Math.Min(bounds.Width, bounds.Height);
            float x = bounds.X + (bounds.Width - side) / 2f, y = bounds.Y + (bounds.Height - side) / 2f;
            var graphics = e.Graphics;
            var smoothing = graphics.SmoothingMode;
            graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using var pen = new Pen(e.Item.Enabled ? e.Item.ForeColor : SystemColors.GrayText, Math.Max(1.6f, side / 9f))
            {
                StartCap = LineCap.Round,
                EndCap = LineCap.Round,
                LineJoin = LineJoin.Round
            };
            graphics.DrawLines(pen, new[]
            {
                new PointF(x + side * 0.2f, y + side * 0.52f),
                new PointF(x + side * 0.4f, y + side * 0.72f),
                new PointF(x + side * 0.8f, y + side * 0.3f)
            });
            graphics.SmoothingMode = smoothing;
        }
    }

    /// <summary>The file for the interface: window.__openhandReceiveFile reads name, type and data.</summary>
    private sealed record PendingDocument(
        [property: JsonPropertyName("name")] string Name,
        [property: JsonPropertyName("type")] string Type,
        [property: JsonPropertyName("data")] string Data);
}
