// The self-hosted Postiz package (deploy/postiz): rules a reviewer should not have to re-check by eye.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const dir = new URL('../deploy/postiz/', import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), 'utf8');
const compose = read('docker-compose.yml');
const runbook = read('RUNBOOK.md');

test('every image is pinned to a version, never latest or a bare name', () => {
  const images = [...compose.matchAll(/^\s+image:\s*(\S+)$/gm)].map((m) => m[1]);
  assert.ok(images.length >= 7, `expected the whole stack, found ${images.length} images`);
  for (const image of images) {
    assert.match(image, /:v?\d+\.\d+(\.\d+)?(-[a-z]+)?$/, `${image} is not pinned to a version`);
  }
});

test('only Caddy listens beyond loopback', () => {
  const ports = [...compose.matchAll(/^\s+- "([^"]*:\d+)"$/gm)].map((m) => m[1]);
  assert.deepEqual(ports.filter((p) => !p.startsWith('127.0.0.1:')).sort(), ['443:443', '80:80']);
});

test('the env example carries no secret and deploy.sh refuses an insecure go-live', () => {
  const env = read('env.example');
  for (const name of ['JWT_SECRET', 'POSTGRES_PASSWORD', 'TEMPORAL_DB_PASSWORD', 'LINKEDIN_CLIENT_SECRET']) {
    assert.match(env, new RegExp(`^${name}=$`, 'm'), `${name} must be empty in env.example`);
  }
  const deploy = read('deploy.sh');
  assert.match(deploy, /POSTIZ_URL must start with https/);
  assert.match(deploy, /NOT_SECURED must be false/);
});

test('scripts are executable', () => {
  for (const name of ['deploy.sh', 'backup.sh', 'preflight.sh', 'smoke.sh']) {
    assert.ok(statSync(new URL(name, dir)).mode & 0o100, `${name} is not executable`);
  }
});

test('social provider keys are passed to the postiz service and empty in env.example', () => {
  const env = read('env.example');
  const postizService = compose.match(/^  postiz:\n([\s\S]*?)(?=^  [a-z0-9-]+:|\nvolumes:)/m);
  assert.ok(postizService, 'could not locate postiz service block in docker-compose.yml');
  const block = postizService[1];

  const socialVars = [
    'MASTODON_URL', 'MASTODON_CLIENT_ID', 'MASTODON_CLIENT_SECRET',
    'THREADS_APP_ID', 'THREADS_APP_SECRET',
    'FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET',
    'INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET',
    'X_API_KEY', 'X_API_SECRET',
    'X_OAUTH_VERSION', 'X_CLIENT_ID', 'X_CLIENT_SECRET',
    'DISABLE_X_ANALYTICS',
  ];

  for (const name of socialVars) {
    assert.match(
      block,
      new RegExp(`^\\s+${name}:\\s*"\\$\\{${name}:-\\}"$`, 'm'),
      `${name} must appear as "\${${name}:-}" on the postiz service in docker-compose.yml`
    );
    assert.match(env, new RegExp(`^${name}=$`, 'm'), `${name} must be empty in env.example`);
  }
  assert.match(env, /single quotes/i, 'env.example must note single-quoting values for shell sourcing');
});

test('the runbook gives the founder every value to paste, the cost and the cutover order', () => {
  for (const value of [
    'https://social.aigovops-foundation.com/integrations/social/linkedin',
    'https://social.aigovops-foundation.com/integrations/social/linkedin-page',
    'https://social.aigovops-foundation.com/integrations/social/mastodon',
    'https://social.aigovops-foundation.com/integrations/social/threads',
    'https://social.aigovops-foundation.com/integrations/social/facebook',
    'https://social.aigovops-foundation.com/integrations/social/instagram',
    'https://social.aigovops-foundation.com/integrations/social/instagram-standalone',
    'https://social.aigovops-foundation.com/integrations/social/x',
    'https://social.aigovops-foundation.com/api',
    'POSTIZ_API_URL', 'POSTIZ_API_KEY',
    'Share on LinkedIn', 'Sign In with LinkedIn using OpenID Connect', 'Advertising API',
    'openid', 'profile', 'w_member_social', 'r_basicprofile',
    'rw_organization_admin', 'w_organization_social', 'r_organization_social',
    '### FOUNDER: Mastodon', '### FOUNDER: Threads',
    '### FOUNDER: Facebook and Instagram', '### FOUNDER: X',
    'POST /api/v1/apps', 'write:statuses write:media profile', 'https://mastodon.social',
    'prepaid credits',
    '## Monthly cost', '$24', '## Backup', '## Upgrade',
  ]) {
    assert.ok(runbook.includes(value), `RUNBOOK.md is missing: ${value}`);
  }
  const order = ['### 3. Deploy', '### 6. FOUNDER: connect LinkedIn', 'mode `draft`', 'approve one real test post', 'cancel the cloud plan'];
  const at = order.map((s) => runbook.indexOf(s));
  assert.ok(at.every((i) => i >= 0), 'a cutover step is missing');
  assert.deepEqual(at, [...at].sort((a, b) => a - b), 'cutover steps are out of order');
  const tag = compose.match(/postiz-app:(v[\d.]+)/)[1];
  assert.ok(runbook.includes(tag), `RUNBOOK.md does not name the pinned Postiz tag ${tag}`);
});
