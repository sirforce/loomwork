import { afterEach, describe, expect, it, vi } from 'vitest';
import { CMSApiError } from '@/lib/cms-api';
import {
  cancelWords,
  checkTimes,
  clockWords,
  editorHref,
  failureWords,
  fromNow,
  isOneTime,
  isOverdue,
  kindWords,
  localNote,
  markKey,
  nextOf,
  offsetWords,
  overdueWords,
  ownZone,
  publishWords,
  scheduleApi,
  schedulePath,
  scheduleSentence,
  scheduleWords,
  shortWhenIn,
  stateWords,
  trashWords,
  wallOf,
  whenIn,
  whenZone,
  zoneChoices,
  zonedToInstant,
  zoneLabel,
  zoneNote,
  zones,
  type Schedule,
} from '@/lib/content-schedule';

const iso = (date: string, time: string, zone: string) => zonedToInstant(date, time, zone)!.instant.toISOString();
const schedule = (over: Partial<Schedule> = {}): Schedule => ({
  id: 's1', schedule_type: 'one_time', publish_at: '2027-01-05T09:00:00.000Z', unpublish_at: null, recurring_rule: null, window_start: null, window_end: null, timezone: 'Europe/London', status: 'pending',
  next_execution_at: '2027-01-05T09:00:00.000Z', last_executed_at: null, execution_count: 0, created_by: { type: 'person', name: 'ada@example.com' }, created_at: '2026-12-24T10:00:00.000Z', failure: null, ...over,
});

describe('a time on a clock somewhere, as a moment (zonedToInstant)', () => {
  it('reads the same clock time in zones ahead of UTC, behind it, and on a half hour', () => {
    expect(iso('2027-01-05', '09:00', 'UTC')).toBe('2027-01-05T09:00:00.000Z');
    expect(iso('2027-01-05', '09:00', 'Europe/London')).toBe('2027-01-05T09:00:00.000Z');
    expect(iso('2027-07-05', '09:00', 'Europe/London')).toBe('2027-07-05T08:00:00.000Z');
    expect(iso('2027-01-05', '09:00', 'Asia/Tokyo')).toBe('2027-01-05T00:00:00.000Z');
    expect(iso('2027-01-05', '09:00', 'America/New_York')).toBe('2027-01-05T14:00:00.000Z');
    expect(iso('2027-01-05', '09:00', 'Asia/Kolkata')).toBe('2027-01-05T03:30:00.000Z');
    expect(iso('2027-01-05', '09:00', 'Australia/Sydney')).toBe('2027-01-04T22:00:00.000Z');
  });

  it('on either side of the date line the same clock time is a day apart', () => {
    // 14 hours ahead of UTC and 11 behind: one calendar day, twenty-five hours
    expect(iso('2027-01-05', '09:00', 'Pacific/Kiritimati')).toBe('2027-01-04T19:00:00.000Z');
    expect(iso('2027-01-05', '09:00', 'Pacific/Pago_Pago')).toBe('2027-01-05T20:00:00.000Z');
    // And a moment is another day's date on the other side
    expect(wallOf('2027-01-05T09:00:00.000Z', 'Pacific/Kiritimati')).toEqual({ date: '2027-01-05', time: '23:00' });
    expect(wallOf('2027-01-05T09:00:00.000Z', 'Pacific/Pago_Pago')).toEqual({ date: '2027-01-04', time: '22:00' });
    expect(wallOf('2027-01-05T10:30:00.000Z', 'Pacific/Kiritimati')).toEqual({ date: '2027-01-06', time: '00:30' });
  });

  it('a time the clocks skip (they go forward) is said to be missing, and stands for the moment an hour on', () => {
    // London, 28 March 2027: 01:00 becomes 02:00
    const skipped = zonedToInstant('2027-03-28', '01:30', 'Europe/London')!;
    expect(skipped.note).toBe('missing');
    expect(skipped.instant.toISOString()).toBe('2027-03-28T01:30:00.000Z');
    expect(wallOf(skipped.instant.toISOString(), 'Europe/London')).toEqual({ date: '2027-03-28', time: '02:30' });
    // New York, 14 March 2027: 02:00 becomes 03:00
    const york = zonedToInstant('2027-03-14', '02:15', 'America/New_York')!;
    expect(york.note).toBe('missing');
    expect(wallOf(york.instant.toISOString(), 'America/New_York')).toEqual({ date: '2027-03-14', time: '03:15' });
    // Just before and just after are ordinary times
    expect(zonedToInstant('2027-03-28', '00:59', 'Europe/London')).toMatchObject({ note: null });
    expect(iso('2027-03-28', '02:00', 'Europe/London')).toBe('2027-03-28T01:00:00.000Z');
    // The southern half of the world goes forward in October
    expect(zonedToInstant('2027-10-03', '02:30', 'Australia/Sydney')!.note).toBe('missing');
  });

  it('a time the clocks show twice (they go back) is said to be, and stands for the first of the two', () => {
    // London, 31 October 2027: 02:00 becomes 01:00
    const twice = zonedToInstant('2027-10-31', '01:30', 'Europe/London')!;
    expect(twice.note).toBe('twice');
    expect(twice.instant.toISOString()).toBe('2027-10-31T00:30:00.000Z');
    // New York, 7 November 2027: 02:00 becomes 01:00
    const york = zonedToInstant('2027-11-07', '01:30', 'America/New_York')!;
    expect(york.note).toBe('twice');
    expect(york.instant.toISOString()).toBe('2027-11-07T05:30:00.000Z');
    expect(zonedToInstant('2027-10-31', '02:00', 'Europe/London')).toMatchObject({ note: null });
    expect(iso('2027-10-31', '02:00', 'Europe/London')).toBe('2027-10-31T02:00:00.000Z');
    // A zone without summer time has neither
    expect(zonedToInstant('2027-03-28', '01:30', 'Asia/Tokyo')).toMatchObject({ note: null });
  });

  it('there and back gives the same clock time, across a year, in several zones', () => {
    for (const zone of ['Europe/London', 'America/Los_Angeles', 'Asia/Kathmandu', 'Pacific/Auckland', 'America/Sao_Paulo', 'UTC']) {
      for (let day = 0; day < 365; day += 9) {
        const date = new Date(Date.UTC(2027, 0, 1 + day)).toISOString().slice(0, 10);
        const made = zonedToInstant(date, '12:15', zone)!;
        expect(wallOf(made.instant.toISOString(), zone), `${zone} ${date}`).toEqual({ date, time: '12:15' });
      }
    }
  });

  it('a date that does not exist, or a zone that is none, is no moment', () => {
    expect(zonedToInstant('2027-02-30', '09:00', 'UTC')).toBeNull();
    expect(zonedToInstant('2027-13-01', '09:00', 'UTC')).toBeNull();
    expect(zonedToInstant('2027-01-05', '24:00', 'UTC')).toBeNull();
    expect(zonedToInstant('', '09:00', 'UTC')).toBeNull();
    expect(zonedToInstant('2027-01-05', '', 'UTC')).toBeNull();
    expect(zonedToInstant('2027-01-05', '09:00', 'Mars/Olympus')).toBeNull();
    expect(zonedToInstant('2028-02-29', '09:00', 'UTC')).not.toBeNull();
  });

  it('offers the zones of the world by city, the reader\'s own first, and names cities as they are called now', () => {
    expect(zones()).toEqual(expect.arrayContaining(['UTC', 'Europe/London', 'Asia/Tokyo', 'America/New_York']));
    expect(zones()[0]).toBe('UTC');
    const winter = '2031-01-06T12:00:00.000Z';
    const summer = '2031-07-07T12:00:00.000Z';
    expect(zoneLabel('Europe/London', winter)).toBe('London (Europe), GMT+0');
    expect(zoneLabel('Europe/London', summer)).toBe('London (Europe), GMT+1');
    expect(zoneLabel('America/New_York', winter)).toBe('New York (America), GMT-5');
    expect(zoneLabel('Asia/Kolkata', winter)).toBe('Kolkata (Asia), GMT+5:30');
    // The names a browser may list them under
    expect(zoneLabel('Asia/Calcutta', winter)).toBe('Kolkata (Asia), GMT+5:30');
    expect(zoneLabel('Europe/Kiev', summer)).toBe('Kyiv (Europe), GMT+3');
    expect(zoneLabel('Europe/Kyiv', summer)).toBe('Kyiv (Europe), GMT+3');
    expect(zoneLabel('Asia/Saigon', winter)).toBe('Ho Chi Minh City (Asia), GMT+7');
    expect(zoneLabel('Asia/Katmandu', winter)).toBe('Kathmandu (Asia), GMT+5:45');
    expect(zoneLabel('America/Argentina/Buenos_Aires', winter)).toBe('Buenos Aires (America), GMT-3');
    expect(zoneLabel('UTC', winter)).toBe('UTC');
    expect(offsetWords('Pacific/Kiritimati', winter)).toBe('GMT+14');
    const choices = zoneChoices(winter, 'Asia/Kolkata');
    expect(choices.own).toBe(ownZone());
    // The zone a schedule was made for is among them, whatever this browser calls it; sorted by city
    expect(choices.rest.map((c) => c.zone)).toContain('Asia/Kolkata');
    expect(choices.rest.some((c) => c.zone === 'UTC' || c.zone === choices.own)).toBe(false);
    const labels = choices.rest.map((c) => c.label);
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b)));
  });

  it('says what a skipped or doubled time means, in the format the time field shows', () => {
    expect(clockWords('01:30')).toBe('1:30 AM');
    expect(clockWords('13:05')).toBe('1:05 PM');
    expect(zoneNote('missing', '01:30', 'Europe/London', '2027-03-28T01:30:00.000Z')).toBe('1:30 AM does not exist on that day in Europe/London, because the clocks go forward. It will run at 2:30 AM.');
    expect(zoneNote('twice', '01:30', 'Europe/London', '2027-10-31T00:30:00.000Z')).toBe('1:30 AM happens twice on that day in Europe/London, because the clocks go back. It will run at the first one.');
    expect(zoneNote(null, '09:00', 'Europe/London', '2027-01-05T09:00:00.000Z')).toBe('');
  });
});

describe('what the dialog checks before anything is sent (checkTimes)', () => {
  const now = new Date('2027-01-04T12:00:00.000Z');
  const ok = { date: '2027-01-05', time: '09:00', zone: 'Europe/London', takeDown: false, downDate: '', downTime: '' };

  it('a time to come is a schedule', () => {
    expect(checkTimes(ok, now)).toEqual({ errors: {}, certain: {}, publishAt: '2027-01-05T09:00:00.000Z', unpublishAt: null, note: null, downNote: null, ok: true });
    expect(checkTimes({ ...ok, takeDown: true, downDate: '2027-02-01', downTime: '18:00' }, now)).toMatchObject({ ok: true, unpublishAt: '2027-02-01T18:00:00.000Z' });
  });

  it('says what is wrong, field by field', () => {
    expect(checkTimes({ ...ok, date: '' }, now).errors).toEqual({ date: 'Choose a date.' });
    expect(checkTimes({ ...ok, time: '' }, now).errors).toEqual({ time: 'Choose a time.' });
    expect(checkTimes({ ...ok, date: '2027-02-30' }, now).errors).toEqual({ date: 'That date does not exist.' });
    expect(checkTimes({ ...ok, date: '2027-01-04', time: '11:50' }, now).errors).toEqual({ time: 'That time has passed. Choose one that is still to come, or publish now.' });
    // (A minute's grace, as the API gives: the person's clock and the server's are not the same to the second)
    expect(checkTimes({ ...ok, date: '2027-01-04', time: '11:59' }, now).errors).toEqual({});
    expect(checkTimes({ ...ok, date: '2026-12-31' }, now).errors).toEqual({ date: 'That day has passed. Choose one that is still to come, or publish now.' });
    expect(checkTimes({ ...ok, date: '2040-01-01' }, now).errors).toEqual({ date: 'That is more than ten years ahead.' });
    expect(checkTimes({ ...ok, zone: 'Mars/Olympus' }, now).errors).toEqual({ zone: 'Choose a time zone from the list.' });
    expect(checkTimes({ ...ok, takeDown: true, downDate: '', downTime: '' }, now).errors).toEqual({ downDate: 'Choose a date.', downTime: 'Choose a time.' });
    expect(checkTimes({ ...ok, takeDown: true, downDate: '2027-01-05', downTime: '09:00' }, now).errors).toEqual({ downTime: 'This must be after the time it is published.' });
    expect(checkTimes({ ...ok, takeDown: true, downDate: '2027-01-04', downTime: '09:00' }, now).errors).toEqual({ downDate: 'This must be after the day it is published.' });
    expect(checkTimes({ ...ok, date: '' }, now)).toMatchObject({ publishAt: null, ok: false });
  });

  it('what is certain already is said at once: a time that has passed; what is merely not filled in yet waits', () => {
    expect(checkTimes({ ...ok, date: '2026-12-31' }, now).certain).toEqual({ date: 'That day has passed. Choose one that is still to come, or publish now.' });
    expect(checkTimes({ ...ok, date: '2027-01-04', time: '11:50' }, now).certain).toEqual({ time: 'That time has passed. Choose one that is still to come, or publish now.' });
    expect(checkTimes({ ...ok, date: '' }, now).certain).toEqual({});
    expect(checkTimes({ ...ok, takeDown: true, downDate: '', downTime: '' }, now).certain).toEqual({});
    expect(checkTimes({ ...ok, takeDown: true, downDate: '2027-01-05', downTime: '08:00' }, now).certain).toEqual({ downTime: 'This must be after the time it is published.' });
  });

  it('the moment it is published is known while the take-down is still being filled in', () => {
    expect(checkTimes({ ...ok, takeDown: true, downDate: '2027-02-01', downTime: '' }, now)).toMatchObject({ publishAt: '2027-01-05T09:00:00.000Z', unpublishAt: null, ok: false });
  });

  it('only a take-down: no publish time is asked for, and its own time must be to come', () => {
    const only = { only: true, date: '', time: '', zone: 'Europe/London', takeDown: false, downDate: '2027-02-01', downTime: '18:00' };
    expect(checkTimes(only, now)).toMatchObject({ ok: true, publishAt: null, unpublishAt: '2027-02-01T18:00:00.000Z', errors: {} });
    expect(checkTimes({ ...only, downDate: '', downTime: '' }, now).errors).toEqual({ downDate: 'Choose a date.', downTime: 'Choose a time.' });
    expect(checkTimes({ ...only, downDate: '2027-01-03' }, now).errors).toEqual({ downDate: 'That day has passed. Choose one that is still to come.' });
    expect(checkTimes({ ...only, downDate: '2027-01-04', downTime: '11:00' }, now).errors).toEqual({ downTime: 'That time has passed. Choose one that is still to come.' });
  });

  it('carries the note of a skipped or doubled time', () => {
    const spring = new Date('2027-03-01T00:00:00Z');
    expect(checkTimes({ ...ok, date: '2027-03-28', time: '01:30' }, spring)).toMatchObject({ errors: {}, note: 'missing', publishAt: '2027-03-28T01:30:00.000Z' });
    expect(checkTimes({ ...ok, date: '2027-10-30', time: '09:00', takeDown: true, downDate: '2027-10-31', downTime: '01:30' }, spring)).toMatchObject({ errors: {}, downNote: 'twice' });
  });
});

describe('the words of a schedule', () => {
  const now = new Date('2026-12-25T09:00:00.000Z');

  it('says a moment in the zone it was made for, with the zone beside it, and how far off it is', () => {
    expect(whenIn('2027-01-05T09:00:00.000Z', 'Europe/London')).toBe('Tuesday, January 5, 2027 at 9:00 AM');
    expect(whenZone('2027-01-05T09:00:00.000Z', 'Asia/Tokyo')).toBe('Tuesday, January 5, 2027 at 6:00 PM (Asia/Tokyo)');
    expect(whenZone('2027-01-05T09:00:00.000Z', 'Mars/Olympus')).toBe('Tuesday, January 5, 2027 at 9:00 AM (UTC)');
    expect(shortWhenIn('2031-01-06T09:00:00.000Z', 'Europe/London')).toBe('Jan 6, 9:00 AM');
    expect(fromNow('2027-01-05T09:00:00.000Z', now)).toBe('in 11 days');
    expect(fromNow('2026-12-27T09:00:00.000Z', now)).toBe('in 2 days');
    expect(fromNow('2026-12-26T15:00:00.000Z', now)).toBe('in 30 hours');
    expect(fromNow('2026-12-25T12:00:00.000Z', now)).toBe('in 3 hours');
    // Under two hours the minutes are said
    expect(fromNow('2026-12-25T10:59:00.000Z', now)).toBe('in 1 hour 59 minutes');
    expect(fromNow('2026-12-25T10:01:00.000Z', now)).toBe('in 1 hour 1 minute');
    expect(fromNow('2026-12-25T10:00:00.000Z', now)).toBe('in 1 hour');
    expect(fromNow('2026-12-25T09:20:00.000Z', now)).toBe('in 20 minutes');
    expect(fromNow('2026-12-25T09:01:10.000Z', now)).toBe('in 1 minute');
    expect(fromNow('2026-12-25T09:00:30.000Z', now)).toBe('in less than a minute');
    expect(fromNow('2026-12-25T08:00:00.000Z', now)).toBe('any moment now');
    expect(fromNow('2028-06-01T09:00:00.000Z', now)).toBe('in 524 days');
  });

  it('says the reader\'s own time when that is another zone, and nothing when it is the same', () => {
    expect(localNote('2027-01-05T09:00:00.000Z', 'Europe/London', 'America/New_York')).toBe('That is Tuesday 4:00 AM your time.');
    expect(localNote('2027-01-05T23:30:00.000Z', 'UTC', 'Asia/Tokyo')).toBe('That is Wednesday 8:30 AM your time.');
    expect(localNote('2027-01-05T09:00:00.000Z', 'Europe/London', 'Europe/London')).toBe('');
    // (Lisbon keeps London's time: nothing to add)
    expect(localNote('2027-01-05T09:00:00.000Z', 'Europe/London', 'Europe/Lisbon')).toBe('');
  });

  it('says exactly what a schedule will do: for a draft, for an item that is on the site, with a take-down, and for a take-down alone', () => {
    const at = { publishAt: '2027-01-05T09:00:00.000Z', unpublishAt: null, zone: 'Europe/London', now };
    expect(scheduleSentence({ ...at, what: 'page', status: 'draft', environment: null })).toBe(
      'On Tuesday, January 5, 2027 at 9:00 AM (Europe/London), in 11 days, this page is published with whatever has been saved by then, including changes made after today.'
    );
    expect(scheduleSentence({ ...at, what: 'post', status: 'published', environment: { name: 'Development', type: 'DEVELOPMENT' } })).toBe(
      'On Tuesday, January 5, 2027 at 9:00 AM (Europe/London), in 11 days, every change saved to this post by then goes on the site, finished or not (the same as pressing “Publish changes” at that moment). Until then the site stays as it is now.'
    );
    expect(scheduleSentence({ ...at, unpublishAt: '2027-02-01T18:00:00.000Z', what: 'item', status: 'draft', environment: { name: 'Production', type: 'PRODUCTION' } })).toBe(
      'In Production: on Tuesday, January 5, 2027 at 9:00 AM (Europe/London), in 11 days, this item is published with whatever has been saved by then, including changes made after today. It comes off the site on Monday, February 1, 2027 at 6:00 PM (Europe/London).'
    );
    expect(scheduleSentence({ publishAt: null, unpublishAt: '2027-02-01T18:00:00.000Z', zone: 'Europe/London', now, what: 'page', status: 'published', environment: { name: 'Staging', type: 'STAGING' } })).toBe(
      'In Staging: on Monday, February 1, 2027 at 6:00 PM (Europe/London), in 38 days, this page comes off the site. Until then it stays on the site, and changes you publish still go on it.'
    );
    expect(publishWords('page', 'draft', 'Monday')).toBe('On Monday, this page is published with whatever has been saved by then, including changes made after today.');
  });

  it('says what state a schedule is in, in the words of the History tab', () => {
    expect(stateWords(schedule())).toBe('Scheduled');
    expect(stateWords(schedule({ status: 'active', unpublish_at: '2027-02-01T18:00:00.000Z' }))).toBe('On the site, to be taken down');
    expect(stateWords(schedule({ status: 'completed' }))).toBe('Done');
    expect(stateWords(schedule({ status: 'cancelled' }))).toBe('Cancelled');
    expect(stateWords(schedule({ status: 'failed' }))).toBe('Could not run');
    expect(stateWords(schedule({ status: 'inactive' }))).toBe('Waiting for its next window');
    expect(kindWords(schedule())).toBe('One time');
    expect(kindWords(schedule({ schedule_type: 'recurring' }))).toBe('Recurring');
    expect(kindWords(schedule({ schedule_type: 'embargo' }))).toBe('Embargo');
    expect(isOneTime(schedule())).toBe(true);
    expect(isOneTime(schedule({ schedule_type: 'embargo' }))).toBe(false);
    expect(scheduleWords(schedule({ created_by: { type: 'api_key', name: 'cms_write_ab' } }))).toMatchObject({ by: 'API key cms_write_ab' });
    expect(scheduleWords(schedule({ created_by: null }))).toMatchObject({ by: '' });
  });

  it('knows when a schedule is overdue, and says what that probably means', () => {
    const due = schedule({ publish_at: '2026-12-25T08:50:00.000Z', timezone: 'UTC' });
    expect(isOverdue(due, now)).toBe(true);
    expect(isOverdue(schedule({ publish_at: '2026-12-25T08:58:30.000Z' }), now)).toBe(false);
    expect(isOverdue(schedule({ status: 'completed', publish_at: '2026-12-25T08:00:00.000Z' }), now)).toBe(false);
    expect(overdueWords(due)).toBe('This was due at Friday, December 25, 2026 at 8:50 AM (UTC) and has not run yet. The job worker may not be running. Ask an Admin, or publish it now.');
    expect(overdueWords(schedule({ status: 'active', publish_at: null, unpublish_at: '2026-12-25T08:50:00.000Z', timezone: 'UTC' }))).toMatch(/Ask an Admin, or unpublish it now\.$/);
    expect(nextOf(schedule({ status: 'active', unpublish_at: '2027-02-01T18:00:00.000Z' }))).toBe('2027-02-01T18:00:00.000Z');
    expect(nextOf(schedule({ status: 'cancelled' }))).toBeNull();
  });

  it('says why a run could not be done, and what to do next', () => {
    const at = '2027-01-05T09:00:10.000Z';
    expect(failureWords({ reason: 'content_invalid', message: 'Not published: Headline is required.', at }, 'page')).toEqual({
      why: 'Something required was missing or not valid, so nothing was published: Headline is required.',
      next: 'Put it right in the Content tab, then schedule it again or publish it.',
    });
    expect(failureWords({ reason: 'hook_refused', message: 'Not yet.', at }, 'page')).toEqual({ why: 'A publish hook refused it, so nothing was published. It said: Not yet.', next: 'Deal with what it says, then schedule it again or publish it.' });
    expect(failureWords({ reason: 'review_open', message: 'x', at }, 'post')).toEqual({ why: 'This post was in review when its time came, so nothing was published.', next: 'Finish the review, then schedule it again or publish it.' });
    expect(failureWords({ reason: 'kept_failing', message: 'It was tried 30 times and could not be done.', at }, 'page')).toEqual({
      why: 'The server could not do it, so nothing was published. It was tried 30 times and could not be done.',
      next: 'Ask an Admin to look at the audit log, then schedule it again or publish it.',
    });
    expect(failureWords({ reason: 'arrived_late', message: 'x', at }, 'page')).toEqual({ why: 'This schedule arrived with a backup after its time, so it was not run.', next: 'Schedule it again or publish by hand.' });
    expect(failureWords({ reason: 'content_not_found', message: 'The item is no longer there.', at }, 'page')).toEqual({ why: 'This page was no longer there when its time came.', next: 'Nothing was published. Schedule it again if it should be.' });
    expect(failureWords({ reason: 'something_new', message: '', at }, 'post')).toEqual({ why: 'The schedule could not run, and nothing was published.', next: 'Ask an Admin to look at the audit log, then schedule it again or publish it.' });
    // A take-down that could not be done: the item is still on the site
    expect(failureWords({ reason: 'hook_refused', message: 'It must stay up.', at, step: 'unpublish' }, 'page')).toEqual({
      why: 'It could not be taken off the site and is still on it. A hook refused it. It said: It must stay up.',
      next: 'Deal with what it says, then unpublish it or schedule the take-down again.',
    });
    // Some languages went live before it stopped: said, not "nothing was published"
    expect(failureWords({ reason: 'hook_refused', message: 'The German text is not cleared.', at, step: 'publish', published_locales: ['en'] }, 'page').why).toBe(
      'A publish hook refused it, so it was not finished. It said: The German text is not cleared. Before it stopped, one language went on the site: en.'
    );
  });

  it('says what cancelling means, by what the schedule was going to do; and what the trash does to a schedule', () => {
    const up = schedule({ publish_at: '2031-01-06T09:00:00.000Z' });
    expect(cancelWords(up, 'page', 'draft')).toBe('This page will not be published on Monday, January 6, 2031 at 9:00 AM (Europe/London). Nothing else changes.');
    expect(cancelWords(up, 'page', 'published')).toBe('Changes saved to this page will not go on the site on Monday, January 6, 2031 at 9:00 AM (Europe/London). Nothing else changes.');
    expect(cancelWords(schedule({ publish_at: '2031-01-06T09:00:00.000Z', unpublish_at: '2031-02-03T18:00:00.000Z' }), 'post', 'draft')).toBe(
      'This post will not be published on Monday, January 6, 2031 at 9:00 AM (Europe/London). It will not be taken off the site on Monday, February 3, 2031 at 6:00 PM (Europe/London) either. Nothing else changes.'
    );
    expect(cancelWords(schedule({ status: 'active', unpublish_at: '2031-02-03T18:00:00.000Z' }), 'page', 'published')).toBe('This page will not be taken off the site on Monday, February 3, 2031 at 6:00 PM (Europe/London). It stays on the site. Nothing else changes.');
    expect(trashWords(up)).toBe('Its schedule (Monday, January 6, 2031 at 9:00 AM (Europe/London)) is cancelled and does not come back if you restore it.');
    expect(trashWords(schedule({ status: 'completed' }))).toBe('');
    expect(trashWords(null)).toBe('');
  });

  it('knows where the editor of a scheduled item is, and what a list knows it by', () => {
    expect(editorHref('page', { status: 'draft', slug: 'fjord', page_type: 'tour' })).toBe('/content/pages/tour/fjord');
    expect(editorHref('page', { status: 'draft', slug: 'about', page_type: '*' })).toBe('/content/pages/*/about');
    expect(editorHref('post', { status: 'draft', slug: 'news' })).toBe('/content/posts/news');
    expect(editorHref('collection_item', { status: 'draft', collection: 'guides', item: 12 })).toBe('/content/collections/guides/12');
    expect(editorHref('page', null)).toBeNull();
    expect(editorHref('collection_item', { status: 'draft' })).toBeNull();
    expect(markKey('page', { slug: 'fjord', page_type: 'tour' })).toBe('tour/fjord');
    expect(markKey('page', { slug: 'about' })).toBe('*/about');
    expect(markKey('post', { slug: 'news' })).toBe('news');
    expect(markKey('collection_item', { collection: 'guides', item: 12 })).toBe('guides/12');
  });
});

describe('the calls', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stub = (answer: (url: URL, init?: RequestInit) => Response) => {
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://x');
      calls.push({ method: init?.method ?? 'GET', path: `${url.pathname}${url.search}`, ...(init?.body ? { body: JSON.parse(String(init.body)) as unknown } : {}) });
      return answer(url, init);
    }));
    return calls;
  };

  it('finds the item once, reads its schedule (none is not an error), makes one and cancels it', async () => {
    let made = false;
    const calls = stub((url, init) => {
      if (url.pathname.endsWith('/content-items/')) return Response.json({ data: [{ id: 'pg 1' }] });
      if (init?.method === 'POST') { made = true; return Response.json({ data: schedule({ replaced: false }) }, { status: 202 }); }
      if (init?.method === 'DELETE') return Response.json({ status: 'accepted' }, { status: 202 });
      return made ? Response.json({ data: schedule() }) : Response.json({ code: 'NOT_FOUND', message: 'Schedule not found' }, { status: 404 });
    });
    const base = await schedulePath({ type: 'page', pageType: 'tour', slug: 'fjord' });
    expect(base).toBe('/api/cms/content/page/pg%201/schedule/');
    expect(await scheduleApi.get(base)).toBeNull();
    expect(await scheduleApi.save(base, { publishAt: '2027-01-05T09:00:00.000Z', unpublishAt: null, zone: 'Europe/London' })).toMatchObject({ id: 's1' });
    expect(await scheduleApi.get(base)).toMatchObject({ status: 'pending' });
    await scheduleApi.cancel(base);
    expect(calls.slice(1)).toEqual([
      { method: 'GET', path: '/api/cms/content/page/pg%201/schedule/' },
      { method: 'POST', path: '/api/cms/content/page/pg%201/schedule/', body: { schedule_type: 'one_time', publish_at: '2027-01-05T09:00:00.000Z', timezone: 'Europe/London' } },
      { method: 'GET', path: '/api/cms/content/page/pg%201/schedule/' },
      { method: 'DELETE', path: '/api/cms/content/page/pg%201/schedule/' },
    ]);
    await scheduleApi.save(base, { publishAt: '2027-01-05T09:00:00.000Z', unpublishAt: '2027-02-01T18:00:00.000Z', zone: 'UTC' });
    expect(calls.at(-1)!.body).toEqual({ schedule_type: 'one_time', publish_at: '2027-01-05T09:00:00.000Z', unpublish_at: '2027-02-01T18:00:00.000Z', timezone: 'UTC' });
  });

  it('only a take-down is sent without a publish time; the marks of a list are one request', async () => {
    const calls = stub((url) => (url.pathname.endsWith('/schedules/') ? Response.json({ data: [{ id: 's1', content_type: 'page', content_id: 'p1', content_title: 'Fjord', content: { status: 'draft', slug: 'fjord', page_type: 'tour' }, status: 'pending' }, { id: 's2', content_type: 'page', content_id: 'p2', content_title: 'Gone', content: null, status: 'pending' }], meta: { count: 2, current_page: 1, total_pages: 1 } }) : Response.json({ data: schedule({ status: 'active' }) }, { status: 202 })));
    await scheduleApi.save('/api/cms/content/page/p1/schedule/', { publishAt: null, unpublishAt: '2027-02-01T18:00:00.000Z', zone: 'UTC' });
    expect(calls[0]!.body).toEqual({ schedule_type: 'one_time', unpublish_at: '2027-02-01T18:00:00.000Z', timezone: 'UTC' });
    const marks = await scheduleApi.marks('page');
    expect(calls[1]!.path).toBe('/api/cms/schedules/?page=1&page_size=100&status=upcoming&content_type=page');
    expect([...marks.keys()]).toEqual(['tour/fjord']);
    expect(scheduleApi.pathOf('post', 'p 1')).toBe('/api/cms/content/post/p%201/schedule/');
  });

  it('a refusal keeps what the API said; the list asks for what is to come, a page at a time', async () => {
    const calls = stub((url) => (url.pathname.endsWith('/schedules/') ? Response.json({ data: [], meta: { count: 0, current_page: 1, total_pages: 0 } }) : Response.json({ code: 'REVIEW_OPEN', message: 'This item is in review.' }, { status: 409 })));
    await expect(scheduleApi.save('/api/cms/content/post/p1/schedule/', { publishAt: '2027-01-05T09:00:00.000Z', unpublishAt: null, zone: 'UTC' })).rejects.toBeInstanceOf(CMSApiError);
    await scheduleApi.list({ page: 1 });
    await scheduleApi.list({ page: 2, status: 'failed', type: 'post' });
    expect(calls.slice(1).map((c) => c.path)).toEqual(['/api/cms/schedules/?page=1&page_size=20&status=upcoming', '/api/cms/schedules/?page=2&page_size=20&status=failed&content_type=post']);
  });
});
