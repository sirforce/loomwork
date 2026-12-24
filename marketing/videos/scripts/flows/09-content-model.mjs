/**
 * 09 · Content model (spec 079): Ember & Oak's model in Settings → Content model. A field is added to a page
 * type and one with content is removed; the save is reviewed first; the removed field is put back with its
 * content; then the history is compared and the first version restored, which also leaves the model as it was.
 * Stills go to marketing/screenshots/079-082/.
 */
import { ADMIN_URL } from '../lib/config.mjs';
import { useTenant } from '../lib/session.mjs';
import { stills } from '../lib/still.mjs';

export const video = {
  id: '09',
  dir: '09-content-model',
  slug: 'content-model',
  kicker: 'Content model',
  title: 'Shape your content model without losing content',
  subtitle: 'Page types, collections and a component library in the Admin: every save reviewed, removed fields kept, history restored.',
};

const TYPE = process.env.MODEL_TYPE ?? 'brew-guide';
// A restored version retires the field this adds and keeps its key: after a run, pick another label or reset the tenant
const LABEL = process.env.MODEL_LABEL ?? 'Roaster’s note';

export async function record({ rec, page, api }) {
  await useTenant(api, 'ember-and-oak');
  const still = stills(rec, page, '079-082');
  const dialog = page.getByRole('dialog');
  /** Outside Development a change is confirmed with a tick */
  const confirmIfAsked = async () => {
    const box = dialog.getByRole('checkbox');
    if (await box.count()) await rec.click(box.first(), { after: 500 });
  };
  const save = async () => {
    await rec.click(page.getByRole('button', { name: 'Review and save' }), { after: 0 });
    await dialog.getByRole('button', { name: 'Save', exact: true }).waitFor({ timeout: 30_000 });
    await rec.hold(1200);
  };
  const confirmSave = async () => {
    await confirmIfAsked();
    await rec.click(dialog.getByRole('button', { name: 'Save', exact: true }), { after: 0 });
    await rec.offCamera(() => page.getByText('Your changes are saved.').first().waitFor({ timeout: 30_000 }));
    await rec.hold(900);
  };

  // An earlier run that stopped half-way: start from the first version again
  await page.goto(`${ADMIN_URL}/settings/content-model/page-types/${TYPE}`);
  await page.getByRole('tab', { name: 'History' }).click();
  await page.getByRole('button', { name: /^Compare version 1 / }).waitFor({ timeout: 30_000 }).catch(() => {});
  if (await page.getByRole('button', { name: /^Compare version 2 / }).count()) {
    await page.getByRole('button', { name: /^Compare version 1 / }).click().catch(() => {});
    await page.getByRole('button', { name: 'Restore version 1', exact: true }).click();
    const box = dialog.getByRole('checkbox');
    if (await box.count()) await box.first().check();
    await dialog.getByRole('button', { name: 'Restore' }).click();
    await page.getByText('Version 1 is restored.').first().waitFor({ timeout: 30_000 });
  }
  await rec.goto(`${ADMIN_URL}/settings/content-model`);
  await page.getByRole('heading', { level: 1, name: 'Content model' }).waitFor();
  await rec.start();
  await rec.caption('The content model — page types, collections and components, edited in the Admin');
  const h1 = rec.highlight('Model overview');
  await rec.hold(1400);
  await still('01-content-model-page-types');
  await rec.click(page.getByRole('button', { name: /^Collections/ }), { after: 1400 });
  await still('02-content-model-collections');
  await rec.caption('A component library — defined once, used by many page types');
  await rec.click(page.getByRole('button', { name: /^Components/ }), { after: 1800 });
  await still('03-content-model-components');
  h1.end();

  await rec.click(page.getByRole('button', { name: /^Page types/ }), { after: 600 });
  await rec.click(page.getByRole('link', { name: new RegExp(TYPE) }).first(), { after: 0 });
  await rec.offCamera(async () => {
    await page.getByRole('heading', { level: 1 }).waitFor();
    await page.getByText(/filled in on|no values yet/).first().waitFor({ timeout: 30_000 });
  });
  await rec.caption('A page type — every field shows how much content already uses it');
  const h2 = rec.highlight('Fields');
  await rec.hover(page.getByText(/filled in on/).first(), 1500);
  await still('04-page-type-fields');

  await rec.caption('Add a field — text, media, references, repeaters, component pickers');
  await rec.click(page.getByRole('button', { name: 'Add a field', exact: true }), { after: 1800 });
  await still('05-add-a-field');
  await rec.click(dialog.getByRole('button', { name: /^Short text/ }), { after: 500 });
  const fresh = page.locator('li[data-field=""]').last();
  await fresh.getByLabel('Label', { exact: true }).pressSequentially(LABEL, { delay: 70 });
  await rec.hold(1200);
  await still('06-new-field-settings');
  h2.end();

  await rec.caption('Form preview — see what editors will get before anything is saved');
  await rec.click(page.getByRole('tab', { name: 'Form preview' }), { after: 2200 });
  await still('07-form-preview');
  await rec.click(page.getByRole('tab', { name: 'Fields', exact: true }), { after: 700 });

  // Remove a field that has content
  const filled = page.locator('li[data-field]').filter({ hasText: /filled in on [1-9]/ });
  const victim = filled.nth(Math.min(2, (await filled.count()) - 1));
  const key = await victim.getAttribute('data-field');
  await rec.caption('Remove a field that has content — nothing is deleted');
  const h3 = rec.highlight('Review a change');
  await rec.click(victim.getByRole('button', { name: /^Remove: / }).first(), { after: 900 });
  await save();
  await rec.caption('Every save is reviewed first — what changes, and what happens to the content');
  rec.markPoster();
  await rec.hold(2600);
  await still('08-review-and-save');
  await confirmSave();
  h3.end();

  await rec.caption('Removed fields keep their values — put one back and its content returns');
  const h4 = rec.highlight('Put a field back');
  await rec.click(page.getByRole('tab', { name: 'Removed fields' }), { after: 1600 });
  await still('09-removed-fields');
  await rec.click(page.getByRole('button', { name: `Put back ${key}` }), { after: 1500 });
  if (await dialog.count()) {
    await rec.hold(1200);
    await still('09b-put-back-confirm');
    await confirmIfAsked();
    await rec.click(dialog.getByRole('button', { name: 'Put back', exact: true }), { after: 0 });
  }
  await rec.offCamera(() => page.getByText(/is back, at the end of the fields/).first().waitFor({ timeout: 30_000 }));
  await rec.hold(2200);
  h4.end();

  await rec.caption('History — every version of the model, who made it and what changed');
  const h5 = rec.highlight('History');
  await rec.click(page.getByRole('tab', { name: 'History' }), { after: 1500 });
  await rec.click(page.getByRole('button', { name: /^Compare version 2 / }), { after: 2400 });
  await still('10-history-compare');
  await rec.caption('Restore any version — the model, and the content with it, goes back');
  await rec.click(page.getByRole('button', { name: 'Restore version 1', exact: true }), { after: 1500 });
  await still('11-history-restore');
  await confirmIfAsked();
  await rec.click(dialog.getByRole('button', { name: 'Restore' }), { after: 0 });
  await rec.offCamera(() => page.getByText('Version 1 is restored.').first().waitFor({ timeout: 30_000 }));
  await rec.hold(2400);
  h5.end();
  // Leave the editor as a person does, so the edit lock is given up at once
  await rec.offCamera(() => page.goto(`${ADMIN_URL}/settings/content-model`).catch(() => {}));
}
