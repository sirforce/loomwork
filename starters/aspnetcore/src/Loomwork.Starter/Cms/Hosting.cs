namespace Loomwork.Starter.Cms;

public static class Hosting
{
    /// <summary>http://0.0.0.0:{PORT} when PORT is a valid port number (Railway, Render, Heroku-style hosts); else null.</summary>
    public static string? UrlsFromPort(string? port) =>
        int.TryParse(port, out var p) && p is > 0 and < 65536 ? $"http://0.0.0.0:{p}" : null;
}
