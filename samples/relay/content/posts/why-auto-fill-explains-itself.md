---
{
  "title": "Why auto-fill explains itself",
  "author": "theo-marchetti",
  "categories": ["product"],
  "tags": ["fairness", "shift-swaps", "release-notes"],
  "published_at": "2026-04-21T15:00:00.000Z",
  "summary": "A suggestion you can't check is a suggestion you can't trust. How we designed auto-fill and swap checks to show their reasoning, and why that made managers use them more.",
  "featured_image": "media:mock-auto-fill.png",
  "featured_image_alt": "Relay auto-fill results listing the reasons one person was picked for a Saturday shift and others were not",
  "seo": {
    "title": "Why auto-fill explains itself | Relay",
    "description": "How we designed Relay's auto-fill and swap checks to show their reasoning in plain language, and why managers trust and use them more.",
    "og_image": "media:mock-schedule.png",
    "og_image_alt": "A Relay weekly schedule with shifts filled by auto-fill",
    "schema_type": "BlogPosting"
  }
}
---
The first version of auto-fill, in 2023, was a button that filled every empty shift on the schedule. It was quite good at it. Almost nobody used it.

When we asked why, the answers were consistent. Managers didn't know why it had picked who it picked, so they checked every assignment by hand, which took longer than doing it themselves. One clinic manager put it simply: "I'm the one who has to explain the schedule to my team. I can't explain this."

That conversation shaped how we've built every automatic decision in Relay since.

## Rule one: say why

Every suggestion auto-fill makes now comes with its reasons, in plain language. Hover over a suggested shift and you see something like:

- Holds the Nurse role
- Available Thursday after 12 PM
- 30 hours scheduled this week, under the 40-hour limit
- Has worked 1 of the last 8 weekends, fewer than the team average of 3

The reasons are the same checks a manager would make, in the order a manager would make them. Nothing about the decision is hidden.

## Rule two: never assign without a person saying yes

Auto-fill suggests; it doesn't assign. Suggested shifts appear with a dashed outline. Accept them one by one, or all at once, and they become real shifts. Change any you disagree with. Nothing reaches staff until a manager publishes.

That sounds slower. In practice it's faster, because the manager reviews suggestions instead of building from nothing, and the reasons make the review quick.

## Rule three: the same rules everywhere

The checks auto-fill uses are the same ones Relay applies to swaps, open shifts and manual edits. If auto-fill won't put someone on a shift because they'd go into overtime, a swap that does the same thing fails the same check, with the same wording.

In April's release, swap requests started showing those checks too: each request lists every check with a tick or a cross and a short explanation, such as "Luis would reach 46 hours this week".

![A swap request listing five passed checks](media:mock-swap.png "Swap requests use the same checks, in the same words, as auto-fill.")

Consistency matters more than it seems. When the rules are the same everywhere, managers learn them once and trust them everywhere. That's what let us add auto-approval for swaps that pass every check. About 60% of teams with swaps turned on now use it.

## Fairness you can see

The most-requested change to auto-fill in 2025 was fairness. Staff noticed when the same people got every weekend, and managers didn't have an easy way to see it.

Auto-fill now looks back over the last eight weeks and prefers people who've worked fewer weekends, closing shifts or holidays than their coworkers, within their availability. Because it explains itself, the fairness is visible: "fewer weekends than the team average" appears right in the reasons.

We also added each person's recent share to the People screen, so managers can see the pattern without running auto-fill at all.

## What we got wrong along the way

Our first fairness rule treated every weekend shift the same. A team at a pool pointed out that Saturday morning swim lessons are popular and Sunday evening closes are not. Fairness is now counted per shift type, which managers can set up under *Settings → Shift types*.

We also over-explained at first. Early versions listed every check, including obvious ones, and the important reason got lost. Now auto-fill shows the deciding reasons first and puts the rest behind *More*.

![Paper sketches of app screens on a desk](media:planning-desk.jpg "Early sketches of how suggestions and their reasons would appear.")

## What's next

We're working on showing the same reasoning when Relay *can't* fill a shift: not just "no one available" but which constraint ruled out each person, so a manager can decide which one to relax. If you'd like to try it early, write to us through the [contact page](/contact).
