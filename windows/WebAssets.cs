using System.IO.Compression;

namespace OpenHand;

/// <summary>
/// The interface ships inside OpenHand.exe as a zip resource and is served to
/// WebView2 straight from memory, so the program runs on its own and writes
/// nothing next to itself.
/// </summary>
internal sealed class WebAssets : IDisposable
{
    private const string ResourceName = "OpenHand.Web.zip";
    public const string EntryFile = "index.html";

    private static readonly Dictionary<string, string> ContentTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".html"] = "text/html; charset=utf-8",
        [".js"] = "text/javascript; charset=utf-8",
        [".mjs"] = "text/javascript; charset=utf-8",
        [".css"] = "text/css; charset=utf-8",
        [".json"] = "application/json; charset=utf-8",
        [".map"] = "application/json; charset=utf-8",
        [".webmanifest"] = "application/manifest+json; charset=utf-8",
        [".txt"] = "text/plain; charset=utf-8",
        [".svg"] = "image/svg+xml",
        [".png"] = "image/png",
        [".jpg"] = "image/jpeg",
        [".jpeg"] = "image/jpeg",
        [".webp"] = "image/webp",
        [".gif"] = "image/gif",
        [".ico"] = "image/x-icon",
        [".woff"] = "font/woff",
        [".woff2"] = "font/woff2",
        [".ttf"] = "font/ttf",
        [".otf"] = "font/otf",
        [".wasm"] = "application/wasm"
    };

    private readonly Stream _resource;
    private readonly ZipArchive _archive;
    private readonly object _gate = new();

    private WebAssets(Stream resource)
    {
        _resource = resource;
        _archive = new ZipArchive(resource, ZipArchiveMode.Read);
    }

    /// <summary>The interface embedded in this program, or null for a build without it.</summary>
    public static WebAssets? OpenEmbedded()
    {
        var resource = typeof(WebAssets).Assembly.GetManifestResourceStream(ResourceName);
        if (resource is null) return null;
        try
        {
            var assets = new WebAssets(resource);
            if (assets.Find(EntryFile) is null)
                throw new InvalidDataException("В ресурсах программы нет index.html.");
            return assets;
        }
        catch
        {
            resource.Dispose();
            throw;
        }
    }

    /// <summary>A development build may still run from a Web folder beside the program.</summary>
    public static string? FolderBesideProgram()
    {
        var beside = Path.Combine(AppContext.BaseDirectory, "Web");
        return File.Exists(Path.Combine(beside, EntryFile)) ? beside : null;
    }

    public static string ContentType(string path) =>
        ContentTypes.TryGetValue(Path.GetExtension(path), out var type) ? type : "application/octet-stream";

    /// <summary>Unpacks one file; null when the archive has no such file.</summary>
    public byte[]? Read(string path)
    {
        lock (_gate)
        {
            var entry = Find(path);
            if (entry is null) return null;
            using var input = entry.Open();
            using var output = new MemoryStream(checked((int)entry.Length));
            input.CopyTo(output);
            return output.ToArray();
        }
    }

    private ZipArchiveEntry? Find(string path)
    {
        var entry = _archive.GetEntry(path) ?? _archive.GetEntry(path.Replace('/', '\\'));
        // Folder entries have no name and no content.
        return entry is null || entry.Name.Length == 0 ? null : entry;
    }

    public void Dispose()
    {
        lock (_gate)
        {
            _archive.Dispose();
            _resource.Dispose();
        }
    }
}
