/**
 * Shows a form's ending on the page it was sent to (spec 080 step 2, shared/loomwork/form-result.ts). The form keeps
 * the ending in sessionStorage and goes to the page with a full load; once the app has hydrated, and only when an
 * entry is waiting, the reader is fetched: it shows the result at the top of <main> and removes it from storage.
 * Nothing is rendered on the server, so cached pages stay as they are. The panel belongs to the page the respondent
 * landed on: a client-side navigation to another page takes it away (a <main> that Vue reuses would keep it).
 */
import { clearFormResult, mountFormResult } from '../../shared/loomwork/form-result';

export default defineNuxtPlugin(() => {
  onNuxtReady(() => mountFormResult());
  useRouter().afterEach((to, from) => {
    if (to.path !== from.path) clearFormResult();
  });
});
