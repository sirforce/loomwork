declare global {
  namespace App {
    interface Locals {
      /** A valid preview cookie is set (and preview is configured). */
      preview: boolean;
      /** The content locale, for <html lang>. */
      lang?: string;
      /** The site's theme (spec 060), set by the root layout load; its attributes go on <html>. */
      theme?: import('#lib/loomwork/theme-head').ThemeHead;
      /** Soft status for pages that render chrome with a not-found body (hooks rewrites the response). */
      httpStatus?: number;
    }
  }
}

export {};
