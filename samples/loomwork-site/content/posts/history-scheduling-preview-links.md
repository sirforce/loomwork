---
{
  "title": "Version history, scheduling and preview links in the Admin",
  "author": "loomwork-team",
  "categories": ["announcements"],
  "tags": ["announcement", "publishing"],
  "published_at": "2026-12-25T15:00:00.000Z",
  "summary": "Three things the API has done for a long time now have screens: a History tab with compare and restore, a Schedule card with a list of everything scheduled, and preview links that show a draft to someone without an account.",
  "featured_image": "media:admin-history-compare.jpg",
  "featured_image_alt": "Loomwork Admin UI: the History tab of a page, two versions compared side by side with the changed words marked",
  "seo": {
    "title": "Version history, scheduling and preview links in the Admin",
    "description": "The Loomwork Admin UI now has a History tab with compare and restore, scheduled publishing with time zones, and preview links for reviewers.",
    "og_image": "media:admin-history-compare.jpg",
    "og_image_alt": "Two versions of a page compared in the History tab",
    "schema_type": "BlogPosting"
  }
}
---
Version history, scheduling and preview links have been in the Loomwork API for a long time. Until now you had to call the API to use them. Each now has a screen in the page, post and collection item editors, and each has a short video on the [video tour](/tour/).

Building the screens also meant reading what the three APIs really did, and putting right what a screen could not honestly promise. The [changelog](/changelog/) lists those changes for API users.

## History: what it said before, and putting it back

Every save that changes something is a version. The **History** tab, beside Content and SEO, lists them.

- **Each version says what it is to the site** (on the site, a draft, was on the site), who saved it and when, and which fields it changed, by their labels.
- **One version can be read in full**, and **any two can be compared** side by side. Values are shown in words: rich text by paragraph, a file by its name, rows and sections with their fields. The older version is on the left, and what differs is marked with a sign and a bar as well as a colour.
- **A restore is a new version on top.** Nothing is deleted, so a restore can itself be undone.
- **You choose how to restore.** As a draft, which is the default and leaves the site as it is, or restore and publish, which changes the site at once and, outside Development, needs a tick.

![Loomwork Admin UI: the History tab of a page, two versions compared side by side with the changed words marked](media:admin-history-compare.jpg "Two versions of a page, compared in words")

![Loomwork Admin UI: the dialog for restoring a version, as a draft or published, with the fields that change](media:admin-history-restore.jpg "Restore as a draft, or restore and publish")

Viewers can read and compare; Editors and above restore. A version holds the fields and the SEO fields. The address of an item, who may read it, and a post's author, categories and tags are not part of a version, and the dialog says so.

Watch it: [Version history: compare and restore](/tour/#video-version-history) (1:02). The guide is [Workflow, scheduling and versions](/docs/workflow-scheduling/).

## Scheduling: publish at a time you choose

**Schedule…** is beside Publish in every editor, and on a Schedule card in the side column. You give a date, a time and a time zone, and optionally a time to take the item off the site again. Before you confirm, a sentence says exactly what will happen and how far off it is.

![Loomwork Admin UI: the dialog for scheduling a page, with a date, a time, a time zone and a sentence that says what will happen](media:admin-schedule-dialog.jpg "A date, a time, a time zone, and what will happen")

What a schedule publishes is worth knowing: at its time it does what Publish would do at that moment. For an item that is already on the site, every change saved by then goes live. A schedule does not freeze the text you see on the day you make it.

**Content, Scheduled** lists everything scheduled in the environment, soonest first. When a schedule cannot run (something required is missing, a publish hook refuses, the item is in review), nothing is published, and the card says why and what to do next.

![Loomwork Admin UI: Content, Scheduled, with one page set to be published](media:admin-scheduled-list.jpg "Everything scheduled in an environment")

The job worker runs the schedules and looks once a minute, so it has to be running, and an item goes live within a minute or so of its time.

Watch it: [Schedule a publish](/tour/#video-schedule-publish) (0:57). In the video the page is scheduled for about two minutes ahead and the worker publishes it; the wait is cut out, nothing else.

## Preview links: a draft for someone without an account

A preview link shows one item's draft to a client, a reviewer or your team. The **Preview links** card makes one and says, in a sentence, what you are handing out, to whom, and until when. You choose who may open it:

- **anyone with the link**, with an optional password;
- **people on a list**, who prove their address with a code sent by email (this needs email configured on the server);
- **team members**, who sign in.

Nobody is emailed the link: you send it yourself. A link expires after 1, 7, 30 or 90 days, and deleting it stops it at once.

![Loomwork Admin UI: the dialog for a new preview link, with a title and message for the reviewer and a sentence that says what is handed out](media:admin-preview-link-new.jpg "A new preview link, and what it hands out")

The link opens a **preview page**. It says that it is a preview of a draft and not the site, shows the item's fields as plain text, and takes the reviewer's response: looks good, needs changes, or just a comment. It shows nothing about the item until the link has let the reviewer in.

![The Loomwork preview page: a banner that says it is a preview of a draft, the sender's message, and the first fields of the item as text](media:admin-preview-page.jpg "What a reviewer opens")

Back in the editor, **Views and responses** shows when a link was opened and what came back.

![Loomwork Admin UI: Views and responses of a preview link, with one response that asks for changes](media:admin-preview-responses.jpg "A reviewer's response, beside the content (made-up data, from the recording)")

Watch it: [Preview links for reviewers](/tour/#video-preview-links) (1:33). The guide is [Preview mode](/docs/preview/).

## What is not there yet

- **The preview page is plain text.** It shows the fields under their labels, not your site's design, and it names pictures and links instead of showing them (a picture is shown only when it is in your own media storage). To see a draft in the real design, use [`preview=1`](/docs/preview/) on your own site.
- **Recurring schedules and "embargo"** exist in the API only, and are not finished: the guide says what they do and do not do. The screen shows a recurring schedule read-only.
- **There is no list of every preview link in an environment**, and a link cannot be changed or extended: make a new one.
- **Approval workflows and bulk operations** still have no screens. Their API works.
- **The editors read and write one language.** Histories are kept per language in the API; a language switch in the editors is its own piece of work.

## Getting it

The server in the [repository](https://github.com/sirforce/loomwork) has all of this. Deploy the API, the Admin UI and the job worker together, because the screens use routes and states this release adds, and read the deploy notes in the changelog before you do: they name three database migrations and the settings that decide where preview links open.
