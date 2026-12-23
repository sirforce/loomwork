# Spec 080: Form endings with content, and endings on a page

Status: **steps 1 and 2 are built and deployed** (23 December 2026). Left for later: see 3.5 and 4.5. Written 23 December 2026 from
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

## 4. Step 2: an ending on a page of the site

Built 23 December 2026, after step 1 went live the same day.

### 4.1 The definition

An ending gains one optional property:

```jsonc
{ "id": "end-general", "title": "Thanks, {name}", "body": "<p>…</p>", "button": { … },
  "page": "/v2/pages/landing-page/thank-you/" }
```

- **`page`** names a page of the environment the way a reference field in content does: `/v2/pages/<page type>/<slug>/`.
  That form travels in packages, backups and Copy and sync, where an id would not.
- "After sending" is one choice per ending: **show the ending here** (none of the two), **go to a page** (`page`), or
  **go to a URL** (`redirect_url`). An ending with both `page` and `redirect_url` is refused when the form is saved.
- A page that does not exist, or is not published, is reported with the form's other problems and does not stop a
  save or a publish: pages come and go after a form is published, and the form must keep working. The respondent then
  sees the ending in place (4.2).

### 4.2 The API

The answer to a submission gains `ending.page`:

```jsonc
"ending": { "id": "…", "title": "…", "message": "…", "redirect_url": null, "body_html": "…", "button": { … },
            "page": { "path": "/thank-you", "title": "Thank you" } }
```

- `path` is the page's address on the site, as the site's SEO settings give it (the page type's URL pattern, with the
  locale prefix of the submission's language where the site uses one): always a path that starts with one `/`.
- `page` is `null` when the ending names none, when the page is not there or not published in that language, or when
  its address cannot be worked out. A slug that was renamed is followed through the site's redirects.
- Nothing of the respondent is in `path`. Title, content and button are answered as in step 1: the site shows them on
  that page.
- The public form definition carries `page` as stored.

### 4.3 The builder

- The ending editor leads with **After sending**: "Show this ending here", "Go to a page of this site", "Go to another
  address". The second shows a page picker (search by title or slug, the page type beside each, a mark on pages that
  are not published); the third the URL input that exists.
- With "Go to a page", Title, Content and Button stay: help says "Shown at the top of that page, once."
- The preview says where the respondent lands.

### 4.4 Sites

- **With JavaScript:** after a successful submit with `ending.page`, the site keeps the rendered ending (title,
  `body_html`, button: nothing else) for that one visit in the browser's `sessionStorage`, goes to `page.path`, shows
  it there as a result panel at the top of the page's content (`role="status"`, focused, dismissible), and removes it
  from storage as it is read. A reload, another tab or a shared link shows the page without it. The body goes through
  `sanitizeEndingBody` again where it is put on the page. Pages stay cacheable: the server never renders the result.
- **Without JavaScript:** the ending is shown in place, as in step 1, with a link to the page ("Continue to
  <title>"). ASP.NET Core, which has no script for forms, may carry the result to the page in a signed, HttpOnly,
  short-lived cookie scoped to that path instead, provided a response that holds a result is never cached or shared.
- `page.path` is only followed when it starts with one `/` and is not `//` or `/\`. Otherwise the ending is shown in
  place.
- Nothing of the form is ever put in a URL.
- A page does not need a block for this. A "form result" block that an editor can place where the result should
  appear is left for later.

### 4.5 Not in step 2

Making the page from the builder; the placeable result block; a result that survives a reload.

### 4.6 As built (the engine, the API and the builder; 23 December 2026)

- **The reference.** `page` is read with the pattern content uses for a page reference (`PAGE_PATH`, now exported
  from `@loomwork-cms/forms`), and each part must be letters and digits joined by `-` or `_` (`*` for the type of a
  single page), at most 255 characters: so no host, query, fragment, `..`, variable or space. A `page` of another
  shape, and `page` with `redirect_url`, are reported with the draft's problems and refused on publish.
- **The language.** A submission does not say which language its page was in, so the page is looked for, and its
  address given, in the site's default language. A page that is only published in another language answers `null`.
- **The address** is `itemPath` with the page type's URL pattern (`typeConfigFor`, `/{slug}` when the type has
  none) over the page's SEO subject (`pageSubject`), the pieces the SEO module makes a canonical URL from. An address
  that is not a path a site may follow (`isEndingPagePath`), or that holds a backslash, answers `null`. Doc pages
  have no address as a page and answer `null`.
- **A renamed slug.** When no published page has the stored slug, the redirects of the site are followed from the
  old address (up to five, without counting a hit), and the page is answered only when a published page of the same
  type has exactly the address a redirect leads to. A redirect to another host, to an address with no such page, a
  `410` or a loop answers `null`.
- **A members-only page** is answered with its path and an empty `title`.
- **With a redirect,** `page` is `null`: the form's own confirmation address still wins over every ending.
- **Warnings.** The API had errors only. A form in full now answers `validation: { ok, errors, warnings }`;
  `warnings` holds one line per ending whose page is not there to be shown, the same line whatever the reason, so a
  page of another environment cannot be told from one that is nowhere. `ok` and publishing do not look at them.
- **The builder** marks a chosen page that is not published or not found from its own list of pages. "Not shown:
  the respondent is sent to the address below" of 3.3 reads "above": the address input is now under "After sending",
  at the top.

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
