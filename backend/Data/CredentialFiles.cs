using System.Text.RegularExpressions;

namespace VendorCheck.Api.Data;

// Read only filename settings from the checkout. Never use the caller's working directory.
internal static class CredentialFiles
{
    private static readonly string DirectoryName = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "VendorCheck");

    private static readonly string[] Settings = ReadSettings();

    private static string[] ReadSettings()
    {
        var root = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", ".."));
        if (!File.Exists(Path.Combine(root, "backend", "VendorCheck.Api.csproj"))) return [];
        var path = Path.Combine(root, ".env");
        return File.Exists(path) ? File.ReadAllLines(path) : [];
    }

    internal static string Resolve(string key, string fallback)
    {
        string? name = null;
        foreach (var line in Settings)
        {
            var pair = line.Split('=', 2, StringSplitOptions.TrimEntries);
            if (!pair[0].Equals(key, StringComparison.OrdinalIgnoreCase)) continue;
            if (name != null || pair.Length != 2 || !Regex.IsMatch(pair[1], @"^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}$") ||
                !Path.GetExtension(pair[1]).Equals(Path.GetExtension(fallback), StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException($"Invalid filename or duplicate key in .env for {key}");
            name = pair[1];
        }
        return Path.Combine(DirectoryName, name ?? fallback);
    }
}
