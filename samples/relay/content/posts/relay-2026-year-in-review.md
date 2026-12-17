---
{
  "title": "Relay in 2026: the year in review",
  "author": "noor-castellan",
  "categories": ["company"],
  "tags": ["release-notes", "multi-location", "open-shifts", "payroll"],
  "published_at": "2026-12-15T15:00:00.000Z",
  "summary": "Thirteen releases, 900 new teams, an office move and a lot of time in kitchens, clinics and warehouses. What we shipped this year, what we learned and what we got wrong.",
  "featured_image": "media:mock-locations.png",
  "featured_image_alt": "The Relay locations overview with six location cards",
  "seo": {
    "title": "Relay in 2026: the year in review",
    "description": "Thirteen releases, 900 new teams and what we learned in 2026: open shift offers, labor budgets, payroll mapping, offline mode and more.",
    "og_image": "media:mock-locations.png",
    "og_image_alt": "The Relay locations overview with six location cards",
    "schema_type": "BlogPosting"
  }
}
---
At the end of every year I write down what we shipped, what we learned and what we'd do differently. Here's 2026.

## By the numbers

- **2,300 teams** now schedule with Relay every week, up from about 1,400 at the start of the year.
- **180,000 people** have the app on their phone.
- **13 releases** you can read about in the [changelog](/changelog), and a few hundred smaller fixes you hopefully didn't notice.
- **38 people** on the Relay team, up from 27. We moved into a bigger office in Millbrook in April, and most of us still work remotely most days.

## What we shipped

Looking back, the year had three themes.

### Fewer phone calls for managers

[Open shifts with offers](/blog/open-shifts-now-take-offers) in January, swap checks that explain themselves in April and auto-approval for swaps that pass them, and the time-off coverage check in October. Each one moved a decision that used to need a phone call into a list a manager can clear in a few minutes.

### Knowing the cost before payday

Labor budgets per location in March, and [payroll export with column mapping](/blog/payroll-export-without-the-spreadsheet) in June. Together they mean a Business customer can see the cost of next week while building it, and turn approved hours into a payroll file in one step.

### Bigger teams, more sites

The locations overview in August, user provisioning in September and schedule templates and rotations in December. More of our customers now run several sites, and these were the features they asked for most.

![A weekly schedule built from a template](media:mock-schedule.png "Templates and rotations, our last release of the year.")

## What we learned

**Managers trust what they can check.** Every automatic decision we added this year came with its reasons. Usage followed: once swap checks explained themselves, about 60% of teams with swaps turned on auto-approval within three months.

**The staff side matters as much as the manager side.** Offline mode in July was a small release by our standards. It generated more thank-you emails than anything else we shipped, almost all from people in basements, walk-in coolers and warehouses.

**Time on the floor is worth it.** Everyone at Relay spent at least one day this year with a customer team. Most of the year's roadmap changed because of something someone saw on one of those days.

![A warehouse floor with stacked containers](media:warehouse-floor.jpg "Several of this year's releases started on a warehouse visit.")

## What we got wrong

We underestimated how long the overnight-shift fix would take to find. Overtime for shifts crossing midnight at the end of a pay week was counted in the wrong week for about six weeks before we caught it in November. We recalculated open timesheets and wrote to every affected customer, but it shouldn't have happened. We've added tests for every pay-week boundary we could think of, and asked customers to tell us about the ones we couldn't.

We also launched EU data residency later than we said we would, in October instead of July. We'd rather be late than cut corners on it, but we should have said so sooner.

## Thank you

To every manager who sent us a feature idea, every staff member who wrote in from a break room, and every customer who let one of us shadow a shift: thank you. We'll write about what's coming in 2027 next month.
