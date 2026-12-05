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
        foreach (var argument in args)
        {
            string path;
            try
            {
                path = Path.GetFullPath(argument);
            }
            catch (Exception error) when (error is ArgumentException or NotSupportedException or PathTooLongException)
            {
                // An empty or malformed argument must not stop the program from starting.
                continue;
            }
            if (File.Exists(path) && SupportedDocumentExtensions.Contains(Path.GetExtension(path)))
                return path;
        }
        return null;
    }
}
