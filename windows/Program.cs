using System.Diagnostics;

namespace OpenHand;

internal static class Program
{
    private const string UpdatedFromArgument = "--updated-from";

    private static readonly HashSet<string> SupportedDocumentExtensions =
        new(StringComparer.OrdinalIgnoreCase) { ".gcode", ".nc", ".tap" };

    [STAThread]
    private static void Main(string[] args)
    {
        var documents = FinishUpdate(args);
        ApplicationConfiguration.Initialize();
        Application.Run(new MainForm(FindInitialDocument(documents)));
    }

    /// <summary>
    /// After an update the new program is started by the old one. It waits until the
    /// old window has closed (they share one WebView2 profile), then removes the old file.
    /// </summary>
    private static List<string> FinishUpdate(string[] args)
    {
        var rest = new List<string>();
        for (var index = 0; index < args.Length; index++)
        {
            if (args[index] == UpdatedFromArgument && index + 1 < args.Length)
            {
                if (int.TryParse(args[++index], out var previous)) WaitForExit(previous);
                continue;
            }
            rest.Add(args[index]);
        }
        UpdateService.CleanupPreviousUpdate();
        return rest;
    }

    private static void WaitForExit(int processId)
    {
        try
        {
            using var previous = Process.GetProcessById(processId);
            previous.WaitForExit(15000);
        }
        catch
        {
            // Already gone.
        }
    }

    private static string? FindInitialDocument(IEnumerable<string> args)
    {
        return args
            .Select(Path.GetFullPath)
            .FirstOrDefault(path =>
                File.Exists(path) &&
                SupportedDocumentExtensions.Contains(Path.GetExtension(path)));
    }
}
