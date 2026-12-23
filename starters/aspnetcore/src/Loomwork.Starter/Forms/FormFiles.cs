using System.Globalization;
using System.Text.Json.Nodes;
using Loomwork.Client;

namespace Loomwork.Starter.Forms;

/// <summary>
/// What a form's file fields do on this site (spec 081), from <c>LOOMWORK_FORM_FILES</c>:
/// <see cref="Upload"/> takes the file and sends it to the CMS, <see cref="Demo"/> shows a file picker whose file
/// goes nowhere, <see cref="Off"/> shows a note.
/// </summary>
public enum FormFiles { Off, Demo, Upload }

/// <summary>The setting, the limits, the words and the upload's object for file fields.</summary>
public static class FormFileRules
{
    /// <summary>The API's limit for one file.</summary>
    public const long MaxFileBytes = 10 * 1024 * 1024;
    /// <summary>Room for everything in a form post that is not a file (answers, state, multipart boundaries).</summary>
    public const long OverheadBytes = 256 * 1024;

    public const string TooLarge = "This file is larger than 10 MB. Please choose a smaller one.";
    public const string WrongType = "This type of file is not accepted here.";
    public const string TooMany = "Too many uploads from your network. Please wait a few minutes and try again.";
    public const string Failed = "The file could not be uploaded. Please try again.";
    /// <summary>A post larger than the form may send: nothing of it was read, so the form starts again.</summary>
    public const string PostTooLarge = "That was too much to send in one go (a file may be at most 10 MB). Nothing was kept: please fill in the form again with a smaller file.";

    /// <summary>
    /// The state for a site. <c>LOOMWORK_DEMO_FILES</c> set means <see cref="FormFiles.Demo"/> whatever else is set (it
    /// keeps its meaning); else <c>LOOMWORK_FORM_FILES</c> when it is one of <c>upload</c>, <c>demo</c>, <c>off</c>
    /// (any other value is <see cref="FormFiles.Off"/>: an unknown setting never opens uploads); else a demo site
    /// (<c>LOOMWORK_DEMO</c>) takes no files and any other site does.
    /// </summary>
    public static FormFiles Mode(bool demoFiles, string? formFiles, bool demoSite)
    {
        if (demoFiles) return FormFiles.Demo;
        return formFiles?.Trim().ToLowerInvariant() switch
        {
            null or "" => demoSite ? FormFiles.Off : FormFiles.Upload,
            "upload" => FormFiles.Upload,
            "demo" => FormFiles.Demo,
            _ => FormFiles.Off,
        };
    }

    /// <summary>The most a post of this form may hold: 10 MB for each of its file fields, and the rest of the form.</summary>
    public static long PostLimit(FormDef def, FormFiles mode)
    {
        var files = mode == FormFiles.Upload ? def.Fields.Count(f => f.Type == "file") : 0;
        return files * MaxFileBytes + OverheadBytes;
    }

    /// <summary>A size for people: bytes below 1 KB, whole KB below 1 MB, MB with one decimal.</summary>
    public static string SizeText(long bytes) => bytes switch
    {
        < 1024 => $"{Math.Max(bytes, 0)} bytes",
        < 1024 * 1024 => $"{Math.Round(bytes / 1024.0)} KB",
        _ => (bytes / (1024.0 * 1024.0)).ToString("0.0", CultureInfo.InvariantCulture) + " MB",
    };

    /// <summary>The upload as the field's answer: the object the API answered, unchanged.</summary>
    public static JsonObject Answer(FormUpload u) => new() { ["id"] = u.Id, ["name"] = u.Name, ["size"] = u.Size, ["type"] = u.Type, ["url"] = u.Url };

    /// <summary>
    /// Name and size of a file answer, for "Attached: …". Never its address: that is an answer for the CMS, not
    /// something the page shows, links to or fetches.
    /// </summary>
    public static (string Name, long Size)? Attached(JsonNode? answer)
    {
        if (answer is not JsonObject o || !Js.IsString(o["id"], out _)) return null;
        var name = Js.IsString(o["name"], out var n) && n.Trim().Length > 0 ? n.Trim() : "file";
        var size = Js.IsNumber(o["size"], out var s) && s >= 0 && !double.IsNaN(s) && s < long.MaxValue ? (long)s : 0;
        return (name.Length > 200 ? name[..200] : name, size);
    }
}

/// <summary>What became of one upload: the file, or the words to show at the field.</summary>
public sealed record UploadOutcome(FormUpload? Upload, string? Error);
