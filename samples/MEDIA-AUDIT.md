# Sample media audit

This file records the image coverage of the five sample sets: which items have a
lead image and a gallery, what was missing or doubled up, and what was done about
it. The tables between the AUDIT markers are generated: run
`pnpm samples:audit --write` after changing content or media. `pnpm samples:test`
fails if a post or collection item has no lead image, if two items of the same
collection share one, or if an image is over 1600 px or 350 KB.

## Findings (December 2026) and what changed

Counts are showcase items: pages, posts and collection items, without the
text-only collections (FAQs, reviews, testimonials, careers, plans).

| Set | Items | Without a lead image (before → after) | Shared within a collection (before → after) | Oversized files (before → after) | Media size (before → after) |
|-----|-------|----------------------------------------|---------------------------------------------|----------------------------------|-----------------------------|
| `ember-and-oak` | 43 | 1 → 1 (the FAQ page) | 0 → 0 | 1 → 0 | 4.0 → 4.0 MB |
| `harbor-table` | 78 | 8 dishes → 0 | 0 → 0 | 0 → 0 | 3.6 → 5.2 MB |
| `northlight-studio` | 44 | 0 → 0 | 0 → 0 | 2 → 0 | 4.8 → 4.8 MB |
| `relay` | 59 | 7 → 3 (FAQ, pricing and changelog pages) | 3 → 0 | 0 → 0 | 2.1 → 2.5 MB |
| `wayfarer-journal` | 51 | 0 → 0 | 0 → 0 | 3 → 0 | 7.1 → 7.6 MB |

The four pages still without a hero image (Ember & Oak FAQ, Relay FAQ, pricing
and changelog) are text-first pages by design: their content is the table, list
or feed. Posts that reuse the photo of the item they are about (a post on the
Huila harvest showing the Huila photo) are listed below as "shared across kinds";
that is intended.

### Ember & Oak (coffee roaster)

- **Found:** product images were generic coffee photos, several of them a poor fit
  (a stack of sacks for a Guatemalan single origin, a French press for the decaf,
  a batch brewer for a blend), and most were also used by a page or post. Seven of
  twelve products had no gallery. `drying-beds.jpg` was 2048 px and 696 KB.
- **Done:** a generated product shot for every coffee (`bag-<product>.png`,
  1200×1200): a bag with a label in its own colour showing name, origin, roast
  level, process, tasting notes and weight, all read from `products.json`. The
  previous photo moved into the product's gallery, so all twelve products now have
  a distinct lead image and a gallery. `drying-beds.jpg` resized.

### Harbor Table (restaurant and events)

- **Found:** 8 of 30 dishes had no image. Three events used share-card graphics
  (`og-*.png`) as their image and the other six reused dish photos. Menu sections
  reused dish photos. Saltmeadow Growers (supplier) used the same photo as a dish
  and an event. Events had no gallery field.
- **Done:** 8 CC0 / public-domain dish photos from Openverse (`sources.json`,
  `credits.json`, `CREDITS.md`). The crab toast photo is grilled bread with a
  tomato topping, the closest openly licensed match; its alt text describes what it
  shows. A distinct supplier photo (`harvest-turnips.jpg`). A generated poster per
  event (`poster-<event>.png`, 1200×1500, date, time, price and sold-out state
  from `events.json`) and a card per menu section (`menu-<section>.png`, dishes and
  prices from `dishes.json`). Events gained a `gallery` field (schema) with 2–3
  related photos each.

### Northlight Studio (design agency)

- **Found:** every item had an image; case studies had galleries, but only three
  of eight had an identity board. `glass-facade.jpg` and `tomatoes-crate.jpg` were
  2048 px tall.
- **Done:** generated identity boards for Saltmarsh Museum, Common Acre, Brightwater,
  Alder Bay Transit and Quarrylane, added to their galleries. Two photos resized.
  Team portraits stay generated monograms: no photos of real people stand in for
  fictional staff.

### Relay (SaaS)

- **Found:** "Calendar feeds" reused the availability screenshot and "Permissions
  and SSO" the timesheets screenshot; two changelog entries shared the mobile app
  screenshot; four changelog entries had no image.
- **Done:** seven new generated product screens (`mock-calendar-feeds`,
  `mock-permissions`, `mock-provisioning`, `mock-auto-fill`, `mock-overtime`,
  `mock-daylight-saving`, `mock-open-shifts`), each matching what its feature or
  changelog entry says. Two posts switched to the screen that fits them.

### Wayfarer Journal (travel magazine)

- **Found:** every destination had a hero and a gallery but no map; the
  destinations map was dots on a grid with no coastlines. Three photos were over
  1600 px, two of them over 350 KB.
- **Done:** a locator map for each of the 14 destinations (`map-<destination>.png`,
  1200×900: regional coastline and borders, pin, scale bar, compass, best season,
  ideal stay and a world inset), added to the end of each gallery, and real
  coastlines behind `map-destinations.png`. Coastlines and borders are Natural Earth
  1:50m and 1:110m (public domain) via the world-atlas package, clipped and
  committed as `tools/data/wayfarer-geo.json` (`tools/data/build-wayfarer-geo.mjs`
  rebuilds it). Three photos resized.

### All sets

- `fetch-media` now fits photos inside 1600×1600 (it only limited the width) and
  lowers JPEG quality until a photo is at most 350 KB (`max_kb` in `sources.json`).
- Every generated graphic is drawn by `samples/tools/sets/<set>.mjs` from the
  set's own content and `brand.json` colours; `pnpm samples:graphics` rebuilds
  them and lists them in `media/generated.json`.

<!-- AUDIT:START -->
Generated by `node samples/tools/audit-media.mjs --write`. Lead image = the first of
`image`, `images`, `hero_image`, `cover_image`, `featured_image`, `screenshot`, `portrait`, `logo`. Text-only collections (faqs, reviews, testimonials, careers, plans, availability) are left out.

| Set | Items | With lead image | Without | Shared within a collection | Shared across kinds | With gallery | Media files | Media size |
|---|---|---|---|---|---|---|---|---|
| `ember-and-oak` | 52 | 51 | 1 | 0 | 12 | 15 | 72 | 4.0 MB |
| `halcyon-hart` | 46 | 46 | 0 | 0 | 7 | 0 | 77 | 16.7 MB |
| `harbor-table` | 82 | 82 | 0 | 0 | 16 | 9 | 93 | 5.2 MB |
| `loomwork-site` | 45 | 35 | 10 | 0 | 5 | 0 | 60 | 2.4 MB |
| `northlight-studio` | 49 | 49 | 0 | 0 | 10 | 8 | 97 | 4.8 MB |
| `relay` | 63 | 60 | 3 | 0 | 14 | 0 | 76 | 2.5 MB |
| `volta` | 41 | 40 | 1 | 0 | 8 | 0 | 100 | 2.9 MB |
| `wayfarer-journal` | 58 | 58 | 0 | 0 | 15 | 20 | 101 | 7.6 MB |

### ember-and-oak

| Kind | Id | Title | Lead image | Gallery |
|---|---|---|---|---|
| page:landing-page | `about` | About us | `roaster-cooling-beans.jpg` |  |
| page:brew-guide | `batch-brewer` | Flat-bottom batch brewer | `batch-brew-counter.jpg` |  |
| page:landing-page | `brew-guides` | Brew guides | `pour-over-kettle.jpg` |  |
| page:landing-page | `cafes` | Our cafés | `cafe-wood.jpg` |  |
| page:brew-guide | `cold-brew` | Cold brew concentrate | `cold-brew-iced.jpg` |  |
| page:contact-page | `contact` | Contact us | **none** |  |
| page:brew-guide | `espresso-at-home` | Espresso at home | `espresso-pour.jpg` |  |
| page:landing-page | `faq` | Frequently asked questions | **none** |  |
| page:brew-guide | `french-press` | French press | `french-press-row.jpg` |  |
| page:home | `home` | Home | `beans-closeup.jpg` |  |
| page:brew-guide | `inverted-press` | Inverted piston brewer | `dripper-scale.jpg` |  |
| page:brew-guide | `pour-over` | Pour-over with a cone dripper | `pour-over-top.jpg` |  |
| page:landing-page | `shop` | Shop coffee | `beans-closeup.jpg` |  |
| page:brew-guide | `stovetop-pot` | Stovetop pot | `moka-gas-stove.jpg` |  |
| page:landing-page | `subscriptions` | Coffee subscriptions | `beans-scoop.jpg` |  |
| page:landing-page | `wholesale` | Wholesale | `coffee-sacks.jpg` |  |
| post | `before-we-open` | Before we open: the first 90 minutes at our cafés | `cafe-stools.jpg` |  |
| post | `building-winter-hearth-2026` | Building this year's Winter Hearth | `beans-burlap.jpg` |  |
| post | `cold-brew-for-the-week` | Cold brew for the whole week | `cold-brew-iced.jpg` |  |
| post | `decaf-done-properly` | Decaf, done properly | `beans-scoop.jpg` |  |
| post | `dial-in-espresso-at-home` | How to dial in espresso at home | `espresso-pour.jpg` |  |
| post | `reading-a-roast-curve` | Reading a roast curve | `roaster-cooling-tray.jpg` |  |
| post | `ten-days-in-huila` | Ten days in Huila | `cherries-branch.jpg` |  |
| post | `the-grinder-matters-most` | Why the grinder matters more than the brewer | `pour-over-bloom.jpg` |  |
| post | `washed-natural-honey` | Washed, natural, honey: how processing shapes the cup | `drying-beds.jpg` |  |
| post | `water-for-better-coffee` | Better water, better coffee | `pour-over-kettle.jpg` |  |
| post | `what-roast-level-really-means` | What roast level really means | `beans-bowl.jpg` |  |
| post | `what-we-paid-for-green-coffee-2025` | What we paid for green coffee in 2025 | `coffee-sacks.jpg` |  |
| item:cafes | `foundry-street` | Foundry Street Roastery Café | `cafe-wood.jpg` | 2 |
| item:cafes | `millrace` | Millrace Café | `cafe-window.jpg` | 2 |
| item:cafes | `juniper-hill` | Juniper Hill Café | `cafe-stools.jpg` | 1 |
| item:product-categories | `single-origin` | Single origins | `cherries-ripe.jpg` |  |
| item:product-categories | `blends` | Blends | `coffee-sacks.jpg` |  |
| item:product-categories | `decaf` | Decaf | `beans-bowl.jpg` |  |
| item:product-categories | `limited` | Limited releases | `beans-scoop.jpg` |  |
| item:product-categories | `brewing-gear` | Brewing gear | `french-press-row.jpg` |  |
| item:products | `guji-highlands` | Guji Highlands | `bag-guji-highlands.png` | 3 |
| item:products | `huila-los-arrayanes` | Huila Los Arrayanes | `bag-huila-los-arrayanes.png` | 2 |
| item:products | `nyeri-kiamuthi` | Nyeri Kiamuthi AA | `bag-nyeri-kiamuthi.png` | 1 |
| item:products | `cerrado-boa-vista` | Cerrado Boa Vista | `bag-cerrado-boa-vista.png` | 1 |
| item:products | `huehuetenango-flor-de-cumbre` | Huehuetenango Flor de Cumbre | `bag-huehuetenango-flor-de-cumbre.png` | 1 |
| item:products | `tarrazu-quebrada-alta` | Tarrazú Quebrada Alta Honey | `bag-tarrazu-quebrada-alta.png` | 1 |
| item:products | `kerinci-lembah-hijau` | Kerinci Lembah Hijau | `bag-kerinci-lembah-hijau.png` | 1 |
| item:products | `boquete-gesha` | Boquete Gesha (limited) | `bag-boquete-gesha.png` | 2 |
| item:products | `winter-hearth-blend` | Winter Hearth Blend | `bag-winter-hearth-blend.png` | 1 |
| item:products | `foundry-espresso` | Foundry Street Espresso | `bag-foundry-espresso.png` | 3 |
| item:products | `daybreak-blend` | Daybreak House Blend | `bag-daybreak-blend.png` | 1 |
| item:products | `lantern-decaf` | Lantern Decaf | `bag-lantern-decaf.png` | 1 |
| item:products | `ceramic-dripper` | Ceramic pour-over dripper | `dripper-scale.jpg` |  |
| item:products | `french-press` | Eight-cup French press | `french-press-table.jpg` |  |
| item:products | `stovetop-moka-pot` | Stovetop moka pot | `moka-gas-stove.jpg` |  |
| item:products | `precision-kettle` | Gooseneck pouring kettle | `pour-over-kettle.jpg` |  |

**Without a lead image:** `faq`

No two items of the same collection share a lead image.

Shared across kinds (a page or post that shows the item it is about):

- `pour-over-kettle.jpg`: landing-page/brew-guides, post/water-for-better-coffee, products/precision-kettle
- `cafe-wood.jpg`: landing-page/cafes, cafes/foundry-street
- `cold-brew-iced.jpg`: brew-guide/cold-brew, post/cold-brew-for-the-week
- `espresso-pour.jpg`: brew-guide/espresso-at-home, post/dial-in-espresso-at-home
- `french-press-row.jpg`: brew-guide/french-press, product-categories/brewing-gear
- `beans-closeup.jpg`: home/home, landing-page/shop
- `dripper-scale.jpg`: brew-guide/inverted-press, products/ceramic-dripper
- `moka-gas-stove.jpg`: brew-guide/stovetop-pot, products/stovetop-moka-pot
- `beans-scoop.jpg`: landing-page/subscriptions, post/decaf-done-properly, product-categories/limited
- `coffee-sacks.jpg`: landing-page/wholesale, post/what-we-paid-for-green-coffee-2025, product-categories/blends
- `cafe-stools.jpg`: post/before-we-open, cafes/juniper-hill
- `beans-bowl.jpg`: post/what-roast-level-really-means, product-categories/decaf

No image is over 1600 px or 350 KB, and no video, audio or download is over its budget.

### halcyon-hart

| Kind | Id | Title | Lead image | Gallery |
|---|---|---|---|---|
| page:landing-page | `about` | About | `press-silhouette.jpg` |  |
| page:landing-page | `booking` | Book a date | `package-wedding.jpg` |  |
| page:contact-page | `contact` | Contact | **none** |  |
| page:landing-page | `events` | Events | `poster-winter-glasshouse-session-2027.jpg` |  |
| page:landing-page | `faq` | FAQ | `press-decks.jpg` |  |
| page:home | `home` | Home | `hero-poster.jpg` |  |
| page:landing-page | `journal` | Journal | `gallery-ocean-room.jpg` |  |
| page:landing-page | `mixes` | Mixes | `cover-glass-hour.jpg` |  |
| page:landing-page | `packages` | Packages | `package-wedding.jpg` |  |
| page:landing-page | `press` | Press kit | `press-booth.jpg` |  |
| page:landing-page | `theme-nights` | Theme nights | `theme-disco.jpg` |  |
| page:landing-page | `work` | Recent work | `work-kiln-warehouse-night.jpg` |  |
| post | `first-dance-edits` | How (and why) to edit your first dance | `gallery-golden-hour.jpg` |  |
| post | `planning-music-for-a-launch` | Planning music for a product launch | `gallery-rooftop.jpg` |  |
| post | `whats-in-the-booth` | What is in the booth | `press-decks.jpg` |  |
| item:add-ons | `lighting` | Uplighting and dance-floor lights | `addon-lighting.jpg` |  |
| item:add-ons | `mc` | MC and announcements | `addon-mc.jpg` |  |
| item:add-ons | `live-sax` | Live saxophone | `addon-sax.jpg` |  |
| item:add-ons | `ceremony` | Ceremony sound | `addon-ceremony.jpg` |  |
| item:add-ons | `extra-hour` | Extra hour | `addon-extra-hour.jpg` |  |
| item:case-studies | `wrenfield-barn-wedding` | A barn wedding at Wrenfield | `work-wrenfield-barn-wedding.jpg` |  |
| item:case-studies | `ninth-pier-launch` | A rooftop launch on Ninth Pier | `work-ninth-pier-launch.jpg` |  |
| item:case-studies | `halyard-yacht-club` | Sunset at the Halyard Yacht Club | `work-halyard-yacht-club.jpg` |  |
| item:case-studies | `kiln-warehouse-night` | A warehouse night at Kiln Street | `work-kiln-warehouse-night.jpg` |  |
| item:events | `new-years-eve-glassmoor-2026` | New Year’s Eve at the Glassmoor Hotel | `poster-new-years-eve-glassmoor-2026.jpg` |  |
| item:events | `winter-glasshouse-session-2027` | Winter Glasshouse Session | `poster-winter-glasshouse-session-2027.jpg` |  |
| item:events | `yacht-rock-brunch-2027` | Yacht Rock Brunch | `poster-yacht-rock-brunch-2027.jpg` |  |
| item:events | `mirrorball-saturday-2027` | Mirrorball Saturday | `poster-mirrorball-saturday-2027.jpg` |  |
| item:events | `neon-cassette-night-2027` | Neon Cassette: 80s and 90s night | `poster-neon-cassette-night-2027.jpg` |  |
| item:events | `house-on-the-lawn-2027` | House on the Lawn | `poster-house-on-the-lawn-2027.jpg` |  |
| item:mixes | `glass-hour` | Glass Hour | `cover-glass-hour.jpg` |  |
| item:mixes | `mirrorball-sunday` | Mirrorball Sunday | `cover-mirrorball-sunday.jpg` |  |
| item:mixes | `low-tide` | Low Tide | `cover-low-tide.jpg` |  |
| item:mixes | `harbour-lights` | Harbour Lights | `cover-harbour-lights.jpg` |  |
| item:mixes | `neon-cassette` | Neon Cassette | `cover-neon-cassette.jpg` |  |
| item:mixes | `afterglow` | Afterglow | `cover-afterglow.jpg` |  |
| item:packages | `whole-day` | The Whole Day | `package-wedding.jpg` |  |
| item:packages | `brand-night` | Brand Night | `package-corporate.jpg` |  |
| item:packages | `house-party` | House Party | `package-private-party.jpg` |  |
| item:product-categories | `music-and-gifts` | Music and gifts | `gallery-golden-hour.jpg` |  |
| item:products | `sunset-sessions-vinyl` | Sunset Sessions on vinyl | `product-sunset-sessions-vinyl.jpg` |  |
| item:products | `night-voucher` | Gift a night voucher | `product-night-voucher.jpg` |  |
| item:theme-nights | `yacht-rock` | Yacht Rock | `theme-yacht-rock.jpg` |  |
| item:theme-nights | `disco` | Disco | `theme-disco.jpg` |  |
| item:theme-nights | `eighties-nineties` | 80s and 90s | `theme-eighties-nineties.jpg` |  |
| item:theme-nights | `house` | House | `theme-house.jpg` |  |

Every item has a lead image.

No two items of the same collection share a lead image.

Shared across kinds (a page or post that shows the item it is about):

- `package-wedding.jpg`: landing-page/booking, landing-page/packages, packages/whole-day
- `poster-winter-glasshouse-session-2027.jpg`: landing-page/events, events/winter-glasshouse-session-2027
- `press-decks.jpg`: landing-page/faq, post/whats-in-the-booth
- `cover-glass-hour.jpg`: landing-page/mixes, mixes/glass-hour
- `theme-disco.jpg`: landing-page/theme-nights, theme-nights/disco
- `work-kiln-warehouse-night.jpg`: landing-page/work, case-studies/kiln-warehouse-night
- `gallery-golden-hour.jpg`: post/first-dance-edits, product-categories/music-and-gifts

No image is over 1600 px or 350 KB, and no video, audio or download is over its budget.

### harbor-table

| Kind | Id | Title | Lead image | Gallery |
|---|---|---|---|---|
| page:contact-page | `contact` | Contact | **none** |  |
| page:landing-page | `events` | Events | `lobster-traps-dock.jpg` |  |
| page:landing-page | `faq` | FAQ | `steamed-clams.jpg` |  |
| page:landing-page | `gift-cards` | Gift cards | `blueberry-tart.jpg` |  |
| page:home | `home` | Home | `harbor-sunset.jpg` |  |
| page:landing-page | `menu` | Menu | `the-pass.jpg` |  |
| page:landing-page | `our-story` | Our story | `fishing-boats.jpg` |  |
| page:landing-page | `private-dining` | Private dining | `kitchen-line.jpg` |  |
| page:landing-page | `reservations` | Reservations | `wine-table.jpg` |  |
| page:landing-page | `suppliers` | Suppliers | `harvest-greens.jpg` |  |
| page:landing-page | `team` | Team | `the-pass.jpg` |  |
| post | `a-friday-night-at-the-pass` | A Friday night at the pass | `the-pass.jpg` |  |
| post | `clambake-tickets-on-sale` | Clambake tickets go on sale January 15 | `lobster-traps-stack.jpg` |  |
| post | `first-asparagus` | The first asparagus, and the spring menu | `asparagus-salad.jpg` |  |
| post | `lemon-meringue-pie` | Our lemon meringue pie, step by step | `lemon-meringue-pie.jpg` |  |
| post | `meet-gannet-ledge-oysters` | Three years in a bag: meet Gannet Ledge Oyster Co. | `oyster-farm.jpg` |  |
| post | `pell-point-lobster-co-op` | Eighteen families and a wharf: the Pell Point Lobster Co-op | `lobster-traps-dock.jpg` |  |
| post | `scallop-season-is-open` | Scallop season is open | `seared-scallops.jpg` |  |
| post | `steamed-clams-at-home` | How to steam clams at home | `steamed-clams.jpg` |  |
| post | `the-starter-is-older-than-the-restaurant` | The starter is older than the restaurant | `sourdough-loaf.jpg` |  |
| post | `the-winter-dessert-menu` | The winter dessert menu | `chocolate-cake.jpg` |  |
| post | `tomato-summer-at-hollis-brook` | Tomato summer at Hollis Brook Farm | `heirloom-tomatoes.jpg` |  |
| post | `zero-proof-at-the-bar` | What we pour when you're not drinking | `red-cocktail.jpg` |  |
| item:chefs | `nadia-corvell` | Nadia Corvell | `avatar-nadia-corvell.png` |  |
| item:chefs | `tomas-abreu` | Tomas Abreu | `avatar-tomas-abreu.png` |  |
| item:chefs | `kiri-matsuda` | Kiri Matsuda | `avatar-kiri-matsuda.png` |  |
| item:chefs | `wren-haldane` | Wren Haldane | `avatar-wren-haldane.png` |  |
| item:chefs | `owen-pell` | Owen Pell | `avatar-owen-pell.png` |  |
| item:dishes | `gannet-ledge-oysters` | Gannet Ledge oysters | `oysters-on-ice.jpg` |  |
| item:dishes | `scallop-crudo` | Day-boat scallop crudo | `scallop-crudo.jpg` |  |
| item:dishes | `harbor-platter` | Harbor platter | `seafood-on-ice.jpg` |  |
| item:dishes | `bluefish-pate` | Smoked bluefish pâté | `smoked-fish-pate.jpg` |  |
| item:dishes | `house-sourdough` | House sourdough | `sourdough-loaf.jpg` |  |
| item:dishes | `squash-soup` | Roasted squash soup | `squash-soup.jpg` |  |
| item:dishes | `steamed-clams` | Steamed littlenecks | `steamed-clams.jpg` |  |
| item:dishes | `tamsin-bay-mussels` | Tamsin Bay mussels | `steamed-mussels.jpg` |  |
| item:dishes | `chicories-pear-walnut` | Chicories, pear and walnut | `pear-endive-salad.jpg` |  |
| item:dishes | `crab-toast` | Jonah crab toast | `grilled-toasts.jpg` |  |
| item:dishes | `asparagus-salad` | Shaved asparagus salad | `asparagus-salad.jpg` |  |
| item:dishes | `heirloom-tomatoes` | Heirloom tomatoes | `heirloom-tomatoes.jpg` |  |
| item:dishes | `grilled-sardines` | Grilled sardines | `grilled-sardines.jpg` |  |
| item:dishes | `seared-halibut` | Seared halibut | `seared-halibut.jpg` |  |
| item:dishes | `seared-scallops` | Seared sea scallops | `seared-scallops.jpg` |  |
| item:dishes | `ghee-poached-lobster` | Ghee-poached lobster | `lobster-tail-dinner.jpg` |  |
| item:dishes | `grilled-salmon` | Grilled salmon | `grilled-salmon.jpg` |  |
| item:dishes | `hake-and-chips` | Hake and chips | `fish-and-chips.jpg` |  |
| item:dishes | `shellfish-linguine` | Shellfish linguine | `seafood-linguine.jpg` |  |
| item:dishes | `mushroom-pappardelle` | Mushroom pappardelle | `mushroom-pappardelle.jpg` |  |
| item:dishes | `market-vegetable-plate` | Market vegetable plate | `market-vegetables.jpg` |  |
| item:dishes | `lemon-meringue-pie` | Lemon meringue pie | `lemon-meringue-pie.jpg` |  |
| item:dishes | `dark-chocolate-cake` | Dark chocolate cake | `chocolate-cake.jpg` |  |
| item:dishes | `wild-blueberry-tart` | Wild blueberry tart | `blueberry-tart.jpg` |  |
| item:dishes | `sorbet-trio` | Sorbet trio | `sorbet-glass.jpg` |  |
| item:dishes | `asparagus-fried-egg` | Asparagus and a fried egg | `asparagus-egg.jpg` |  |
| item:dishes | `crab-cake-benedict` | Crab cake benedict | `crab-cakes-benedict.jpg` |  |
| item:dishes | `smoked-fish-hash` | Smoked fish hash | `skillet-hash.jpg` |  |
| item:dishes | `fog-bell` | Fog Bell | `gin-cocktail.jpg` |  |
| item:dishes | `low-tide` | Low Tide (zero proof) | `red-cocktail.jpg` |  |
| item:events | `fall-harvest-supper-2026` | Fall harvest supper with Hollis Brook Farm | `poster-fall-harvest-supper-2026.png` | 3 |
| item:events | `oyster-shucking-class-november-2026` | Oyster shucking class | `poster-oyster-shucking-class-november-2026.png` | 2 |
| item:events | `new-years-eve-2026` | New Year's Eve tasting menu | `poster-new-years-eve-2026.png` | 3 |
| item:events | `scallop-season-dinner-2027` | Scallop season dinner | `poster-scallop-season-dinner-2027.png` | 2 |
| item:events | `sourdough-class-2027` | Sourdough at home, with Owen Pell | `poster-sourdough-class-2027.png` | 2 |
| item:events | `cool-climate-wine-dinner-2027` | Cool-climate whites: a wine dinner | `poster-cool-climate-wine-dinner-2027.png` | 3 |
| item:events | `oyster-and-cider-day-2027` | Oysters and cider on the wharf | `poster-oyster-and-cider-day-2027.png` | 3 |
| item:events | `first-asparagus-supper-2027` | First asparagus supper | `poster-first-asparagus-supper-2027.png` | 3 |
| item:events | `solstice-clambake-2027` | Summer solstice clambake | `poster-solstice-clambake-2027.png` | 3 |
| item:menu-sections | `raw-bar` | Raw bar | `menu-raw-bar.png` |  |
| item:menu-sections | `small-plates` | Small plates | `menu-small-plates.png` |  |
| item:menu-sections | `mains` | Mains | `menu-mains.png` |  |
| item:menu-sections | `desserts` | Desserts | `menu-desserts.png` |  |
| item:menu-sections | `brunch` | Sunday brunch | `menu-brunch.png` |  |
| item:menu-sections | `bar` | Bar | `menu-bar.png` |  |
| item:product-categories | `gift-cards` | Gift cards | `menu-card.png` |  |
| item:product-categories | `books` | Books | `kitchen-line.jpg` |  |
| item:products | `gift-card` | Harbor Table gift card | `harbor-sunset.jpg` |  |
| item:products | `salt-and-tide-cookbook` | Salt & Tide, the Harbor Table cookbook | `plating-hands.jpg` |  |
| item:suppliers | `gannet-ledge-oysters` | Gannet Ledge Oyster Co. | `oyster-farm.jpg` |  |
| item:suppliers | `margaret-rose` | F/V Margaret Rose | `fishing-boats.jpg` |  |
| item:suppliers | `hollis-brook-farm` | Hollis Brook Farm | `harvest-greens.jpg` |  |
| item:suppliers | `saltmeadow-growers` | Saltmeadow Growers | `harvest-turnips.jpg` |  |
| item:suppliers | `pell-point-lobster` | Pell Point Lobster Co-op | `lobster-traps-dock.jpg` |  |

Every item has a lead image.

No two items of the same collection share a lead image.

Shared across kinds (a page or post that shows the item it is about):

- `lobster-traps-dock.jpg`: landing-page/events, post/pell-point-lobster-co-op, suppliers/pell-point-lobster
- `steamed-clams.jpg`: landing-page/faq, post/steamed-clams-at-home, dishes/steamed-clams
- `blueberry-tart.jpg`: landing-page/gift-cards, dishes/wild-blueberry-tart
- `harbor-sunset.jpg`: home/home, products/gift-card
- `the-pass.jpg`: landing-page/menu, landing-page/team, post/a-friday-night-at-the-pass
- `fishing-boats.jpg`: landing-page/our-story, suppliers/margaret-rose
- `kitchen-line.jpg`: landing-page/private-dining, product-categories/books
- `harvest-greens.jpg`: landing-page/suppliers, suppliers/hollis-brook-farm
- `asparagus-salad.jpg`: post/first-asparagus, dishes/asparagus-salad
- `lemon-meringue-pie.jpg`: post/lemon-meringue-pie, dishes/lemon-meringue-pie
- `oyster-farm.jpg`: post/meet-gannet-ledge-oysters, suppliers/gannet-ledge-oysters
- `seared-scallops.jpg`: post/scallop-season-is-open, dishes/seared-scallops
- `sourdough-loaf.jpg`: post/the-starter-is-older-than-the-restaurant, dishes/house-sourdough
- `chocolate-cake.jpg`: post/the-winter-dessert-menu, dishes/dark-chocolate-cake
- `heirloom-tomatoes.jpg`: post/tomato-summer-at-hollis-brook, dishes/heirloom-tomatoes
- `red-cocktail.jpg`: post/zero-proof-at-the-bar, dishes/low-tide

No image is over 1600 px or 350 KB, and no video, audio or download is over its budget.

### loomwork-site

| Kind | Id | Title | Lead image | Gallery |
|---|---|---|---|---|
| page:quick-start | `aspnetcore` | Start with ASP.NET Core | **none** |  |
| page:quick-start | `astro` | Start with Astro | **none** |  |
| page:landing-page | `blog` | Blog | **none** |  |
| page:landing-page | `community` | Community and contributing | **none** |  |
| page:contact-page | `contact` | Contact | **none** |  |
| page:landing-page | `demos` | Live demos | **none** |  |
| page:landing-page | `features` | Features | `diagram-architecture-light.webp` |  |
| page:home | `home` | Weave your content. Ship it anywhere. | `hero-light.webp` |  |
| page:quick-start | `nextjs` | Start with Next.js | **none** |  |
| page:quick-start | `nuxt` | Start with Nuxt | **none** |  |
| page:landing-page | `pricing` | Pricing | `feature-open-source-light.webp` |  |
| page:landing-page | `roadmap` | Roadmap | **none** |  |
| page:landing-page | `samples` | Sample content | **none** |  |
| page:landing-page | `starters` | Starter sites | `feature-starters-light.webp` |  |
| page:quick-start | `sveltekit` | Start with SvelteKit | **none** |  |
| post | `introducing-loomwork` | Introducing Loomwork: a headless CMS you can run anywhere | `hero-light.webp` |  |
| post | `live-demos-one-cms` | Seven live demos, one CMS | `how-step-4-deliver-light.webp` |  |
| post | `this-site-runs-on-loomwork` | This site runs on Loomwork | `diagram-architecture-light.webp` |  |
| item:demos | `coffee` | Ember & Oak Coffee | `demo-coffee.jpg` |  |
| item:demos | `travel` | Wayfarer Journal | `demo-travel.png` |  |
| item:demos | `restaurant` | Harbor Table | `demo-restaurant.png` |  |
| item:demos | `saas` | Relay | `demo-saas.png` |  |
| item:demos | `agency` | Northlight Studio | `demo-agency.png` |  |
| item:demos | `dj` | Halcyon Hart | `demo-dj.png` |  |
| item:demos | `launch` | Volta One | `demo-launch.png` |  |
| item:features | `content-modeling` | Content modeling | `feature-content-modeling-light.webp` |  |
| item:features | `delivery-api` | Delivery API and clients | `diagram-architecture-light.webp` |  |
| item:features | `environments` | Tenants and environments | `feature-environments-light.webp` |  |
| item:features | `api-keys` | API keys and rotation | `admin-api-keys-light.jpg` |  |
| item:features | `admin-ui` | Admin UI | `admin-dashboard-light.jpg` |  |
| item:features | `seo` | SEO, sharing, structured data and AEO | `feature-seo-aeo-light.webp` |  |
| item:features | `forms` | Forms and submissions | `diagram-forms-pipeline-light.webp` |  |
| item:features | `commerce` | Commerce | `demo-coffee.jpg` |  |
| item:features | `ai-agents` | AI agents and MCP | `feature-mcp-agents-light.webp` |  |
| item:features | `media` | Media and storage | `admin-media-light.jpg` |  |
| item:features | `publishing` | Versions, scheduling, previews and webhooks | `admin-page-editor-light.jpg` |  |
| item:features | `transfer` | Export, backup and restore | `feature-export-backup-light.webp` |  |
| item:features | `operations` | Operations | `admin-backups-light.jpg` |  |
| item:features | `open-source` | Open source, AGPL-3.0 | `feature-open-source-light.webp` |  |
| item:features | `starters` | Starters for five frameworks | `feature-starters-light.webp` |  |
| item:frameworks | `nextjs` | Next.js | `framework-next-js-light.webp` |  |
| item:frameworks | `astro` | Astro | `framework-astro-light.webp` |  |
| item:frameworks | `nuxt` | Nuxt | `framework-nuxt-light.webp` |  |
| item:frameworks | `sveltekit` | SvelteKit | `framework-sveltekit-light.webp` |  |
| item:frameworks | `aspnetcore` | ASP.NET Core | `framework-asp-net-core-light.webp` |  |

**Without a lead image:** `aspnetcore`, `astro`, `blog`, `community`, `demos`, `nextjs`, `nuxt`, `roadmap`, `samples`, `sveltekit`

No two items of the same collection share a lead image.

Shared across kinds (a page or post that shows the item it is about):

- `diagram-architecture-light.webp`: landing-page/features, post/this-site-runs-on-loomwork, features/delivery-api
- `hero-light.webp`: home/home, post/introducing-loomwork
- `feature-open-source-light.webp`: landing-page/pricing, features/open-source
- `feature-starters-light.webp`: landing-page/starters, features/starters
- `demo-coffee.jpg`: demos/coffee, features/commerce

**File issues:**

- `framework-asp-net-core-dark.webp`: small (480×160)
- `framework-asp-net-core-light.webp`: small (480×160)
- `framework-astro-dark.webp`: small (480×160)
- `framework-astro-light.webp`: small (480×160)
- `framework-next-js-dark.webp`: small (480×160)
- `framework-next-js-light.webp`: small (480×160)
- `framework-nuxt-dark.webp`: small (480×160)
- `framework-nuxt-light.webp`: small (480×160)
- `framework-sveltekit-dark.webp`: small (480×160)
- `framework-sveltekit-light.webp`: small (480×160)

### northlight-studio

| Kind | Id | Title | Lead image | Gallery |
|---|---|---|---|---|
| page:landing-page | `about` | About | `wood-type.jpg` |  |
| page:case-study | `alder-bay-transit-map` | Redrawing a city’s transit map around frequency | `station-canopy.jpg` | 4 |
| page:case-study | `brightwater-donation-flow` | A donation flow that halved drop-off | `brightwater-poster.png` | 4 |
| page:landing-page | `careers` | Careers | `markers-and-notes.jpg` |  |
| page:case-study | `common-acre-packaging` | A packaging system for 340 own-label products | `carrots-crate.jpg` | 5 |
| page:contact-page | `contact` | Contact | **none** |  |
| page:landing-page | `faq` | FAQ | `checklist-notebook.jpg` |  |
| page:case-study | `fenwick-mutual-rebrand` | A rebrand that kept the regulars | `glass-facade.jpg` | 4 |
| page:home | `home` | Home | `studio-desk-window.jpg` |  |
| page:landing-page | `journal` | Journal | `type-case-drawers.jpg` |  |
| page:case-study | `kestrel-trail-app` | A trail app that works with one bar of signal | `ridge-above-clouds.jpg` | 4 |
| page:case-study | `ostra-clayworks-shop` | An online shop as calm as the studio it sells for | `pottery-shaping.jpg` | 4 |
| page:case-study | `quarrylane-design-system` | A design system four product teams adopted | `server-racks.jpg` | 4 |
| page:case-study | `saltmarsh-museum-wayfinding` | Wayfinding and a website for a museum people got lost in | `gallery-white-hall.jpg` | 6 |
| page:landing-page | `services` | Services | `logo-sketchbook.jpg` |  |
| page:landing-page | `work` | Work | `alder-transit-map.png` |  |
| post | `a-transit-map-is-an-argument` | A transit map is an argument | `alder-transit-map.png` |  |
| post | `color-that-survives-the-real-world` | Color that survives the real world | `swatch-fan.jpg` |  |
| post | `design-systems-are-adopted-not-delivered` | Design systems are adopted, not delivered | `quarrylane-components.png` |  |
| post | `how-we-run-a-brand-workshop` | How we run a brand workshop | `sticky-notes.jpg` |  |
| post | `naming-is-a-shortlist-problem` | Naming is a shortlist problem | `type-case-drawers.jpg` |  |
| post | `ten-years-twelve-people` | Ten years, twelve people, one long table | `studio-desk-window.jpg` |  |
| post | `the-first-two-weeks` | What happens in the first two weeks of a project | `desk-notebook-pen.jpg` |  |
| post | `twelve-people-and-a-donation-form` | Twelve people and a donation form | `brightwater-flow.png` |  |
| post | `wayfinding-at-walking-pace` | Designing wayfinding you can read at walking pace | `saltmarsh-signs.png` |  |
| post | `what-2026-taught-us` | What 2026 taught us | `pottery-wheel.jpg` |  |
| post | `why-we-price-by-phase` | Why we price by phase, not by the hour | `checklist-notebook.jpg` |  |
| post | `write-the-words-first` | Write the words before the layout | `journal-overhead.jpg` |  |
| item:product-categories | `art-prints` | Art prints | `gallery-white-hall.jpg` |  |
| item:products | `brightwater-flow-print` | Brightwater flow print | `brightwater-poster.png` |  |
| item:products | `alder-transit-map-print` | Alder Bay transit map print | `alder-transit-map.png` |  |
| item:products | `color-study-print` | Colour study no. 4 | `swatch-deck-rainbow.jpg` |  |
| item:products | `wood-type-print` | Wood type print | `wood-type.jpg` |  |
| item:services | `brand-strategy` | Brand strategy and naming | `sticky-notes.jpg` |  |
| item:services | `visual-identity` | Visual identity systems | `swatch-deck-rainbow.jpg` |  |
| item:services | `websites` | Websites and content design | `floor-plan-review.jpg` |  |
| item:services | `product-design` | Product and app design | `markers-and-notes.jpg` |  |
| item:services | `design-systems` | Design systems | `color-chart-loupe.jpg` |  |
| item:services | `packaging-and-wayfinding` | Packaging, print and wayfinding | `type-case-drawers.jpg` |  |
| item:team | `ada-rennick` | Ada Rennick | `avatar-ada-rennick.png` |  |
| item:team | `jonah-feld` | Jonah Feld | `avatar-jonah-feld.png` |  |
| item:team | `priya-sandoval` | Priya Sandoval | `avatar-priya-sandoval.png` |  |
| item:team | `sunniva-hale` | Sunniva Hale | `avatar-sunniva-hale.png` |  |
| item:team | `wes-okafor` | Wes Okafor | `avatar-wes-okafor.png` |  |
| item:team | `hana-morrow` | Hana Morrow | `avatar-hana-morrow.png` |  |
| item:team | `leo-brandt` | Leo Brandt | `avatar-leo-brandt.png` |  |
| item:team | `dmitri-vale` | Dmitri Vale | `avatar-dmitri-vale.png` |  |
| item:team | `rosa-ibarra` | Rosa Ibarra | `avatar-rosa-ibarra.png` |  |
| item:team | `kit-navarro` | Kit Navarro | `avatar-kit-navarro.png` |  |

Every item has a lead image.

No two items of the same collection share a lead image.

Shared across kinds (a page or post that shows the item it is about):

- `wood-type.jpg`: landing-page/about, products/wood-type-print
- `brightwater-poster.png`: case-study/brightwater-donation-flow, products/brightwater-flow-print
- `markers-and-notes.jpg`: landing-page/careers, services/product-design
- `checklist-notebook.jpg`: landing-page/faq, post/why-we-price-by-phase
- `studio-desk-window.jpg`: home/home, post/ten-years-twelve-people
- `type-case-drawers.jpg`: landing-page/journal, post/naming-is-a-shortlist-problem, services/packaging-and-wayfinding
- `gallery-white-hall.jpg`: case-study/saltmarsh-museum-wayfinding, product-categories/art-prints
- `alder-transit-map.png`: landing-page/work, post/a-transit-map-is-an-argument, products/alder-transit-map-print
- `sticky-notes.jpg`: post/how-we-run-a-brand-workshop, services/brand-strategy
- `swatch-deck-rainbow.jpg`: products/color-study-print, services/visual-identity

No image is over 1600 px or 350 KB, and no video, audio or download is over its budget.

### relay

| Kind | Id | Title | Lead image | Gallery |
|---|---|---|---|---|
| page:landing-page | `about` | About | `cafe-counter.jpg` |  |
| page:contact-page | `book-a-demo` | Book a demo | **none** |  |
| page:landing-page | `changelog` | Changelog | **none** |  |
| page:landing-page | `compare` | Compare | `notebook-coffee.jpg` |  |
| page:guide | `configure-shift-swaps-and-approvals` | Configure shift swaps and approvals | `mock-swap.png` |  |
| page:guide | `connect-calendar-feeds` | Connect calendar feeds | `wall-clocks.jpg` |  |
| page:contact-page | `contact` | Contact | **none** |  |
| page:landing-page | `customers` | Customers | `kitchen-open.jpg` |  |
| page:guide | `export-hours-to-payroll` | Export hours to payroll | `mock-timesheets.png` |  |
| page:landing-page | `faq` | FAQ | **none** |  |
| page:landing-page | `features` | Features | `mock-schedule.png` |  |
| page:landing-page | `guides` | Guides | `planning-desk.jpg` |  |
| page:home | `home` | Home | `mock-schedule.png` |  |
| page:guide | `invite-your-team` | Invite your team | `mock-mobile.png` |  |
| page:landing-page | `pricing` | Pricing | **none** |  |
| page:landing-page | `security` | Security | `warehouse-floor.jpg` |  |
| page:guide | `set-availability-and-time-off-rules` | Set availability and time-off rules | `mock-availability.png` |  |
| page:guide | `set-up-your-first-schedule` | Set up your first schedule | `mock-schedule.png` |  |
| post | `copper-kettle-kitchens-uncovered-shifts` | Copper Kettle Kitchens: 41% fewer short-staffed shifts across six sites | `kitchen-line.jpg` |  |
| post | `fair-weekend-rotation` | How to build a weekend rotation your team thinks is fair | `cafe-counter.jpg` |  |
| post | `juniper-and-lane-two-weeks-ahead` | Juniper & Lane: posting schedules two weeks ahead in nine small stores | `retail-floor.jpg` |  |
| post | `larkspur-family-clinics-schedule-time` | How Larkspur Family Clinics cut scheduling from six hours to 50 minutes | `clinic-hallway.jpg` |  |
| post | `northgate-fulfillment-peak-season` | Northgate Fulfillment: a calmer peak season with 23% less overtime | `warehouse-aisle.jpg` |  |
| post | `open-shifts-now-take-offers` | Open shifts now take offers | `mock-open-shifts.png` |  |
| post | `payroll-export-without-the-spreadsheet` | Payroll export, without the spreadsheet in the middle | `mock-timesheets.png` |  |
| post | `reduce-no-shows` | Five ways to cut no-shows without adding rules | `hospital-corridor.jpg` |  |
| post | `relay-2026-year-in-review` | Relay in 2026: the year in review | `mock-locations.png` |  |
| post | `the-case-for-two-weeks-notice` | The case for two weeks' notice | `wall-clocks.jpg` |  |
| post | `whats-next-for-relay-in-2027` | What's next for Relay in 2027 | `planning-desk.jpg` |  |
| post | `why-auto-fill-explains-itself` | Why auto-fill explains itself | `mock-auto-fill.png` |  |
| item:changelog | `schedule-templates-and-rotations` | Schedule templates and rotating patterns | `mock-schedule.png` |  |
| item:changelog | `overtime-split-shifts-fix` | Overtime totals for shifts that cross midnight | `mock-overtime.png` |  |
| item:changelog | `time-off-coverage-check` | Coverage check on every time-off request | `mock-time-off.png` |  |
| item:changelog | `user-provisioning` | User provisioning with SCIM | `mock-provisioning.png` |  |
| item:changelog | `locations-overview` | Locations overview | `mock-locations.png` |  |
| item:changelog | `offline-mobile-app` | The mobile app works offline | `mock-mobile.png` |  |
| item:changelog | `payroll-column-mapping` | Payroll export with column mapping | `mock-timesheets.png` |  |
| item:changelog | `availability-lock-window` | Availability lock window | `mock-availability.png` |  |
| item:changelog | `swap-checks-explained` | Swap requests explain their checks | `mock-swap.png` |  |
| item:changelog | `calendar-feed-daylight-saving-fix` | Calendar feed times around daylight saving changes | `mock-daylight-saving.png` |  |
| item:changelog | `labor-budgets` | Labor budgets per location | `mock-labor-report.png` |  |
| item:changelog | `faster-auto-fill` | Faster, fairer auto-fill | `mock-auto-fill.png` |  |
| item:changelog | `open-shift-offers` | Open shifts with offers | `mock-open-shifts.png` |  |
| item:customers | `larkspur-family-clinics` | Larkspur Family Clinics | `logo-larkspur-family-clinics.png` |  |
| item:customers | `copper-kettle-kitchens` | Copper Kettle Kitchens | `logo-copper-kettle-kitchens.png` |  |
| item:customers | `northgate-fulfillment` | Northgate Fulfillment | `logo-northgate-fulfillment.png` |  |
| item:customers | `juniper-and-lane` | Juniper & Lane | `logo-juniper-and-lane.png` |  |
| item:customers | `brightwater-senior-living` | Brightwater Senior Living | `logo-brightwater-senior-living.png` |  |
| item:customers | `saltmarsh-aquatic-center` | Saltmarsh Aquatic Center | `logo-saltmarsh-aquatic-center.png` |  |
| item:features | `schedule-builder` | Schedule builder | `mock-schedule.png` |  |
| item:features | `shift-swaps` | Shift swaps and open shifts | `mock-swap.png` |  |
| item:features | `availability` | Availability | `mock-availability.png` |  |
| item:features | `time-off` | Time off | `mock-time-off.png` |  |
| item:features | `mobile-app` | Mobile app | `mock-mobile.png` |  |
| item:features | `labor-costs` | Labor costs and budgets | `mock-labor-report.png` |  |
| item:features | `timesheets` | Timesheets and payroll export | `mock-timesheets.png` |  |
| item:features | `calendar-feeds` | Calendar feeds | `mock-calendar-feeds.png` |  |
| item:features | `multi-location` | Multiple locations | `mock-locations.png` |  |
| item:features | `permissions-and-sso` | Permissions and single sign-on | `mock-permissions.png` |  |
| item:product-categories | `add-ons` | Add-on packs | `planning-desk.jpg` |  |
| item:products | `sms-credits` | SMS reminder credits | `mock-mobile.png` |  |
| item:products | `onboarding-session` | Guided onboarding session | `mock-provisioning.png` |  |
| item:products | `extra-locations-pack` | Extra locations pack | `mock-locations.png` |  |

**Without a lead image:** `changelog`, `faq`, `pricing`

No two items of the same collection share a lead image.

Shared across kinds (a page or post that shows the item it is about):

- `cafe-counter.jpg`: landing-page/about, post/fair-weekend-rotation
- `mock-swap.png`: guide/configure-shift-swaps-and-approvals, changelog/swap-checks-explained, features/shift-swaps
- `wall-clocks.jpg`: guide/connect-calendar-feeds, post/the-case-for-two-weeks-notice
- `mock-timesheets.png`: guide/export-hours-to-payroll, post/payroll-export-without-the-spreadsheet, changelog/payroll-column-mapping, features/timesheets
- `mock-schedule.png`: landing-page/features, home/home, guide/set-up-your-first-schedule, changelog/schedule-templates-and-rotations, features/schedule-builder
- `planning-desk.jpg`: landing-page/guides, post/whats-next-for-relay-in-2027, product-categories/add-ons
- `mock-mobile.png`: guide/invite-your-team, changelog/offline-mobile-app, features/mobile-app, products/sms-credits
- `mock-availability.png`: guide/set-availability-and-time-off-rules, changelog/availability-lock-window, features/availability
- `mock-open-shifts.png`: post/open-shifts-now-take-offers, changelog/open-shift-offers
- `mock-locations.png`: post/relay-2026-year-in-review, changelog/locations-overview, features/multi-location, products/extra-locations-pack
- `mock-auto-fill.png`: post/why-auto-fill-explains-itself, changelog/faster-auto-fill
- `mock-time-off.png`: changelog/time-off-coverage-check, features/time-off
- `mock-provisioning.png`: changelog/user-provisioning, products/onboarding-session
- `mock-labor-report.png`: changelog/labor-budgets, features/labor-costs

No image is over 1600 px or 350 KB, and no video, audio or download is over its budget.

### volta

| Kind | Id | Title | Lead image | Gallery |
|---|---|---|---|---|
| page:landing-page | `colours` | Colourways | `hero-bike-graphite.webp` |  |
| page:contact-page | `contact` | Contact | **none** |  |
| page:landing-page | `design` | The design story | `story-sketch.webp` |  |
| page:landing-page | `faq` | FAQ | **none** |  |
| page:landing-page | `gallery` | Gallery | `hero-bike-glacier.webp` |  |
| page:home | `home` | Volta One | `hero-bike-ember.webp` |  |
| page:landing-page | `newsletter` | Newsletter | `skyline-silhouette.jpg` |  |
| page:landing-page | `pre-order` | Pre-order | `hero-bike-moss.webp` |  |
| page:landing-page | `specs` | Specifications | `colour-graphite.webp` |  |
| page:landing-page | `test-rides` | Test rides | `night-bridge.jpg` |  |
| post | `a-winter-on-the-coast-road` | A winter on the coast road | `coast-road.jpg` |  |
| post | `pre-orders-are-open` | Pre-orders are open | `night-street.jpg` |  |
| post | `why-we-chose-a-belt` | Why we chose a belt (and what it cost us) | `hills-road.jpg` |  |
| item:colourways | `ember` | Ember | `colour-ember.webp` |  |
| item:colourways | `graphite` | Graphite | `colour-graphite.webp` |  |
| item:colourways | `glacier` | Glacier | `colour-glacier.webp` |  |
| item:colourways | `moss` | Moss | `colour-moss.webp` |  |
| item:features | `mid-drive-motor` | Mid-drive motor | `detail-motor.webp` |  |
| item:features | `removable-battery` | Removable battery | `detail-battery.webp` |  |
| item:features | `belt-drive` | Belt drive | `detail-belt.webp` |  |
| item:features | `integrated-lights` | Integrated lights | `detail-light.webp` |  |
| item:features | `ride-display` | Ride display | `detail-cockpit.webp` |  |
| item:features | `adaptive-assist` | Adaptive assist | `assist-curve.png` |  |
| item:product-categories | `pre-order` | Pre-order | `hero-bike-ember.webp` |  |
| item:product-categories | `accessories` | Accessories | `acc-pannier.png` |  |
| item:products | `volta-one-deposit` | Volta One pre-order deposit | `colour-ember.webp` |  |
| item:products | `commuter-pannier` | Commuter pannier | `acc-pannier.png` |  |
| item:products | `folding-u-lock` | U-lock with frame mount | `acc-lock.png` |  |
| item:products | `fast-charger` | Spare fast charger | `acc-charger.png` |  |
| item:products | `rear-rack` | Rear rack | `acc-rack.png` |  |
| item:specs | `motor-and-assist` | Motor and assist | `detail-motor.webp` |  |
| item:specs | `battery-and-range` | Battery and range | `range-map.png` |  |
| item:specs | `frame-and-fit` | Frame and fit | `detail-frame.webp` |  |
| item:specs | `drivetrain-and-brakes` | Drivetrain and brakes | `detail-wheel.webp` |  |
| item:specs | `lights-and-electronics` | Lights and electronics | `detail-light.webp` |  |
| item:story-moments | `a-line-on-a-delivery-note` | A line on a delivery note | `story-sketch.webp` |  |
| item:story-moments | `the-blueprint` | The blueprint | `story-blueprint.webp` |  |
| item:story-moments | `prototype-three` | Prototype three | `story-prototype.webp` |  |
| item:story-moments | `winter-on-the-coast-road` | Winter on the coast road | `coast-road.jpg` |  |
| item:story-moments | `the-city-fleet` | The city fleet | `city-avenue.jpg` |  |
| item:story-moments | `launch-night` | Launch night | `city-dusk.jpg` |  |

**Without a lead image:** `faq`

No two items of the same collection share a lead image.

Shared across kinds (a page or post that shows the item it is about):

- `story-sketch.webp`: landing-page/design, story-moments/a-line-on-a-delivery-note
- `hero-bike-ember.webp`: home/home, product-categories/pre-order
- `colour-graphite.webp`: landing-page/specs, colourways/graphite
- `coast-road.jpg`: post/a-winter-on-the-coast-road, story-moments/winter-on-the-coast-road
- `colour-ember.webp`: colourways/ember, products/volta-one-deposit
- `detail-motor.webp`: features/mid-drive-motor, specs/motor-and-assist
- `detail-light.webp`: features/integrated-lights, specs/lights-and-electronics
- `acc-pannier.png`: product-categories/accessories, products/commuter-pannier

No image is over 1600 px or 350 KB, and no video, audio or download is over its budget.

### wayfarer-journal

| Kind | Id | Title | Lead image | Gallery |
|---|---|---|---|---|
| page:landing-page | `about` | About | `skye-cuillin.jpg` |  |
| page:contact-page | `contact` | Contact | **none** |  |
| page:landing-page | `destinations` | Destinations | `patagonia-reflection.jpg` |  |
| page:itinerary | `dolomites-alta-via-1` | Six days on the Alta Via 1 | `dolomites-trail.jpg` | 4 |
| page:landing-page | `faq` | FAQ | `svalbard-sky.jpg` |  |
| page:itinerary | `fiordland-and-the-deep-south` | Fiordland and the deep south | `fiordland-mitre-peak.jpg` | 3 |
| page:home | `home` | Home | `lofoten-fjord.jpg` |  |
| page:landing-page | `itineraries` | Itineraries | `dolomites-trail.jpg` |  |
| page:itinerary | `kyoto-koyasan-kumano-kodo` | Kyoto, Kōya-san and the Kumano Kodo | `kyoto-torii.jpg` | 3 |
| page:itinerary | `lofoten-by-road-and-ferry` | Lofoten by road and ferry | `lofoten-reine.jpg` | 3 |
| page:itinerary | `marrakech-to-the-high-atlas` | Marrakech to the High Atlas | `atlas-toubkal.jpg` | 6 |
| page:landing-page | `newsletter` | Newsletter | `morocco-mint-tea.jpg` |  |
| page:itinerary | `patagonia-w-trek` | The W trek and the southern ice | `patagonia-reflection.jpg` | 4 |
| page:landing-page | `write-for-us` | Write for us | `map-compass.jpg` |  |
| post | `a-week-of-weather-on-skye` | A week of weather on Skye | `skye-storr.jpg` |  |
| post | `fiordland-in-the-rain` | Fiordland in the rain | `fiordland-waterfall.jpg` |  |
| post | `how-to-pack-for-a-month-in-one-bag` | How to pack for a month in one bag | `map-compass.jpg` |  |
| post | `hut-to-hut-in-the-dolomites` | Hut to hut in the Dolomites | `dolomites-meadow.jpg` |  |
| post | `kyoto-before-eight` | Kyoto before eight | `kyoto-torii.jpg` |  |
| post | `night-trains-a-beginners-guide` | Night trains: a beginner's guide | `rail-viaduct.jpg` |  |
| post | `porto-in-the-rain` | Porto in the rain | `porto-ribeira.jpg` |  |
| post | `six-markets-in-oaxaca` | Six markets in Oaxaca | `oaxaca-altar.jpg` |  |
| post | `tasmania-from-cradle-to-coast` | Tasmania, from Cradle to coast | `tasmania-cradle.jpg` |  |
| post | `the-namib-at-first-light` | The Namib at first light | `namib-dunes-trees.jpg` |  |
| post | `the-night-ferry-to-lofoten` | The night ferry to Lofoten | `lofoten-reine.jpg` |  |
| post | `three-days-in-the-high-atlas` | Three days in the High Atlas | `atlas-toubkal.jpg` |  |
| post | `two-days-down-the-mekong` | Two days down the Mekong | `mekong-village.jpg` |  |
| post | `walking-into-the-wind-in-patagonia` | Walking into the wind in Patagonia | `patagonia-torres.jpg` |  |
| post | `when-the-light-returns-to-svalbard` | When the light returns to Svalbard | `svalbard-sky.jpg` |  |
| item:destinations | `lofoten-islands` | Lofoten Islands | `lofoten-reine.jpg` | 4 |
| item:destinations | `dolomites` | The Dolomites | `dolomites-tre-cime.jpg` | 5 |
| item:destinations | `porto` | Porto | `porto-ribeira.jpg` | 4 |
| item:destinations | `isle-of-skye` | Isle of Skye | `skye-storr.jpg` | 4 |
| item:destinations | `kyoto` | Kyoto | `kyoto-torii.jpg` | 4 |
| item:destinations | `hoi-an` | Hoi An | `hoi-an-lanterns.jpg` | 5 |
| item:destinations | `luang-prabang` | Luang Prabang | `luang-prabang-stupa.jpg` | 4 |
| item:destinations | `marrakech-high-atlas` | Marrakech and the High Atlas | `atlas-valley.jpg` | 6 |
| item:destinations | `namib-desert` | The Namib Desert | `namib-dunes-trees.jpg` | 6 |
| item:destinations | `torres-del-paine` | Torres del Paine | `patagonia-reflection.jpg` | 5 |
| item:destinations | `oaxaca` | Oaxaca | `oaxaca-altar.jpg` | 6 |
| item:destinations | `fiordland` | Fiordland | `fiordland-mitre-peak.jpg` | 4 |
| item:destinations | `tasmania` | Tasmania | `tasmania-cradle.jpg` | 4 |
| item:destinations | `svalbard` | Svalbard | `svalbard-snow.jpg` | 5 |
| item:newsletter-issues | `the-long-way-north` | The long way north | `lofoten-boats.jpg` |  |
| item:newsletter-issues | `huts-and-thunder` | Huts, thunder and the art of starting early | `dolomites-trail.jpg` |  |
| item:newsletter-issues | `rain-is-not-the-enemy` | Rain is not the enemy | `porto-rabelo.jpg` |  |
| item:newsletter-issues | `up-before-the-crowds` | Up before the crowds | `kyoto-bamboo.jpg` |  |
| item:newsletter-issues | `slow-boats-and-river-towns` | Slow boats and river towns | `mekong-village.jpg` |  |
| item:newsletter-issues | `red-dunes-white-pans` | Red dunes, white pans | `namib-dead-tree.jpg` |  |
| item:newsletter-issues | `into-the-wind` | Into the wind | `patagonia-torres.jpg` |  |
| item:newsletter-issues | `the-practical-issue` | The practical issue | `map-compass.jpg` |  |
| item:product-categories | `guidebooks` | Guidebooks | `train-window.jpg` |  |
| item:product-categories | `map-prints` | Map prints | `map-compass.jpg` |  |
| item:products | `dolomites-hut-to-hut` | Dolomites hut to hut | `route-dolomites.png` |  |
| item:products | `kansai-by-rail` | Kansai by rail | `route-kansai.png` |  |
| item:products | `patagonia-w-trek` | Patagonia W Trek | `route-patagonia.png` |  |
| item:products | `lofoten-map-print` | Lofoten Islands map print | `map-lofoten-islands.png` |  |
| item:products | `kyoto-map-print` | Kyoto map print | `map-kyoto.png` |  |

Every item has a lead image.

No two items of the same collection share a lead image.

Shared across kinds (a page or post that shows the item it is about):

- `patagonia-reflection.jpg`: landing-page/destinations, itinerary/patagonia-w-trek, destinations/torres-del-paine
- `dolomites-trail.jpg`: itinerary/dolomites-alta-via-1, landing-page/itineraries, newsletter-issues/huts-and-thunder
- `svalbard-sky.jpg`: landing-page/faq, post/when-the-light-returns-to-svalbard
- `fiordland-mitre-peak.jpg`: itinerary/fiordland-and-the-deep-south, destinations/fiordland
- `kyoto-torii.jpg`: itinerary/kyoto-koyasan-kumano-kodo, post/kyoto-before-eight, destinations/kyoto
- `lofoten-reine.jpg`: itinerary/lofoten-by-road-and-ferry, post/the-night-ferry-to-lofoten, destinations/lofoten-islands
- `atlas-toubkal.jpg`: itinerary/marrakech-to-the-high-atlas, post/three-days-in-the-high-atlas
- `map-compass.jpg`: landing-page/write-for-us, post/how-to-pack-for-a-month-in-one-bag, newsletter-issues/the-practical-issue, product-categories/map-prints
- `skye-storr.jpg`: post/a-week-of-weather-on-skye, destinations/isle-of-skye
- `porto-ribeira.jpg`: post/porto-in-the-rain, destinations/porto
- `oaxaca-altar.jpg`: post/six-markets-in-oaxaca, destinations/oaxaca
- `tasmania-cradle.jpg`: post/tasmania-from-cradle-to-coast, destinations/tasmania
- `namib-dunes-trees.jpg`: post/the-namib-at-first-light, destinations/namib-desert
- `mekong-village.jpg`: post/two-days-down-the-mekong, newsletter-issues/slow-boats-and-river-towns
- `patagonia-torres.jpg`: post/walking-into-the-wind-in-patagonia, newsletter-issues/into-the-wind

No image is over 1600 px or 350 KB, and no video, audio or download is over its budget.
<!-- AUDIT:END -->
