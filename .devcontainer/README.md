# Dev container

`devcontainer.json` gives you a ready Loomwork workspace in GitHub Codespaces, VS Code (Dev Containers
extension) or any host that reads the spec:

- Node 22 with pnpm (Corepack, the version pinned in `package.json`), .NET 11 and 8 SDKs, Docker in Docker;
- `pnpm install` when the container is created;
- forwarded ports: 3800 (API), 3801 (Admin UI), 4100 (Next.js starter), plus the demo stack's 3960, 3961
  and 10160 when you run `pnpm demo`.

Then, in the terminal:

```bash
docker compose up                 # the whole product; the Admin UI password is in `docker compose logs bootstrap`
# or
pnpm demo ember-and-oak           # API and Admin UI with sample content (keys in .env.demo)
cp starters/nextjs/.env.example starters/nextjs/.env.local
# copy LOOMWORK_READ_TOKEN and LOOMWORK_PREVIEW_TOKEN from .env.demo into starters/nextjs/.env.local
pnpm starters:nextjs              # the Next.js starter on :4100
```

In Codespaces, forwarded ports get `*.app.github.dev` URLs. The Admin UI compiles its public URL in at build
time (`NEXT_PUBLIC_APP_URL`), so to sign in through the forwarded URL rather than a port-forwarded
`localhost`, set `ADMIN_PUBLIC_URL` to that URL in a root `.env` and run `docker compose up --build`.
Four cores and 8 GB of memory are the minimum for the full stack.
