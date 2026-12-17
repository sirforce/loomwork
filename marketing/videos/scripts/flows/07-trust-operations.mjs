/**
 * 07 · Trust and operations: the audit log (who changed what and where, never the values), roles per
 * environment, backups and export, the sample gallery with a dry run (which writes nothing), and the read-only
 * demo visitor (masked personal data, no exports). Nothing is created: no backup, no import, no export download.
 */
import { ADMIN_URL } from '../lib/config.mjs';
import { session, useTenant } from '../lib/session.mjs';

export const video = {
  id: '07',
  dir: '07-trust-operations',
  slug: 'trust-operations',
  kicker: 'Trust and operations',
  title: 'Audit, roles, backups and a safe demo login',
  subtitle: 'Every change recorded without its values, roles per environment, one package format for backups and samples.',
};

export async function record({ rec, page, api, ctx }) {
  await useTenant(api, 'harbor-table');
  await rec.goto(`${ADMIN_URL}/settings/audit-log`);
  await rec.start();
  await rec.caption('The audit log — who did what, where and when, in the Admin and through the API');
  const h1 = rec.highlight('Audit log');
  await rec.scrollBy(520, 1300);
  await rec.hold(1200);
  // An entry made by a person (the form entry's status change in 03), not one by an API key
  const byPerson = page.getByText(/forms\.submission\.updated|content\.(page|post)\.updated/).first();
  const row = (await byPerson.count()) ? byPerson : page.getByText(/session\.tenant_switched/).first();
  await rec.caption('Field names and counts, never the values — no content, passwords or keys');
  rec.markPoster();
  if (await row.count()) {
    await rec.click(row, { after: 0 });
    await rec.offCamera(() => page.waitForLoadState('networkidle').catch(() => {}));
    await rec.hold(2600);
  } else await rec.hold(2600);
  h1.end();

  await rec.offCamera(() => rec.goto(`${ADMIN_URL}/settings/team`));
  await rec.caption('Roles per environment — an editor in Staging can be a viewer in Production');
  const h2 = rec.highlight('Roles');
  await rec.hover(page.getByText('Demo visitor').first(), 1200);
  await rec.hover(page.getByText(/Production: Viewer/).first(), 1800);
  h2.end();

  await rec.offCamera(() => rec.goto(`${ADMIN_URL}/settings/backups`));
  await rec.caption('Backups and export — snapshots with media, and packages you can import anywhere');
  const h3 = rec.highlight('Backups');
  await rec.hover(page.getByRole('button', { name: /Create backup/ }), 1200);
  await rec.scrollTo(page.getByRole('button', { name: /Export everything/ }));
  await rec.hover(page.getByText('Collection items', { exact: true }).first(), 600);
  await rec.hover(page.getByRole('button', { name: /Export everything/ }), 1500);
  h3.end();

  await rec.offCamera(() => rec.goto(`${ADMIN_URL}/settings/samples`));
  await rec.caption('Sample sites — the same package format, checked against a published checksum');
  const h4 = rec.highlight('Sample gallery');
  await rec.scrollBy(300, 900);
  await rec.click(page.getByRole('button', { name: 'Use Harbor Table' }), { after: 900 });
  const target = page.locator('#sample-target-environment');
  await rec.scrollTo(target);
  const dev = await target.locator('option', { hasText: 'Development' }).getAttribute('value');
  await rec.moveTo(target);
  if (dev) await target.selectOption(dev);
  await rec.hold(700);
  await rec.caption('A dry run first — it reports what would change and writes nothing');
  await rec.click(page.getByRole('button', { name: 'Dry run' }), { after: 0 });
  await page
    .getByRole('button', { name: 'Dry run' })
    .and(page.locator(':not([disabled])'))
    .waitFor({ timeout: 60_000 })
    .catch(() => {});
  await rec.hold(800);
  await rec.scrollBy(450, 1100);
  await rec.hold(2200);
  h4.end();

  // The public demo login: same screens, as the read-only visitor
  const visitor = await session('visitor');
  await useTenant(visitor.api, 'harbor-table');
  const form = (await (await visitor.api.get('/api/forms?page_size=100')).json()).data.find((f) => f.key === 'catering-inquiry');
  await rec.offCamera(async () => {
    await ctx.clearCookies();
    await ctx.addCookies(visitor.state.cookies);
    await rec.goto(`${ADMIN_URL}/content/forms/${form.id}/entries`);
  });
  await rec.caption('The public demo login — read-only, with personal data masked');
  const h5 = rec.highlight('Demo visitor');
  await rec.hover(page.locator('[data-demo-banner]').first(), 1400);
  await rec.hover(page.getByText(/•••/).first(), 2000);
  await rec.caption('No exports, no changes, no API keys — enforced on the server, not just hidden');
  await rec.scrollBy(200, 700);
  await rec.hold(2400);
  h5.end();
}
