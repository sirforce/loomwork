# Licensing

Loomwork is open source. The server is licensed under the GNU Affero General Public License, version 3 only
(AGPL-3.0-only). The parts you build your own sites with are licensed under MIT.

| Part | Folders | License |
|------|---------|---------|
| CMS API, worker and Admin UI | `api/`, `admin/`, `packages/shared/`, `docker/`, `scripts/` and everything not listed below | [AGPL-3.0-only](LICENSE) |
| TypeScript client (`@loomwork-cms/client`) | `packages/client/` | [MIT](packages/client/LICENSE) |
| .NET client (`Loomwork.Client`) | `packages/dotnet/` | [MIT](packages/dotnet/LICENSE) |
| CLI (`@loomwork-cms/cli`) | `packages/cli/` | [MIT](packages/cli/LICENSE) |
| Site generator (`create-loomwork-site`) | `packages/create-loomwork-site/` | [MIT](packages/create-loomwork-site/LICENSE) |
| Form engine (`@loomwork-cms/forms`) | `packages/forms/` | [MIT](packages/forms/LICENSE) |
| MCP server for AI agents (`@loomwork-cms/mcp`) | `packages/mcp/` | [MIT](packages/mcp/LICENSE) |
| Starter kits (Next.js, Astro, Nuxt, SvelteKit, ASP.NET Core) | `starters/` | [MIT](starters/LICENSE) |
| Sample content and its tools | `samples/` | [MIT](samples/LICENSE), except media credited in `samples/CREDITS.md` |
| Deployment templates | `deploy/` | [MIT](deploy/LICENSE) |

A folder with its own `LICENSE` file is under that license; everything else is under the root `LICENSE`.

## What this means for you

**Building a website or app on Loomwork.** Your site talks to the API over HTTP and uses the MIT client or a
starter. Your site's code is yours, under any license you like, open or closed. The AGPL does not reach it.

**Running Loomwork unchanged.** Host it for yourself, your company or your clients, for free or for a fee. The
AGPL asks nothing more of you than keeping the license and copyright notices.

**Running a modified Loomwork as a service.** If you change the API or Admin UI and let people use your changed
version over a network, the AGPL (section 13) requires you to offer those users the source code of your
changed version, under the AGPL. The Admin UI shows a "Source code" link for this; set `NEXT_PUBLIC_LOOMWORK_SOURCE_URL`
(or `LOOMWORK_SOURCE_URL` with the root Docker Compose file) to where your version's source lives.

**Building a product you don't want to open.** If you want to modify Loomwork, embed it in a closed product or
offer it as a hosted service without publishing your changes, you need a commercial license. See
[COMMERCIAL.md](COMMERCIAL.md).

## Copyright

Loomwork is copyright © 2026 Brent Ferree and the Loomwork contributors. Contact: [info@loomwork.link](mailto:info@loomwork.link).

## Contributions

Contributions are accepted under the license of the folder they change, and contributors sign the
[Contributor License Agreement](CLA.md). The agreement lets the project keep offering a commercial license
alongside the AGPL. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Name and logo

The licenses cover the code, not the Loomwork name or logo. See [TRADEMARKS.md](TRADEMARKS.md).

## Dependencies

Third-party dependencies are permissively licensed (MIT, Apache-2.0, BSD, ISC and similar), which is compatible
with both licenses above. `pnpm license:audit` checks this in CI.
