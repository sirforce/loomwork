# AGENTS.md: Loomwork.Client (.NET)

The typed .NET client for the Loomwork delivery API (MIT, .NET 8+). Used by the ASP.NET Core starter.

- `src/Loomwork.Client/LoomworkClient.cs`: the client (`Pages`, `Posts`, `Collections`, taxonomy, `Seo`,
  `Schema`, `Media`, `Forms`). `Models.cs`: response models. `HeadTags.cs`: `<head>` rendering of an item's SEO
  block. `ServiceCollectionExtensions.cs`: `AddLoomworkClient`.
- Tests: `tests/Loomwork.Client.Tests` (xUnit, fake HTTP handler).

## Commands

```bash
dotnet test packages/dotnet/Loomwork.slnx
```

## Compatibility rules

- Keep it in step with `@loomwork-cms/client`: the same API areas and options, .NET naming (`GetAsync`, `ListAsync`).
- Public types and methods are the contract; add, don't rename or remove without a major version.
- The key goes in the `Authorization` header. Preview (drafts) needs a write key and stays server-side.
- No third-party runtime dependencies beyond the framework. Never name other CMS products.
