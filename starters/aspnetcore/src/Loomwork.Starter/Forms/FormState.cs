using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.DataProtection;

namespace Loomwork.Starter.Forms;

/// <summary>
/// A respondent's progress through a step-by-step form, carried between requests in a hidden input. It is encrypted
/// and signed with ASP.NET Data Protection (and expires after a day), so it can't be read or changed in the browser.
/// </summary>
public sealed class FormState
{
    public string Key { get; set; } = "";
    public string Step { get; set; } = "";
    public List<string> History { get; set; } = [];
    public JsonObject Answers { get; set; } = new();
    public Dictionary<string, string> Hidden { get; set; } = new();
    public string? StartedToken { get; set; }
    /// <summary>The "start" event has been sent.</summary>
    public bool Started { get; set; }
    /// <summary>No published form: the built-in contact form, sent with the plain (spec 052) body.</summary>
    public bool Legacy { get; set; }
    /// <summary>The honeypot was filled in on some step.</summary>
    public string? Website { get; set; }
}

public sealed class FormStateProtector(IDataProtectionProvider provider)
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromHours(24);
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly ITimeLimitedDataProtector _protector = provider.CreateProtector("Loomwork.Starter.FormState").ToTimeLimitedDataProtector();

    public string Protect(FormState state) => _protector.Protect(JsonSerializer.Serialize(state, Json), Lifetime);

    /// <summary>The state, or null when it's missing, expired, tampered with or for another form.</summary>
    public FormState? Unprotect(string? value, string key)
    {
        if (string.IsNullOrEmpty(value)) return null;
        try
        {
            var state = JsonSerializer.Deserialize<FormState>(_protector.Unprotect(value), Json);
            return state?.Key == key ? state : null;
        }
        catch (Exception e) when (e is CryptographicException or JsonException or FormatException) { return null; }
    }
}
