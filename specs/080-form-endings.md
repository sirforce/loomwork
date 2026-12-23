# Spec 080: Form endings with content, and endings on a page

Status: **step 1 is being built** (23 December 2026). Step 2 is planned and not started. Written 23 December 2026 from
a question of Brent's ("allow creating and showing a form submission complete page, using form data if desired, as
part of or an alternative to the redirect URL") and the recommendation he chose: richer endings first, then endings on
a page of the site, and no pages made automatically.

## 1. What is asked

When a form is sent, the respondent sees an *ending*. Today that is a title, a plain message and, instead of both, a
redirect to a full URL. Nothing of the form travels with a redirect, and the message cannot hold a link, a list or a
button. Form owners want a proper "thank you" with what happens next, and sometimes a whole page of the site.

## 2. What is there

- `Ending` (`packages/forms/src/types.ts`): `id`, `title?`, `message?`, `redirect_url?`, `when?`. Up to 20 per form.
- The API picks the ending (`endingFor`), fills merge variables in `title`, `message` (plain text) and
  `redirect_url` (values URL-encoded), and answers `{ ending: { id, title, message, redirect_url } }`
  (`api/src/modules/forms/merge.ts`).
- Sites replace the form with the title and message, or go to `redirect_url` when it is an `http(s)` URL.
- The builder's ending editor has Title, Message, Redirect to, and the condition.

## 3. Step 1: an ending with content, shown in place

### 3.1 The definition

An ending gains two optional parts. Everything that exists keeps working.

```jsonc
{
  "id": "end-general",
  "title": "Thanks, {name}",
  "message": "We will reply within two working days.",          // plain text, as now
  "body": "<p>We will reply to <strong>{email}</strong> within two working days.</p><ul><li>…</li></ul>",
  "button": { "label": "See our work", "url": "/work" }
}
```

- **`body`**: rich text for the ending, at most 10,000 characters. It may hold only: `p`, `br`, `strong`, `b`, `em`,
  `i`, `u`, `a` (with `href`), `ul`, `ol`, `li`, `h3`, `h4`, `blockquote`. Anything else is refused when the form is
  saved (422 naming the ending and the tag or attribute), never silently dropped. An `href` is `http(s)://…`,
  `mailto:…`, `tel:…`, or a path that starts with one `/`.
- **Merge variables in `body`** are the ones `title` and `message` take. Each value is HTML-escaped when it is filled
  in, so an answer can never add markup. A variable inside an `href` is refused when the form is saved: a link's
  address is written by the form's owner, not by the respondent.
- **`button`**: `label` (1 to 60 characters, plain text, merge variables allowed) and `url` (an `http(s)` URL or a
  path that starts with one `/`, at most 2,000 characters; merge variables are URL-encoded as in `redirect_url`).
- `message` stays. A site that knows `body` shows it instead of `message`; an older site, an email or a plain-text
  client shows `message`. The builder says so.
- `redirect_url` wins as today: with one, the respondent leaves the site and sees neither.

The allowlist and its check live in `@loomwork-cms/forms` (`endingBodyProblems(html)` and `sanitizeEndingBody(html)`,
no dependencies), so the API, the Admin UI and sites share one rule.

### 3.2 The API

- Saving a form checks `body` and `button` with the rest of the definition (`validateDefinition`).
- The answer to a submission gains two properties; nothing is renamed:

```jsonc
{ "data": { "received": true, "ending": {
  "id": "end-general", "title": "Thanks, Ada", "message": "We will reply within two working days.",
  "redirect_url": null,
  "body_html": "<p>We will reply to <strong>ada@example.com</strong> within two working days.</p>",
  "button": { "label": "See our work", "url": "/work" }
} } }
```

  `body_html` is the body with variables filled in (escaped) and passed through `sanitizeEndingBody` once more;
  `null` without a body. `button` is `null` without one.
- The honeypot, duplicate-email and bad-token paths answer the normal ending as today, with variables empty.
- The public form definition (`GET /v2/forms/:key/`) carries `body` and `button` of each ending as it carries
  `message`, so a site can show an ending before the API answers when it validates in the browser.

### 3.3 The builder

- The ending editor gets **Content** (a small rich-text editor: bold, italic, link, lists, heading, quote; with the
  variable picker the other inputs have) and **Button** (label, and a URL or path).
- **Message** is renamed "Plain-text message" with the help "Shown where rich content cannot be: emails, and sites
  that have not been updated."
- A **preview** of the ending as a site shows it, with sample values for the variables, beside the editor.
- With a Redirect URL filled in, Content and Button say "Not shown: the respondent is sent to the address below."

### 3.4 Sites

The five starters and www show, in place of the form: the title, then `body_html` when there is one (otherwise the
message), then the button. `body_html` goes through the starter's own HTML sanitizer for rich text before it is put on
the page, like any rich text from the CMS. Without JavaScript the same ending is shown after the post.

### 3.5 Not in step 1

Images, embeds and tables in an ending; several buttons; an ending per language (endings are not localized today).

### 3.6 As built (the engine, the API and the builder; 23 December 2026)

- **Merge variables are written `{name}`, `{email}`, `{hidden.key}`**, as in `title` and `message` (the
  pipeline's `{answers.email}` spelling is not filled in an ending).
- **When a form is saved.** The API keeps drafts that have problems and refuses them when they are published.
  An ending's `body` is the exception this spec asks for: create, update and import refuse it with `422`
  (`details.errors.definition`). A `button` with a problem is reported like the rest of the draft (`validation`) and
  refused on publish, because the builder saves while a button is half typed.
- **Also refused in a body:** a link inside a link, `/>` on a tag other than `br`, a second `href`, a loose `<`,
  and text that would become a tag when decoded once more (`&lt;script&gt;`; `1 &lt; 2` is fine). An address may not
  hold `{` or `}` at all, whitespace, a control character, a backslash, or a character reference other than
  `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;` and numeric ones.
- **`sanitizeEndingBody` keeps escaped text escaped.** It cannot drop `&lt;script&gt;` as the save check refuses it:
  that is what a respondent's answer looks like once it is filled in. It drops a script or a style with what it
  holds, other tags without their text, and a link that is not allowed without its text; it closes open tags.
- **`body_html`:** the stored body goes through the sanitizer before the variables are filled in as well as after,
  so a variable can only ever be in text. Line breaks in an answer become `<br>`. When the filled-in values add up to
  more than 200,000 characters, `body_html` is `null` and the site shows `message`.
- **`button`:** `null` when the label is empty after filling in, or when the address is no longer an `http(s)` URL
  or a path with one `/`. A button's address must be good with every variable empty and with every variable filled,
  so `/{x}/…` is refused when saved. A variable in the scheme or the host of a button's address (anything before
  the first `/`, `?` or `#` after `https://`) is refused too, by name: whoever fills in a variable must not choose
  where the button goes. `redirect_url` is checked as before; the guide says to keep variables to its path and query. `'`, `(`, `)`, `!` and `*` are percent-encoded too.
- **The builder** holds content that has a problem back from the draft and says so under the editor, so a draft
  never fails to save because of it. Its preview builds the page from the sanitized content element by element.

## 4. Step 2: an ending on a page of the site (planned)

- "After sending" becomes one choice per ending: **show this ending here** (step 1), **go to a page of this site**, or
  **go to a URL** (today's redirect).
- The page is chosen from the environment's pages and stored as a reference, so a renamed slug follows. Nothing is
  made automatically: a page per ending would tie a form's life to content (orphans when a form is deleted, a page
  type the system would have to guess, publishing and sync of something nobody asked for). A "Create a page for this
  ending" button can come later.
- The page shows the ending's content through a **form result** block that an editor places on it. The site carries
  the rendered ending to that page in a short-lived, server-side flash, as the starters already do for errors without
  JavaScript. No answer is ever put in a URL: names and addresses would end up in history, logs, analytics and caches.
- The result is shown once. A reload or a shared link shows the page without it.

## 5. Decisions

1. Richer endings in place first; the page option second. (Brent, 23 December 2026.)
2. No automatic pages.
3. Form data never travels in a URL.
4. `message` stays as the plain-text version; nothing existing is renamed or removed.

## 6. Risks

- **Markup from a form owner on a public page.** One allowlist, checked when saved, applied again when rendered, and
  again by each site's own sanitizer. Tests for script, event handlers, `javascript:` and `data:` addresses, unclosed
  and nested tags.
- **Markup from a respondent.** Values are escaped where they are filled in; a test sends markup as an answer.
- **Older sites.** They ignore `body_html` and `button` and show `message`. The published packages are still 0.1.0;
  sites built from them get the richer ending when they update.

## 7. Order of work

1. `@loomwork-cms/forms`: types, `endingBodyProblems`, `sanitizeEndingBody`, definition checks.
2. API: `renderEnding`, the public definition, tests (including the hostile ones).
3. Admin UI: the ending editor and its preview.
4. Starters and www.
5. Docs (`forms.md`), the MCP guide bundle, CHANGELOG.
