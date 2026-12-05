using System.Net;
using System.Net.Http.Headers;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace OpenHand;

internal sealed record ReleaseAsset(string Name, string Url, long Size, string? Sha256);

internal sealed record ReleaseInfo(
    Version Version,
    string Tag,
    string Notes,
    string PageUrl,
    IReadOnlyList<ReleaseAsset> Assets);

/// <summary>
/// Checks GitHub Releases for a newer build and swaps the running executable.
/// A running .exe cannot be overwritten on Windows, but it can be renamed:
/// the new file takes its name and the old one is removed on the next start.
/// </summary>
internal static class UpdateService
{
    /// <summary>Repository whose releases carry the Windows builds.</summary>
    public const string Repository = "Pr0beel/OpenHard-by-ReNothingg-Pr0beel";

    private const string PreviousSuffix = ".old";
    private const string DownloadSuffix = ".download";
    private static readonly TimeSpan AutomaticInterval = TimeSpan.FromHours(20);
    private static readonly HttpClient Http = CreateClient();

    public static Version CurrentVersion { get; } = ReadCurrentVersion();

    public static string CurrentVersionText =>
        $"{CurrentVersion.Major}.{CurrentVersion.Minor}.{CurrentVersion.Build}";

    public static string ReleasesPage => $"https://github.com/{Repository}/releases";

    private static Version ReadCurrentVersion()
    {
        var version = typeof(UpdateService).Assembly.GetName().Version ?? new Version(0, 0, 0);
        return new Version(version.Major, version.Minor, Math.Max(0, version.Build));
    }

    private static HttpClient CreateClient()
    {
        var client = new HttpClient { Timeout = TimeSpan.FromMinutes(15) };
        // GitHub requires a User-Agent; it names the program only.
        client.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("GrafiX-Updater", "1"));
        return client;
    }

    public static bool TryParseVersion(string? text, out Version version)
    {
        version = new Version(0, 0, 0);
        var match = Regex.Match(text ?? "", @"(\d+)\.(\d+)(?:\.(\d+))?");
        if (!match.Success) return false;
        version = new Version(
            int.Parse(match.Groups[1].Value),
            int.Parse(match.Groups[2].Value),
            match.Groups[3].Success ? int.Parse(match.Groups[3].Value) : 0);
        return true;
    }

    public static async Task<ReleaseInfo?> FetchLatestAsync(CancellationToken token)
    {
        using var request = new HttpRequestMessage(
            HttpMethod.Get,
            $"https://api.github.com/repos/{Repository}/releases/latest");
        request.Headers.Accept.ParseAdd("application/vnd.github+json");
        using var response = await Http.SendAsync(request, token);
        if (response.StatusCode == HttpStatusCode.NotFound) return null;
        if (response.StatusCode == HttpStatusCode.Forbidden)
            throw new InvalidOperationException("GitHub временно ограничил число запросов. Попробуйте позже.");
        response.EnsureSuccessStatusCode();

        await using var stream = await response.Content.ReadAsStreamAsync(token);
        using var document = await JsonDocument.ParseAsync(stream, cancellationToken: token);
        var root = document.RootElement;
        var tag = root.TryGetProperty("tag_name", out var tagValue) ? tagValue.GetString() ?? "" : "";
        if (!TryParseVersion(tag, out var version)) return null;

        var assets = new List<ReleaseAsset>();
        if (root.TryGetProperty("assets", out var assetList) && assetList.ValueKind == JsonValueKind.Array)
        {
            foreach (var asset in assetList.EnumerateArray())
            {
                var name = asset.TryGetProperty("name", out var nameValue) ? nameValue.GetString() : null;
                var url = asset.TryGetProperty("browser_download_url", out var urlValue) ? urlValue.GetString() : null;
                if (string.IsNullOrWhiteSpace(name) || string.IsNullOrWhiteSpace(url)) continue;
                var size = asset.TryGetProperty("size", out var sizeValue) && sizeValue.TryGetInt64(out var bytes) ? bytes : 0;
                string? sha256 = null;
                if (asset.TryGetProperty("digest", out var digest) && digest.GetString() is { } digestText &&
                    digestText.StartsWith("sha256:", StringComparison.OrdinalIgnoreCase))
                    sha256 = digestText[7..].Trim().ToLowerInvariant();
                assets.Add(new ReleaseAsset(name, url, size, sha256));
            }
        }

        return new ReleaseInfo(
            version,
            tag,
            root.TryGetProperty("body", out var body) ? body.GetString() ?? "" : "",
            root.TryGetProperty("html_url", out var page) ? page.GetString() ?? ReleasesPage : ReleasesPage,
            assets);
    }

    /// <summary>The single-file program for this processor, never the installer.</summary>
    public static ReleaseAsset? PickWindowsExecutable(ReleaseInfo release)
    {
        var programs = release.Assets
            .Where(asset => asset.Name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) &&
                            !asset.Name.Contains("setup", StringComparison.OrdinalIgnoreCase))
            .ToList();
        if (RuntimeInformation.ProcessArchitecture == Architecture.Arm64)
            return programs.FirstOrDefault(asset => asset.Name.Contains("arm64", StringComparison.OrdinalIgnoreCase));
        // Releases before the rename shipped OpenHand.exe.
        return programs.FirstOrDefault(asset => asset.Name.Equals("GrafiX.exe", StringComparison.OrdinalIgnoreCase))
            ?? programs.FirstOrDefault(asset => asset.Name.Equals("OpenHand.exe", StringComparison.OrdinalIgnoreCase))
            ?? programs.FirstOrDefault(asset => asset.Name.Contains("x64", StringComparison.OrdinalIgnoreCase))
            ?? programs.FirstOrDefault(asset => !asset.Name.Contains("arm64", StringComparison.OrdinalIgnoreCase));
    }

    private static string StateFolder => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "OpenHand");

    private static string StateFile => Path.Combine(StateFolder, "update-check.txt");

    private static string DeclinedFile => Path.Combine(StateFolder, "update-declined.txt");

    /// <summary>A version the person turned down is not offered again automatically.</summary>
    public static bool WasDeclined(Version version)
    {
        try
        {
            return File.Exists(DeclinedFile) &&
                   TryParseVersion(File.ReadAllText(DeclinedFile), out var declined) &&
                   declined == version;
        }
        catch
        {
            return false;
        }
    }

    public static void MarkDeclined(Version version)
    {
        try
        {
            Directory.CreateDirectory(StateFolder);
            File.WriteAllText(DeclinedFile, version.ToString(3));
        }
        catch
        {
        }
    }

    /// <summary>An installation under Program Files cannot replace itself without administrator rights.</summary>
    public static bool CanReplaceExecutable()
    {
        try
        {
            var folder = Path.GetDirectoryName(CurrentExecutable);
            if (folder is null) return false;
            var probe = Path.Combine(folder, $".grafix-write-test-{Environment.ProcessId}");
            File.WriteAllText(probe, "");
            File.Delete(probe);
            return true;
        }
        catch
        {
            return false;
        }
    }

    public static bool AutomaticCheckDue()
    {
        try
        {
            if (!File.Exists(StateFile)) return true;
            var text = File.ReadAllText(StateFile).Trim();
            return !DateTimeOffset.TryParse(text, out var last) ||
                   DateTimeOffset.UtcNow - last > AutomaticInterval;
        }
        catch
        {
            return true;
        }
    }

    public static void MarkChecked()
    {
        try
        {
            Directory.CreateDirectory(StateFolder);
            File.WriteAllText(StateFile, DateTimeOffset.UtcNow.ToString("O"));
        }
        catch
        {
            // The next start simply checks again.
        }
    }

    public static string CurrentExecutable =>
        Environment.ProcessPath ?? throw new InvalidOperationException("Не удалось определить путь к программе.");

    /// <summary>Downloads next to the program, so the final rename stays on one disk.</summary>
    public static async Task<string> DownloadAsync(
        ReleaseAsset asset,
        IProgress<double> progress,
        CancellationToken token)
    {
        var destination = CurrentExecutable + DownloadSuffix;
        try
        {
            using var response = await Http.GetAsync(asset.Url, HttpCompletionOption.ResponseHeadersRead, token);
            response.EnsureSuccessStatusCode();
            var total = response.Content.Headers.ContentLength ?? asset.Size;
            using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            long received = 0;
            await using (var input = await response.Content.ReadAsStreamAsync(token))
            await using (var output = new FileStream(destination, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 16, useAsync: true))
            {
                var buffer = new byte[1 << 16];
                int read;
                while ((read = await input.ReadAsync(buffer, token)) > 0)
                {
                    await output.WriteAsync(buffer.AsMemory(0, read), token);
                    hash.AppendData(buffer, 0, read);
                    received += read;
                    if (total > 0) progress.Report(Math.Min(1, (double)received / total));
                }
            }

            if (asset.Size > 0 && received != asset.Size)
                throw new InvalidDataException("Файл обновления загружен не полностью.");
            var actual = Convert.ToHexString(hash.GetHashAndReset()).ToLowerInvariant();
            if (asset.Sha256 is { } expected && !string.Equals(expected, actual, StringComparison.Ordinal))
                throw new InvalidDataException("Контрольная сумма обновления не совпадает.");
            await using (var check = File.OpenRead(destination))
            {
                if (check.ReadByte() != 'M' || check.ReadByte() != 'Z')
                    throw new InvalidDataException("Загруженный файл не является программой Windows.");
            }
            return destination;
        }
        catch
        {
            TryDelete(destination);
            throw;
        }
    }

    /// <summary>Puts the downloaded program in place of the running one.</summary>
    public static void InstallDownloaded(string downloaded)
    {
        var current = CurrentExecutable;
        var previous = current + PreviousSuffix;
        TryDelete(previous);
        if (File.Exists(previous))
            previous = $"{current}.{DateTime.UtcNow:yyyyMMddHHmmss}{PreviousSuffix}";
        File.Move(current, previous);
        try
        {
            File.Move(downloaded, current);
        }
        catch
        {
            File.Move(previous, current);
            throw;
        }
    }

    /// <summary>Removes what the previous update left: the renamed old program and partial downloads.</summary>
    public static void CleanupPreviousUpdate()
    {
        try
        {
            var current = CurrentExecutable;
            var folder = Path.GetDirectoryName(current);
            if (folder is null) return;
            var name = Path.GetFileName(current);
            foreach (var file in Directory.EnumerateFiles(folder, name + ".*"))
            {
                if (file.EndsWith(PreviousSuffix, StringComparison.OrdinalIgnoreCase) ||
                    file.EndsWith(DownloadSuffix, StringComparison.OrdinalIgnoreCase))
                    TryDelete(file);
            }
        }
        catch
        {
            // Leftovers are harmless and are retried on the next start.
        }
    }

    private static void TryDelete(string path)
    {
        try
        {
            if (File.Exists(path)) File.Delete(path);
        }
        catch
        {
        }
    }
}
