using System.Diagnostics;

namespace OpenHand;

/// <summary>
/// Where GrafiX keeps its data in %LOCALAPPDATA%. Versions before 0.7.0 were called
/// OpenHand and kept the same data under %LOCALAPPDATA%\OpenHand.
/// </summary>
internal static class AppStorage
{
    private static string LocalAppData =>
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

    public static string Folder => Path.Combine(LocalAppData, "GrafiX");

    private static string LegacyFolder => Path.Combine(LocalAppData, "OpenHand");

    /// <summary>
    /// The WebView2 profile: the document, settings and fonts the interface stores.
    /// The first start after the rename moves the OpenHand profile here, so nothing
    /// the person wrote is left behind in the old folder.
    /// </summary>
    public static string WebViewProfile()
    {
        var current = Path.Combine(Folder, "WebView2");
        var legacy = Path.Combine(LegacyFolder, "WebView2");
        if (Directory.Exists(current) || !Directory.Exists(legacy)) return current;

        try
        {
            Directory.CreateDirectory(Folder);
            Directory.Move(legacy, current);
        }
        catch (Exception error)
        {
            // A running OpenHand still holds the profile: use it where it is and move it next time.
            Debug.WriteLine($"WebView2 profile migration failed: {error.Message}");
            return legacy;
        }

        try
        {
            if (!Directory.EnumerateFileSystemEntries(LegacyFolder).Any()) Directory.Delete(LegacyFolder);
        }
        catch
        {
            // An empty leftover folder is harmless.
        }
        return current;
    }
}
