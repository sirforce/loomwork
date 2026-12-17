---
{
  "title": "Open shifts now take offers",
  "author": "theo-marchetti",
  "categories": ["product"],
  "tags": ["open-shifts", "mobile", "release-notes", "fairness"],
  "published_at": "2026-01-20T15:00:00.000Z",
  "summary": "First-come, first-served is fast but not always fair. Relay 5.0 lets managers collect offers for an open shift and choose, with premiums and deadlines.",
  "featured_image": "media:mock-open-shifts.png",
  "featured_image_alt": "A manager choosing between three staff offers for an open Saturday shift in Relay",
  "seo": {
    "title": "Open shifts now take offers | Relay",
    "description": "Relay 5.0 lets managers collect offers for open shifts and choose who works them, with premiums for hard-to-fill shifts and deadlines.",
    "og_image": "media:mock-mobile.png",
    "og_image_alt": "The Relay mobile app showing open shifts with Pick up buttons",
    "schema_type": "BlogPosting",
    "answer": "Open shift offers in Relay let managers post a shift, have eligible staff offer to take it, and then choose from the offers instead of giving it to whoever tapped first. Managers can add a pay premium to hard-to-fill shifts and set a deadline after which the shift goes to the first offer automatically."
  }
}
---
Since the first version of Relay, an open shift has gone to whoever picked it up first. Post the shift, everyone eligible gets a notification, the fastest thumb wins.

That's still the right answer most of the time. When a cook calls in sick at 3 PM, a manager wants the shift covered, not a decision to make. But over the last year, managers kept telling us about the other times.

## Fast isn't always fair

Three patterns came up again and again in conversations with customers:

- **The same people always win.** Staff who keep notifications on and their phone in their pocket get every extra shift. Others never see one in time.
- **The wrong person wins.** Someone picks up a Saturday double when they've already worked four closes that week. The rules allow it; the manager wouldn't have chosen it.
- **Predictable gaps get treated like emergencies.** A shift posted two weeks ahead for a holiday weekend doesn't need to go in ten seconds.

Managers worked around this by posting shifts in the group chat and asking people to reply, which brought back all the problems Relay was meant to fix.

## How offers work

From Relay 5.0, each open shift has a fill mode. **First to pick up** works as it always has. **Collect offers** works like this:

1. The manager posts the shift and chooses *Collect offers*.
2. Relay notifies everyone who holds the role, is available and wouldn't go over their hours or into overtime.
3. Staff tap *Offer to work*. They can withdraw the offer until the manager decides.
4. The manager sees the offers in a list, with each person's hours that week and how many extra shifts they've picked up in the last month.
5. The manager chooses. Everyone who offered gets an answer.

![An open swap request with checks, as the manager sees it](media:mock-swap.png "Managers see the same checks for offers as for swaps.")

## Premiums and deadlines

Two settings make offers more useful.

**Premiums.** Add an hourly premium to a shift, for example +$2 for a Saturday night. The premium shows on the shift in the app and flows into timesheets and payroll exports as its own line.

**Deadlines.** Set a time after which the shift goes to the first offer automatically, so a shift never sits unfilled because the manager was busy. If nobody has offered by the deadline, Relay tells the manager.

## What we learned in testing

We ran offers with 40 teams for six weeks before release. Two things surprised us.

First, managers used offers for about a third of open shifts, not most of them. Emergencies still went first-come, first-served. Offers were for shifts posted more than two days ahead.

Second, the history column mattered more than we expected. Seeing "3 extra shifts this month" next to one name and "0" next to another changed decisions. Several managers told us it was the first time they'd noticed how uneven extra shifts had become.

![A restaurant kitchen with a chalkboard menu](media:kitchen-open.jpg "Restaurants in the test used offers mostly for weekend shifts posted well ahead.")

## Available now

Open shift offers are available on Team, Business and Enterprise plans. Turn them on under *Settings → Locations → Swaps and open shifts*, or choose the fill mode each time you post a shift. The [shift swaps guide](/guides/configure-shift-swaps-and-approvals) covers the settings in detail.

As always, tell us what works and what doesn't. Most of what's in this release started as a manager's email.
