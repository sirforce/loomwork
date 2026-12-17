---
{
  "title": "Design systems are adopted, not delivered",
  "author": "jonah-feld",
  "categories": ["case-notes"],
  "tags": ["design-systems", "accessibility"],
  "published_at": "2026-11-24T09:00:00.000Z",
  "summary": "Quarrylane had already paid for one design system that nobody used. What we did differently the second time: start with engineers, keep the scope small, and migrate one team at a time.",
  "featured_image": "media:quarrylane-components.png",
  "featured_image_alt": "Quarrylane design system component sheet: buttons, inputs, status pills, a table, a chart card and an empty state",
  "seo": {
    "title": "Design systems are adopted, not delivered | Northlight",
    "description": "Lessons from building Quarrylane's design system: start with engineers, cover only what most screens need, and migrate one product team at a time.",
    "og_image": "media:quarrylane-components.png",
    "og_image_alt": "Quarrylane design system component sheet",
    "schema_type": "BlogPosting",
    "answer": "A design system succeeds only if teams choose to use it. For Quarrylane we agreed scope with engineers first, limited the system to tokens and the 22 components behind 80 percent of screens, shipped every component in code and design at once, and migrated one product team at a time, fixing their issues before moving on. All four teams adopted it in five months.",
    "focus_keyword": "design system adoption"
  }
}
---
When Quarrylane Analytics called us, it already had a design system. It was a large, carefully organized design file with 140 components, delivered by another firm eighteen months earlier. Engineers had opened it a handful of times. All four product teams were still building their own buttons.

Farah Iqbal, Quarrylane's VP of product, put it well on our first call: "We don't need a better library. We need one that people use."

That changed how we defined the job. The deliverable wasn't a design system. It was four teams using one.

## Start with the engineers

Most design systems start in the design team and are "handed over" to engineering. That is where they die, because the people who have to change their daily work were not in the room when it was decided.

We started with a lead engineer from each of the four teams. Wes and Leo spent the first two weeks pairing with them, going through the codebase rather than the design files, and running an interface inventory: every colour, type style, spacing value and component actually in production.

The inventory was humbling for everyone: 46 colours, 14 button styles, three date pickers, and no two tables alike. It was also useful, because it made the case for change without anyone having to argue it.

![Quarrylane design tokens](media:quarrylane-tokens.png "Tokens first: colour ramps, a 4 px spacing scale and a type scale, all named the same in code and design.")

## Keep the scope small

The previous system had tried to cover everything. We agreed with the engineers to cover only:

- **Tokens** for colour, type, spacing, radius and motion
- **The 22 components** that together made up about 80 percent of Quarrylane's screens: buttons, inputs, selects, the table, status pills, chart cards, empty states, dialogs and a few more

Everything else stayed out, explicitly, in a list everyone could see. Teams could keep their own one-off components; they just had to build them from tokens.

## Ship code and design together

Every component shipped as code and as a design component on the same day, with the same name, the same properties and the same documentation page. The documentation used real Quarrylane screens, not invented examples, and Sunniva wrote content guidelines alongside: how error messages are phrased, how empty states explain what to do, how numbers and dates are formatted.

Accessibility was built in at the component level. If the button is accessible, every screen that uses it gets that for free.

## Migrate one team at a time

This was the most important decision. Instead of announcing the system to everyone, we migrated the pipelines team first, working inside their sprint. They raised 31 issues: missing states, awkward properties, one table behaviour that didn't suit their data. We fixed all of them before moving to the next team.

By the time the fourth team started, the system had been hardened by three teams of real use, and the first teams were telling the others it saved them time. That is worth more than any launch presentation.

![Quarrylane pipeline dashboard](media:quarrylane-dashboard.png "The pipeline health dashboard, rebuilt entirely from system components.")

## What changed

All four teams were on the system within five months, without any team pausing feature work. The number of colours in production went from 46 to 12, all passing contrast checks. An accessibility audit of the same 40 screens before and after migration found 70 percent fewer issues.

Quarrylane has since hired a design system lead to own it. That may be the best measure of all: the system is now worth a full-time job, because people depend on it.
