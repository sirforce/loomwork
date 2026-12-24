---
{
  "title": "The content model in the Admin, and forms that take files",
  "author": "loomwork-team",
  "categories": ["announcements"],
  "tags": ["announcement", "content-modeling", "forms"],
  "published_at": "2026-12-24T15:00:00.000Z",
  "summary": "Page types, collections and components are now edited on a screen, with every save reviewed and a history to restore. Forms take file uploads on every starter and end with the visitor's own answers.",
  "featured_image": "media:admin-model-review.jpg",
  "featured_image_alt": "Loomwork Admin UI: the review before a content model change is saved: a removed field leaves 7 items, its values are kept",
  "seo": {
    "title": "The content model in the Admin, and forms that take files",
    "description": "Edit page types, collections and components in the Loomwork Admin UI, with reviewed saves and history. Forms take files and end with the visitor's answers.",
    "og_image": "media:admin-model-review.jpg",
    "og_image_alt": "The review before a content model change is saved",
    "schema_type": "BlogPosting"
  }
}
---
Two pieces of work reached loomwork.link between 19 and 23 December. Both are in the open-source repository, and both have a short video on the [video tour](/tour/).

## The content model, in the Admin UI

Until now a page type or a collection was made through the API or by importing a sample set. It is now a screen: **Settings, Content model**. Page types, collections and a library of components are created and changed there.

![Loomwork Admin UI: Settings, Content model, with the page types of the Ember & Oak Coffee sample site](media:admin-content-model.jpg "The content model of a site: page types, collections and components")

The part we care most about is what happens to content that already exists:

- **Every field shows how much content uses it**, so you know what a change touches before you make it.
- **Every save is reviewed first.** The screen says what changes and what happens to existing content, including what a site reading the API will stop receiving.
- **Removing a field deletes nothing.** Its values are kept, and the field can be put back with them.
- **Every version of the model is kept.** Compare two versions, or restore one: the values come back with the fields.
- **Outside Development, a change has to be confirmed.** The usual way is still to change the model in Development and bring it over with copy and sync.
- **Components are defined once** and used by many page types.

![Loomwork Admin UI: the history of a page type, two versions compared with what changed](media:admin-model-history.jpg "Two versions of a page type, compared")

When two people open the same type, each sees the other, and one edits at a time.

Watch it: [Shape your content model without losing content](/tour/#video-content-model) (1:17). The guide is [Content modeling](/docs/content-modeling/).

## Forms that take files, and end with something useful

A form could already have a file field. What was missing was the other end: the starter sites now upload the file through the site's own server, which checks its type and size, and the entry arrives in the inbox with the file attached. This works in all five starters.

![Loomwork Admin UI: a form entry in the inbox with an uploaded PDF and a Download button](media:admin-entry-file.jpg "An entry with its file (made-up data, from the recording)")

Files are downloaded through the API by people who may read the entry. Files that were uploaded and never sent are deleted by a daily job, and each tenant sets how long the files of entries are kept.

The **ending** of a form, what a visitor sees after sending, also does more:

- rich text with the visitor's own answers merged in, and a button;
- or a page of your site, with the result shown on it;
- or another address, as before.

![Loomwork Admin UI: the ending of a form in the form builder, with merged answers, a button and a preview](media:admin-form-ending.jpg "An ending with the visitor's answers and a button, with its preview")

The [contact form](/contact/) on this site uses one: send a message and the reply names your topic and the address we will write to.

Watch it: [Forms that take files, and end with something useful](/tour/#video-form-endings-uploads) (1:06). The form in that video was made for the recording; it is not a job posting. The guide is [Forms](/docs/forms/).

## Getting it

The server and the starters in the [repository](https://github.com/sirforce/loomwork) have all of this today. The packages on npm and NuGet are still at 0.1.0 and will be published again when this round of development is complete, so for now build the client and forms packages from the repository if you need the new parts.
