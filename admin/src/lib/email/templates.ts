/**
 * Transactional email templates: plain, accessible HTML (one column, real
 * text, a button that is also printed as a link) and a text version. No
 * images, no tracking. Colors are the Loomwork brand tokens (brand/tokens.json;
 * a test keeps them in step).
 */
export const BRAND = {
  ink: '#15172B',
  indigo: '#3B4CCA',
  saffron: '#E8A33D',
  linen: '#F6F4EF',
  muted: '#555A6E',
  border: '#E4E1D8',
  white: '#FFFFFF',
} as const;

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const FONT = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const DISPLAY = "'Space Grotesk', Inter, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Subjects and headers are one line */
const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, ' ').trim();

interface Layout {
  title: string;
  preheader: string;
  heading: string;
  /** Paragraphs of plain text (escaped here) */
  intro: string[];
  button: { label: string; url: string };
  /** Paragraphs after the button */
  after: string[];
}

function html(l: Layout): string {
  const p = (t: string) =>
    `<p style="margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:24px;color:${BRAND.ink};">${escapeHtml(t)}</p>`;
  const small = (t: string) =>
    `<p style="margin:0 0 12px;font-family:${FONT};font-size:14px;line-height:20px;color:${BRAND.muted};">${t}</p>`;
  const href = escapeHtml(l.button.url);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(l.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:${BRAND.linen};">
<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(l.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${BRAND.linen};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td style="padding:0 0 16px;font-family:${DISPLAY};font-size:20px;font-weight:700;color:${BRAND.ink};">Loomwork</td></tr>
<tr><td style="background-color:${BRAND.white};border:1px solid ${BRAND.border};border-top:4px solid ${BRAND.saffron};border-radius:8px;padding:32px;">
<h1 style="margin:0 0 16px;font-family:${DISPLAY};font-size:24px;line-height:32px;color:${BRAND.ink};">${escapeHtml(l.heading)}</h1>
${l.intro.map(p).join('\n')}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr>
<td style="border-radius:6px;background-color:${BRAND.indigo};">
<a href="${href}" style="display:inline-block;padding:12px 24px;font-family:${FONT};font-size:16px;font-weight:600;line-height:24px;color:${BRAND.white};text-decoration:none;border-radius:6px;">${escapeHtml(l.button.label)}</a>
</td></tr></table>
${l.after.map(p).join('\n')}
${small('If the button doesn&#39;t work, copy this link into your browser:')}
${small(`<a href="${href}" style="color:${BRAND.indigo};word-break:break-all;">${href}</a>`)}
</td></tr>
<tr><td style="padding:16px 0 0;font-family:${FONT};font-size:12px;line-height:18px;color:${BRAND.muted};">Sent by Loomwork, the open-source headless CMS. You get this email because of an action on your account.</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

function text(l: Layout): string {
  return [l.heading, '', ...l.intro.flatMap((t) => [t, '']), `${l.button.label}: ${l.button.url}`, '', ...l.after.flatMap((t) => [t, '']), '-- ', 'Loomwork'].join('\n');
}

function render(subject: string, l: Layout): RenderedEmail {
  return { subject: oneLine(subject), html: html(l), text: text(l) };
}

const greeting = (name?: string | null) => (name && name.trim() ? `Hi ${oneLine(name)},` : 'Hi,');

function duration(minutes: number): string {
  if (minutes % 60 === 0) {
    const h = minutes / 60;
    return h === 1 ? '1 hour' : `${h} hours`;
  }
  return `${minutes} minutes`;
}

export function passwordResetEmail(input: { url: string; name?: string | null; expiresInMinutes?: number }): RenderedEmail {
  const expires = duration(input.expiresInMinutes ?? 60);
  return render('Reset your Loomwork password', {
    title: 'Reset your password',
    preheader: `Choose a new password. The link works for ${expires}.`,
    heading: 'Reset your password',
    intro: [greeting(input.name), 'Someone asked to reset the password for your Loomwork account. Choose a new one with the button below.'],
    button: { label: 'Reset password', url: input.url },
    after: [
      `The link works for ${expires} and only once.`,
      "If you didn't ask for this, ignore this email: your password stays the same.",
    ],
  });
}

/** Spec 069: a link that signs in once */
export function magicLinkEmail(input: { url: string; name?: string | null; expiresInMinutes?: number }): RenderedEmail {
  const expires = duration(input.expiresInMinutes ?? 15);
  return render('Your Loomwork sign-in link', {
    title: 'Sign in to Loomwork',
    preheader: `The link signs you in. It works for ${expires}, once.`,
    heading: 'Sign in to Loomwork',
    intro: [greeting(input.name), 'Someone asked for a link to sign in to your Loomwork account. Use the button below on the device you asked from.'],
    button: { label: 'Sign in', url: input.url },
    after: [
      `The link works for ${expires} and only once.`,
      "If you didn't ask for this, ignore this email: nobody is signed in without the link.",
    ],
  });
}

/** Spec 069: a super admin turned off someone's two-factor sign-in */
export function twoFactorResetEmail(input: { name?: string | null; by: string; url: string }): RenderedEmail {
  return render('Two-factor sign-in was reset on your Loomwork account', {
    title: 'Two-factor sign-in was reset',
    preheader: 'An administrator turned off two-factor sign-in on your account.',
    heading: 'Two-factor sign-in was reset',
    intro: [
      greeting(input.name),
      `An administrator (${input.by}) turned off two-factor sign-in on your Loomwork account, and you were signed out everywhere.`,
      'Sign in with your password and turn two-factor on again under Profile → Security. Your old authenticator entry and backup codes no longer work.',
    ],
    button: { label: 'Sign in', url: input.url },
    after: ["If you didn't ask for this, tell your administrator and change your password."],
  });
}

export function verificationEmail(input: { url: string; name?: string | null }): RenderedEmail {
  return render('Verify your email for Loomwork', {
    title: 'Verify your email',
    preheader: 'Confirm this address for your Loomwork account.',
    heading: 'Verify your email',
    intro: [greeting(input.name), 'Confirm that this is your email address for your Loomwork account.'],
    button: { label: 'Verify email', url: input.url },
    after: ["If you didn't create a Loomwork account, ignore this email."],
  });
}

const ROLE_LABELS: Record<string, string> = { OWNER: 'Owner', ADMIN: 'Admin', EDITOR: 'Editor', VIEWER: 'Viewer' };

export function roleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role.charAt(0).toUpperCase() + role.slice(1).toLowerCase();
}

function longDate(date: Date): string {
  return new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(date);
}

export function invitationEmail(input: {
  url: string;
  tenantName: string;
  inviterName?: string | null;
  inviterEmail?: string | null;
  role: string;
  expiresAt: Date;
}): RenderedEmail {
  const inviter = oneLine(input.inviterName?.trim() || input.inviterEmail?.trim() || 'Someone');
  const tenant = oneLine(input.tenantName);
  const role = roleLabel(input.role);
  const byline = input.inviterName?.trim() && input.inviterEmail ? `${inviter} (${input.inviterEmail})` : inviter;
  return render(`${inviter} invited you to ${tenant} on Loomwork`, {
    title: `Join ${tenant} on Loomwork`,
    preheader: `${inviter} invited you to ${tenant} as ${role}.`,
    heading: `Join ${tenant} on Loomwork`,
    intro: [`${byline} invited you to join ${tenant} on Loomwork as ${role}.`, 'Accept the invitation to sign in or create your account with this email address.'],
    button: { label: 'Accept invitation', url: input.url },
    after: [
      `The invitation expires on ${longDate(input.expiresAt)}.`,
      "If you weren't expecting it, ignore this email.",
    ],
  });
}
