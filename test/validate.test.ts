import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateApplication, escapeHtml, LIMITS } from '../src/validate.ts';

const good = {
  full_name: 'Jane Writer', email: 'Jane@Example.com', phone: '', location: 'NY, USA',
  affiliation: 'Staten News', role: 'Freelancer', beats: 'Tech',
  portfolio_links: 'https://example.com/a', statement: 'I follow the ethics code and correct errors promptly.',
  identity_consent: 'on', company: '', source: 'Staten-News', publication_url: 'https://example.com'
};

test('valid application is normalised', () => {
  const r = validateApplication(good);
  assert.ok(r.ok && !r.honeypot);
  if (r.ok && !r.honeypot) {
    assert.equal(r.data.email, 'jane@example.com');
    assert.equal(r.data.source, 'staten-news');
    assert.equal(r.data.phone, null);
  }
});
test('honeypot filled -> silent drop', () => {
  const r = validateApplication({ ...good, company: 'Spam Inc' });
  assert.ok(r.ok && r.honeypot);
});
test('missing consent rejected', () => {
  assert.equal(validateApplication({ ...good, identity_consent: undefined }).ok, false);
});
test('bad email rejected', () => {
  for (const e of ['nope', 'a@b', 'a b@c.com', '<x>@c.com']) assert.equal(validateApplication({ ...good, email: e }).ok, false, e);
});
test('oversize fields rejected', () => {
  assert.equal(validateApplication({ ...good, statement: 'x'.repeat(LIMITS.statement + 1) }).ok, false);
  assert.equal(validateApplication({ ...good, full_name: 'x'.repeat(121) }).ok, false);
});
test('non-string / non-object rejected', () => {
  assert.equal(validateApplication({ ...good, full_name: { a: 1 } }).ok, false);
  assert.equal(validateApplication(null).ok, false);
  assert.equal(validateApplication([]).ok, false);
});
test('bad URL scheme rejected', () => {
  assert.equal(validateApplication({ ...good, publication_url: 'javascript:alert(1)' }).ok, false);
});
test('invalid source becomes null, not an error', () => {
  const r = validateApplication({ ...good, source: '<script>' });
  assert.ok(r.ok && !r.honeypot && r.data.source === null);
});
test('XSS payload is escaped', () => {
  const p = '<img src=x onerror=alert(1)>"\'&';
  const out = escapeHtml(p);
  assert.equal(out, '&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&amp;');
});
