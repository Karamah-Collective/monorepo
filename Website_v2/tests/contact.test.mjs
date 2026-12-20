// Contract between the site's forms (public/assets/js/site.js) and functions/api/contact.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost } from '../functions/api/contact.js';
import { onRequestGet as team } from '../functions/api/team.js';

const env = { TURNSTILE_SECRET_KEY: 'secret', BREVO_API_KEY: 'key' };
const request = (body) => new Request('https://karamahcollective.com/api/contact', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const valid = () => ({
  name: 'Test Person', email: 'Test@Example.com', topic: 'Janazah Initiative', message: 'Hello',
  _hp: '', _started: Date.now() - 5000, turnstileToken: 'token',
});

function mockFetch(t, { turnstile = true } = {}) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).includes('turnstile')) return Response.json({ success: turnstile });
    if (String(url).includes('brevo')) return Response.json({ messageId: 'm1' });
    return new Response('not mocked', { status: 500 });
  });
  return calls;
}

test('a complete submission is verified, emailed with the topic as subject, and reported as sent', async (t) => {
  const calls = mockFetch(t);
  const res = await onRequestPost({ request: request(valid()), env });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.success, true);
  const mail = JSON.parse(calls.find((c) => c.url.includes('brevo')).init.body);
  assert.equal(mail.subject, 'Janazah Initiative');
  assert.equal(mail.replyTo.email, 'test@example.com');
  assert.match(mail.textContent, /Hello/);
});

test('the honeypot field blocks the submission before anything is sent', async (t) => {
  const calls = mockFetch(t);
  const res = await onRequestPost({ request: request({ ...valid(), _hp: 'bot' }), env });
  assert.equal(res.status, 403);
  assert.equal(calls.length, 0);
});

test('a submission faster than a person could type is refused', async (t) => {
  mockFetch(t);
  const res = await onRequestPost({ request: request({ ...valid(), _started: Date.now() }), env });
  assert.equal(res.status, 403);
});

test('a failed Turnstile check is refused and no email is sent', async (t) => {
  const calls = mockFetch(t, { turnstile: false });
  const res = await onRequestPost({ request: request(valid()), env });
  assert.equal(res.status, 403);
  assert.ok(!calls.some((c) => c.url.includes('brevo')));
});

test('missing required fields and bad emails are rejected', async (t) => {
  mockFetch(t);
  assert.equal((await onRequestPost({ request: request({ ...valid(), message: '' }), env })).status, 400);
  assert.equal((await onRequestPost({ request: request({ ...valid(), email: 'nope' }), env })).status, 400);
});

test('team endpoint reports unavailable without a database instead of inventing people', async () => {
  const res = await team({ env: {} });
  const body = await res.json();
  assert.equal(body.success, false);
  assert.deepEqual(body.people, []);
});
