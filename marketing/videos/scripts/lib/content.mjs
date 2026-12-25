/**
 * Pages changed for a recording and put back afterwards (flows 11 to 13): saves through the Admin's content proxy,
 * as the editor makes them, and a restore of the version that was on the site before the recording began.
 */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function pageTools(api, headers, type, slug) {
  const path = `/api/cms/pages/${type}/${slug}/`;
  const json = async (res, what) => {
    if (!res.ok()) throw new Error(`${what}: HTTP ${res.status()} ${(await res.text()).slice(0, 300)}`);
    return res.json();
  };
  const read = async () => (await json(await api.get(`${path}?preview=1`, { headers }), `read ${slug}`)).data;
  const id = async () => (await json(await api.get(`/api/cms/admin/content-items/?type=page&page_type=${type}&slug=${slug}`, { headers }), `find ${slug}`)).data[0].id;
  const versions = async () => (await json(await api.get(`/api/cms/content/page/${await id()}/versions/`, { headers }), `versions of ${slug}`)).data;
  const until = async (test, what) => {
    for (let i = 0; i < 60; i++) {
      if (await test()) return;
      await wait(500);
    }
    throw new Error(`${slug}: ${what} did not happen`);
  };
  /** Content writes answer 202 and finish in the background: wait for the new version */
  const save = async (data) => {
    const before = (await read()).version;
    await json(await api.patch(path, { headers, data: { base_version: before, ...data } }), `save ${slug}`);
    await until(async () => (await read()).version > before, 'the save');
    return (await read()).version;
  };
  /** Put a version on the site again, as "Restore and publish" does. Nothing is deleted: it becomes a new version */
  const publishVersion = async (n) => {
    const before = (await read()).version;
    await json(await api.post(`/api/cms/content/page/${await id()}/versions/${n}/restore/`, { headers, data: { restore_as: 'published' } }), `restore ${slug}`);
    await until(async () => (await read()).version > before, 'the restore');
  };
  /**
   * The number of the version that is on the site, with nothing saved on top of it. A run that stopped half-way
   * leaves a draft there: what is on the site is then restored over it first.
   */
  const settled = async () => {
    let list = await versions();
    if (!list[0].live) {
      const live = list.find((v) => v.live);
      if (!live) throw new Error(`${slug} is not on the site`);
      await publishVersion(live.version_number);
      list = await versions();
    }
    return list[0].version_number;
  };
  return { read, id, versions, save, publishVersion, settled, until };
}
