# Example code hooks

Code hooks are files that run around an action in Loomwork: before a page is published, before a form response
is stored, after a post is deleted. A hook can be told about an action (`announce`), change what is about to be
written (`transform`) or refuse it (`gate`). The docs have the full contract: **Hooks** in the developer guide.

Nothing in this folder runs unless you name it. With the root `docker-compose.yml`, this folder is mounted into
the API and the job worker at `/hooks`:

```bash
HOOKS_ENABLED=legal-line.mjs,tidy-phone.mjs docker compose up
```

Use your own folder with `HOOKS_PATH=/path/to/hooks`. Outside Docker, set `HOOKS_DIR` to the folder.

| File | Kind | What it does |
|---|---|---|
| `legal-line.mjs` | gate | Refuses to put a page live while its `legal` field is empty (publishing it, or changing it once it is live), with a message the editor sees |
| `tidy-phone.mjs` | transform | Tidies a `phone` answer before a form response is stored |
| `log-publish.mjs` | announce | Writes a line to the log after a page or post is published |

Things to know before you write one:

- A hook runs in its own thread with **no environment variables** (`process.env` is empty) and gets copies of
  what it is told, so it cannot change Loomwork's own objects. It is not a sandbox: a hook can still use the
  network and read files the server can read, so only install code you trust.
- A file that is named in `HOOKS_ENABLED` and cannot be loaded **stops the API and the worker from starting**,
  and says why. A gate that silently did not load would be a control that silently stopped working.
- A gate that throws or does not answer within its timeout (2 seconds unless you set `timeout_ms`, at most 10)
  **refuses** the action.
- A transform that throws, takes too long or returns something the API would not accept leaves the input as it
  was. It cannot change an item's slug, type, language or status.
