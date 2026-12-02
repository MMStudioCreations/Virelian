import { validateApplication, escapeHtml, type CleanApplication } from './validate';

export interface Env {
  DB: D1Database;
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  ADMIN_EMAIL?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  SMTP_SECURE?: string;
  SMTP_FROM?: string;
  REGISTRY_TEAM_EMAIL?: string;
  ADMIN_TOKEN?: string;
  SEND_DECISION_EMAILS?: string;
  IP_SALT?: string;
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

function isAuthorized(request: Request, env: Env): boolean {
  if (!env.ADMIN_TOKEN) {
    return false;
  }

  const authHeader = request.headers.get('Authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  return token.length > 0 && token === env.ADMIN_TOKEN;
}

const MAX_BODY_BYTES = 16 * 1024;
const MAX_PER_IP_PER_HOUR = 3;
const MAX_PER_EMAIL_PER_DAY = 2;

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// The single credential ID format for all new records: VRL- followed by 8 uppercase hex characters.
function createCredentialId(): string {
  const value = crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  return `VRL-${value}`;
}

async function sendApplicationEmails(data: CleanApplication, env: Env): Promise<void> {
  if (!env.RESEND_API_KEY || !env.MAIL_FROM || !env.ADMIN_EMAIL) {
    console.warn('Application email skipped: missing mail config');
    return;
  }
  const e = escapeHtml;
  const subjectName = data.full_name.replace(/[\r\n]+/g, ' ').slice(0, 80);
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: env.MAIL_FROM,
        to: [env.ADMIN_EMAIL],
        subject: `New Virelian Application — ${subjectName}`,
        html: `
    <h2>New Application Submitted</h2>
    <p><strong>Name:</strong> ${e(data.full_name)}</p>
    <p><strong>Email:</strong> ${e(data.email)}</p>
    <p><strong>Phone:</strong> ${e(data.phone || 'N/A')}</p>
    <p><strong>Location:</strong> ${e(data.location)}</p>
    <p><strong>Affiliation:</strong> ${e(data.affiliation)}</p>
    <p><strong>Role:</strong> ${e(data.role)}</p>
    <p><strong>Beats:</strong> ${e(data.beats)}</p>
    <p><strong>Publication / newsletter URL:</strong> ${e(data.publication_url || 'N/A')}</p>
    <p><strong>Source:</strong> ${e(data.source || 'direct')}</p>
    <p><strong>Live video identity check consent:</strong> yes</p>
    <p><strong>Portfolio:</strong></p>
    <p style="white-space:pre-wrap">${e(data.portfolio_links)}</p>
    <p><strong>Statement:</strong></p>
    <p style="white-space:pre-wrap">${e(data.statement)}</p>
  `
      })
    });
  } catch (error) {
    console.error('Resend email failed:', error);
  }
}

async function sendDecisionEmail(
  env: Env,
  type: 'approved' | 'rejected',
  applicant: { email: string; full_name: string },
  details: { credentialId?: string; verifyLink?: string }
): Promise<void> {
  if (env.SEND_DECISION_EMAILS !== 'true') {
    return;
  }

  if (!env.RESEND_API_KEY || !env.MAIL_FROM || !applicant.email) {
    console.warn('Decision email skipped due to missing config or recipient');
    return;
  }

  const approvedHtml = `
    <h2>Your Virelian application has been approved</h2>
    <p>Hello ${escapeHtml(applicant.full_name)},</p>
    <p>Congratulations—your application has been approved.</p>
    <p><strong>Credential ID:</strong> ${escapeHtml(details.credentialId)}</p>
    <p>You can verify your credential here: <a href="${escapeHtml(details.verifyLink)}">${escapeHtml(details.verifyLink)}</a></p>
  `;

  const rejectedHtml = `
    <h2>Update on your Virelian application</h2>
    <p>Hello ${escapeHtml(applicant.full_name)},</p>
    <p>Thank you for applying to Virelian. At this time, we are unable to approve your application.</p>
    <p>You may apply again in the future with additional supporting information.</p>
  `;

  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: env.MAIL_FROM,
        to: [applicant.email],
        subject:
          type === 'approved' ? 'Your Virelian application is approved' : 'Your Virelian application status update',
        html: type === 'approved' ? approvedHtml : rejectedHtml
      })
    });
  } catch (error) {
    console.error(`Resend ${type} email failed:`, error);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/api/health') {
      return json({ ok: true });
    }

    if (request.method === 'GET' && url.pathname === '/api/registry') {
      const { results } = await env.DB.prepare(`
        SELECT credential_id, affiliation, role, beats, reviewed_at
        FROM applications
        WHERE status='approved' AND credential_id IS NOT NULL
        ORDER BY reviewed_at DESC
        LIMIT 500
      `).all();

      return json({ ok: true, results: results || [] });
    }

    if (request.method === 'GET' && url.pathname === '/api/registry/verify') {
      const credentialId = (url.searchParams.get('credential_id') || '').trim();

      if (!credentialId) {
        return json({ ok: true, found: false });
      }

      const result = await env.DB.prepare(`
        SELECT credential_id, status, reviewed_at, affiliation, role, beats
        FROM applications
        WHERE credential_id=? AND status='approved'
        LIMIT 1
      `)
        .bind(credentialId)
        .first();

      if (!result) {
        return json({ ok: true, found: false });
      }

      return json({ ok: true, found: true, record: result });
    }

    if (request.method === 'POST' && url.pathname === '/api/apply') {
      const declared = Number(request.headers.get('content-length') || 0);
      if (declared > MAX_BODY_BYTES) {
        return json({ ok: false, error: 'Request too large.' }, 413);
      }
      const bodyText = await request.text();
      if (bodyText.length > MAX_BODY_BYTES) {
        return json({ ok: false, error: 'Request too large.' }, 413);
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(bodyText);
      } catch {
        return json({ ok: false, error: 'Invalid request.' }, 400);
      }

      const result = validateApplication(parsed);
      if (!result.ok) {
        return json({ ok: false, error: result.error }, 400);
      }
      if (result.honeypot) {
        // Bots get a plausible success and nothing is stored or emailed.
        return json({ ok: true, application_id: crypto.randomUUID() });
      }
      const data = result.data;

      // Rate limit per IP (hashed) and per email, counted from stored applications in D1.
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      const ipHash = await sha256Hex(`${env.IP_SALT || 'virelian-ip-v1'}:${ip}`);
      const hourAgo = new Date(Date.now() - 3600_000).toISOString();
      const dayAgo = new Date(Date.now() - 86400_000).toISOString();
      try {
        const perIp = await env.DB.prepare('SELECT COUNT(*) AS n FROM applications WHERE ip_hash=? AND created_at>?')
          .bind(ipHash, hourAgo)
          .first<{ n: number }>();
        const perEmail = await env.DB.prepare('SELECT COUNT(*) AS n FROM applications WHERE email=? AND created_at>?')
          .bind(data.email, dayAgo)
          .first<{ n: number }>();
        if ((perIp?.n || 0) >= MAX_PER_IP_PER_HOUR || (perEmail?.n || 0) >= MAX_PER_EMAIL_PER_DAY) {
          return new Response(JSON.stringify({ ok: false, error: 'Too many applications. Please try again later.' }), {
            status: 429,
            headers: { 'Content-Type': 'application/json', 'Retry-After': '3600' }
          });
        }
      } catch (error) {
        console.error('Rate limit check failed:', error);
        return json({ ok: false, error: 'Unable to process the application right now.' }, 500);
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const userAgent = (request.headers.get('User-Agent') || '').slice(0, 300) || null;

      try {
        await env.DB.prepare(`
INSERT INTO applications (
  id, created_at, updated_at, status,
  full_name, email, phone, location, affiliation, beats, role, portfolio_links, statement,
  ip_hash, user_agent, source, publication_url, identity_consent
)
VALUES (?, ?, ?, 'submitted', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`)
          .bind(
            id,
            now,
            now,
            data.full_name,
            data.email,
            data.phone,
            data.location,
            data.affiliation,
            data.beats,
            data.role,
            data.portfolio_links,
            data.statement,
            ipHash,
            userAgent,
            data.source,
            data.publication_url,
            data.identity_consent
          )
          .run();
      } catch (error) {
        console.error('D1 INSERT FAILED:', error);
        return json({ ok: false, error: 'Unable to process the application right now.' }, 500);
      }

      await sendApplicationEmails(data, env);

      return json({
        ok: true,
        application_id: id
      });
    }

    if (url.pathname.startsWith('/api/admin/')) {
      if (!isAuthorized(request, env)) {
        return json({ ok: false, error: 'Unauthorized' }, 401);
      }

      if (request.method === 'GET' && url.pathname === '/api/admin/applications') {
        const requested = (url.searchParams.get('status') || 'submitted').trim();
        const status = ['submitted', 'approved', 'rejected'].includes(requested) ? requested : 'submitted';

        const { results } = await env.DB.prepare(`
          SELECT id, created_at, status, reviewed_at, credential_id, full_name, email, phone, location, affiliation, role, beats, portfolio_links, statement, admin_notes, source, publication_url, identity_consent
          FROM applications
          WHERE status=?
          ORDER BY created_at DESC
          LIMIT 500
        `)
          .bind(status)
          .all();

        return json({ ok: true, results: results || [] });
      }

      if (request.method === 'POST' && url.pathname === '/api/admin/approve') {
        const body = (await request.json()) as { id?: string; admin_notes?: string };
        const id = body?.id?.trim();

        if (!id) {
          return json({ ok: false, error: 'Missing id' }, 400);
        }

        const credentialId = createCredentialId();
        const now = new Date().toISOString();
        const adminNotes = body.admin_notes || null;

        const existing = await env.DB.prepare('SELECT email, full_name FROM applications WHERE id=? LIMIT 1').bind(id).first<{
          email: string;
          full_name: string;
        }>();

        const updateResult = await env.DB.prepare(`
          UPDATE applications
          SET status='approved', reviewed_at=?, updated_at=?, credential_id=?, admin_notes=?
          WHERE id=?
        `)
          .bind(now, now, credentialId, adminNotes, id)
          .run();

        if (!updateResult.success || (updateResult.meta?.changes || 0) === 0) {
          return json({ ok: false, error: 'Application not found' }, 404);
        }

        if (existing?.email) {
          const verifyLink = `${url.origin}/api/registry/verify?credential_id=${encodeURIComponent(credentialId)}`;
          await sendDecisionEmail(env, 'approved', existing, { credentialId, verifyLink });
        }

        return json({ ok: true, id, credential_id: credentialId });
      }

      if (request.method === 'POST' && url.pathname === '/api/admin/reject') {
        const body = (await request.json()) as { id?: string; admin_notes?: string };
        const id = body?.id?.trim();

        if (!id) {
          return json({ ok: false, error: 'Missing id' }, 400);
        }

        const now = new Date().toISOString();
        const adminNotes = body.admin_notes || null;

        const existing = await env.DB.prepare('SELECT email, full_name FROM applications WHERE id=? LIMIT 1').bind(id).first<{
          email: string;
          full_name: string;
        }>();

        const updateResult = await env.DB.prepare(`
          UPDATE applications
          SET status='rejected', reviewed_at=?, updated_at=?, admin_notes=?
          WHERE id=?
        `)
          .bind(now, now, adminNotes, id)
          .run();

        if (!updateResult.success || (updateResult.meta?.changes || 0) === 0) {
          return json({ ok: false, error: 'Application not found' }, 404);
        }

        if (existing?.email) {
          await sendDecisionEmail(env, 'rejected', existing, {});
        }

        return json({ ok: true, id });
      }
    }

    return new Response('Not Found', { status: 404 });
  }
};
