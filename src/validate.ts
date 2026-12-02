// Pure helpers for /api/apply: validation and escaping. No Worker APIs, so they can be unit tested in Node.

export type CleanApplication = {
  full_name: string;
  email: string;
  phone: string | null;
  location: string;
  affiliation: string;
  role: string;
  beats: string;
  portfolio_links: string;
  publication_url: string | null;
  statement: string;
  source: string | null;
  identity_consent: 1;
};

export type ValidationResult =
  | { ok: true; honeypot: false; data: CleanApplication }
  | { ok: true; honeypot: true }
  | { ok: false; error: string };

export const LIMITS = {
  full_name: 120,
  email: 254,
  phone: 40,
  location: 160,
  affiliation: 200,
  role: 120,
  beats: 300,
  portfolio_links: 2000,
  publication_url: 500,
  statement: 4000
} as const;

const EMAIL_RE = /^[^\s@<>"',;:\\]+@[^\s@<>"',;:\\]+\.[^\s@<>"',;:\\]{2,}$/;
const SOURCE_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clean(value: unknown): string {
  return typeof value === 'string' ? value.replace(CONTROL_RE, '').trim() : '';
}

export function normalizeSource(value: unknown): string | null {
  const s = clean(value).toLowerCase();
  return SOURCE_RE.test(s) ? s : null;
}

export function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function validateApplication(input: unknown): ValidationResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Invalid request.' };
  }
  const raw = input as Record<string, unknown>;

  // Honeypot: bots fill it. Pretend success, store nothing.
  if (clean(raw.company) !== '') {
    return { ok: true, honeypot: true };
  }

  for (const key of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
    const v = raw[key];
    if (v !== undefined && v !== null && typeof v !== 'string') {
      return { ok: false, error: `Invalid value for ${key}.` };
    }
    if (typeof v === 'string' && clean(v).length > LIMITS[key]) {
      return { ok: false, error: `${key} is too long (max ${LIMITS[key]} characters).` };
    }
  }

  const full_name = clean(raw.full_name);
  const email = clean(raw.email).toLowerCase();
  const phone = clean(raw.phone);
  const location = clean(raw.location);
  const affiliation = clean(raw.affiliation);
  const role = clean(raw.role);
  const beats = clean(raw.beats);
  const portfolio_links = clean(raw.portfolio_links);
  const publication_url = clean(raw.publication_url);
  const statement = clean(raw.statement);

  if (full_name.length < 2) return { ok: false, error: 'Please enter your full name.' };
  if (!EMAIL_RE.test(email)) return { ok: false, error: 'Please enter a valid email address.' };
  if (!location) return { ok: false, error: 'Please enter your location.' };
  if (!affiliation) return { ok: false, error: 'Please enter your affiliation.' };
  if (!role) return { ok: false, error: 'Please enter your role.' };
  if (!beats) return { ok: false, error: 'Please enter your primary beats.' };
  if (!portfolio_links) return { ok: false, error: 'Please add portfolio links.' };
  if (statement.length < 20) return { ok: false, error: 'Please write a short statement (at least 20 characters).' };
  if (publication_url && !isHttpUrl(publication_url)) {
    return { ok: false, error: 'Publication / newsletter URL must start with http:// or https://.' };
  }

  const consent = raw.identity_consent;
  if (!(consent === true || consent === 'on' || consent === 'true' || consent === '1' || consent === 1)) {
    return { ok: false, error: 'Please agree to the live video identity check.' };
  }

  return {
    ok: true,
    honeypot: false,
    data: {
      full_name,
      email,
      phone: phone || null,
      location,
      affiliation,
      role,
      beats,
      portfolio_links,
      publication_url: publication_url || null,
      statement,
      source: normalizeSource(raw.source),
      identity_consent: 1
    }
  };
}
