// SessionEnd capture hook: opts in via config, appends candidate lines to inbox.md, never writes win or learning lines,
// deduplicates by URL, tracks last-run in $CAREER_HOME and never fails a session.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const hookScript = join(root, 'hooks', 'hook.mjs');
const readJson = (rel) => JSON.parse(readFileSync(join(root, rel), 'utf8'));

const dirs = [];
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function makeEnv() {
  const base = mkdtempSync(join(tmpdir(), 'career-hook-'));
  dirs.push(base);
  const home = join(base, 'home');
  const careerHome = join(base, 'config');
  const folder = join(base, 'career');
  const bin = join(base, 'bin');
  const log = join(base, 'gh-calls.jsonl');
  mkdirSync(home, { recursive: true });
  mkdirSync(careerHome, { recursive: true });
  mkdirSync(folder, { recursive: true });
  mkdirSync(bin, { recursive: true });

  const ghStub = join(bin, 'gh');
  writeFileSync(
    ghStub,
    `#!${process.execPath}
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
if (process.env.GH_STUB_LOG) appendFileSync(process.env.GH_STUB_LOG, JSON.stringify(args) + '\\n');
const release = process.env.GH_STUB_RELEASE;
while (release && !existsSync(release)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
if (args[0] === 'api' && process.env.GH_STUB_API_STAMP_PATH) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1100);
  const stamp = new Date().toISOString().replace(/\\.\\d{3}Z$/, 'Z') + '\\n';
  writeFileSync(process.env.GH_STUB_API_STAMP_PATH, stamp);
}
if (args[0] === 'api' && process.env.GH_STUB_API_EXIT) process.exit(Number(process.env.GH_STUB_API_EXIT));
const exitCode = Number(process.env.GH_STUB_EXIT ?? '0');
if (exitCode !== 0) {
  process.stderr.write(process.env.GH_STUB_STDERR ?? 'offline\\n');
  process.exit(exitCode);
}
if (process.env.GH_STUB_RAW !== undefined) {
  process.stdout.write(process.env.GH_STUB_RAW);
  process.exit(0);
}
const fixtures = JSON.parse(readFileSync(process.env.GH_STUB_FIXTURES, 'utf8'));
if (args[0] === 'api') {
  const vars = {};
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '-f' && args[i + 1]) {
      const eq = args[i + 1].indexOf('=');
      if (eq > 0) vars[args[i + 1].slice(0, eq)] = args[i + 1].slice(eq + 1);
    }
  }
  if (vars.before !== undefined) {
    const page = fixtures.prReviewPages?.[vars.id + ':' + vars.before];
    if (!page || page.errorExit) process.exit(Number(page?.errorExit ?? 1));
    process.stdout.write(JSON.stringify({ data: { node: { reviews: page } } }));
  } else if (fixtures.reviewSearchPages) {
    const page = fixtures.reviewSearchPages[vars.after ?? ''];
    if (!page || page.errorExit) process.exit(Number(page?.errorExit ?? 1));
    process.stdout.write(JSON.stringify({ data: { search: page } }));
  } else {
    process.stdout.write(JSON.stringify({ data: { search: { nodes: fixtures.reviews ?? [] } } }));
  }
}
else {
  const items = (args[1] === 'prs' ? fixtures.prs : args.includes('--assignee') ? fixtures.assignedIssues : fixtures.authoredIssues) ?? [];
  if (process.env.GH_STUB_WINDOWS) {
    // As GitHub: the items closed or merged in the window \`A..B\`, at most --limit of them.
    const window = args[args.findIndex((arg) => arg === '--merged-at' || arg === '--closed') + 1] ?? '';
    const [from, to = Infinity] = window.replace('>=', '').split('..').map(Date.parse);
    // From the GH_STUB_FAIL_SEARCH th search on, searches fail, as gh does when rate-limited or offline.
    const searches = readFileSync(process.env.GH_STUB_LOG, 'utf8').split('\\n').filter((line) => line.startsWith('["search"')).length;
    if (process.env.GH_STUB_FAIL_SEARCH && searches >= Number(process.env.GH_STUB_FAIL_SEARCH)) process.exit(1);
    const within = items.filter(({ closedAt }) => Date.parse(closedAt) >= from && Date.parse(closedAt) <= to);
    process.stdout.write(JSON.stringify(within.slice(0, Number(args[args.indexOf('--limit') + 1]))));
  } else process.stdout.write(JSON.stringify(items));
}
`,
  );
  chmodSync(ghStub, 0o755);

  const fixturesPath = join(base, 'fixtures.json');
  writeFileSync(fixturesPath, JSON.stringify({ prs: [], assignedIssues: [], authoredIssues: [] }));

  return { base, home, careerHome, folder, bin, log, fixturesPath };
}

function readCalls(logPath) {
  if (!existsSync(logPath)) return [];
  return readFileSync(logPath, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

function runHook(ctx, args = ['--host', 'claude-code'], extraEnv = {}, stdin = '{}') {
  return spawnSync(process.execPath, [hookScript, ...args], {
    env: {
      PATH: `${ctx.bin}:${process.env.PATH ?? ''}`,
      // A fixed zone, so a candidate's local date is the same on every machine; a test that needs another sets its own.
      TZ: 'UTC',
      HOME: ctx.home,
      CAREER_HOME: ctx.careerHome,
      GH_STUB_LOG: ctx.log,
      GH_STUB_FIXTURES: ctx.fixturesPath,
      ...extraEnv,
    },
    input: stdin,
    timeout: extraEnv.GH_STUB_RELEASE ? 5000 : undefined,
    encoding: 'utf8',
  });
}

test('does nothing when career config is missing', () => {
  const ctx = makeEnv();
  writeFileSync(
    ctx.fixturesPath,
    JSON.stringify({
      prs: [{ url: 'https://github.com/acme/web/pull/1', title: 'Ship checkout', closedAt: '2026-12-16T10:00:00Z', repository: { nameWithOwner: 'acme/web' } }],
    }),
  );

  for (const [host, expectedStdout] of [['claude-code', ''], ['codex', ''], ['antigravity', '{"decision":"stop"}']]) {
    const res = runHook(ctx, ['--host', host]);
    assert.equal(res.status, 0, `${host}: ${res.stderr}`);
    assert.equal(res.stdout, expectedStdout, host);
  }
  assert.deepEqual(readCalls(ctx.log), []);
  assert.equal(existsSync(join(ctx.folder, 'inbox.md')), false);
  assert.equal(existsSync(join(ctx.careerHome, 'last-run')), false);
});

test('does nothing when capture is false or omitted', () => {
  const ctx = makeEnv();
  writeFileSync(
    ctx.fixturesPath,
    JSON.stringify({
      prs: [{ url: 'https://github.com/acme/web/pull/2', title: 'Fix cache', closedAt: '2026-12-16T10:00:00Z', repository: { nameWithOwner: 'acme/web' } }],
    }),
  );

  for (const config of [{ folder: ctx.folder }, { folder: ctx.folder, capture: false }]) {
    writeFileSync(join(ctx.careerHome, 'config.json'), JSON.stringify(config));
    const res = runHook(ctx);
    assert.equal(res.status, 0, res.stderr);
  }
  assert.deepEqual(readCalls(ctx.log), []);
  assert.equal(existsSync(join(ctx.folder, 'inbox.md')), false);
  assert.equal(existsSync(join(ctx.careerHome, 'last-run')), false);
});

function runCapture(ctx, args = ['--host', 'claude-code'], extraEnv, stdin) {
  return runHook(ctx, [...args, '--capture'], extraEnv, stdin);
}

async function waitFor(ready) {
  const deadline = Date.now() + 20_000;
  while (!ready()) {
    assert.ok(Date.now() < deadline, 'Timed out waiting for background capture');
    await delay(25);
  }
}

async function waitForInbox(ctx, expected) {
  const path = join(ctx.folder, 'inbox.md');
  await waitFor(() => existsSync(path) && readFileSync(path, 'utf8').includes(expected)
    && !existsSync(join(ctx.careerHome, 'capture.lock')));
}

function captureFixture() {
  const ctx = makeEnv();
  writeFileSync(join(ctx.careerHome, 'config.json'), JSON.stringify({ folder: ctx.folder, capture: true }));
  writeFileSync(ctx.fixturesPath, JSON.stringify({
    prs: [{ url: 'https://github.com/acme/web/pull/37', title: 'Ship checkout', closedAt: '2026-12-16T10:00:00Z' }],
  }));
  return ctx;
}

test('session end returns while gh is blocked and capture finishes after release', async () => {
  const ctx = captureFixture();
  const release = join(ctx.base, 'release');
  const res = runHook(ctx, undefined, { GH_STUB_RELEASE: release });
  assert.equal(res.status, 0, res.stderr);
  await waitFor(() => existsSync(ctx.log));
  assert.equal(existsSync(join(ctx.folder, 'inbox.md')), false);
  writeFileSync(release, '');
  await waitForInbox(ctx, '- 2026-12-16 [pr] Ship checkout (https://github.com/acme/web/pull/37)\n');
});

test('capture leaves a fresh lock alone and recovers a stale lock', () => {
  const ctx = captureFixture();
  const lock = join(ctx.careerHome, 'capture.lock');
  const inbox = join(ctx.folder, 'inbox.md');
  writeFileSync(lock, '123');
  assert.equal(runCapture(ctx).status, 0);
  assert.equal(existsSync(inbox), false);
  assert.equal(readFileSync(lock, 'utf8'), '123');

  const stale = new Date(Date.now() - 16 * 60_000);
  utimesSync(lock, stale, stale);
  assert.equal(runCapture(ctx).status, 0);
  assert.equal(readFileSync(inbox, 'utf8'), '# Inbox\n\n## Candidates\n\n- 2026-12-16 [pr] Ship checkout (https://github.com/acme/web/pull/37)\n');
  assert.equal(existsSync(lock), false);
});

test('appends PR and issue candidates to inbox.md and never writes a win line', () => {
  const ctx = makeEnv();
  mkdirSync(join(ctx.folder, 'wins'), { recursive: true });
  writeFileSync(join(ctx.careerHome, 'config.json'), JSON.stringify({ folder: ctx.folder, capture: true }));
  writeFileSync(
    ctx.fixturesPath,
    JSON.stringify({
      prs: [
        {
          url: 'https://github.com/acme/web/pull/42',
          title: 'Fix flaky checkout tests',
          closedAt: '2026-12-16T09:30:00Z',
          repository: { nameWithOwner: 'acme/web' },
        },
      ],
      assignedIssues: [
        {
          url: 'https://github.com/acme/api/issues/17',
          title: 'Clarify timeout error message',
          closedAt: '2026-12-16T08:15:00Z',
          repository: { nameWithOwner: 'acme/api' },
        },
      ],
      authoredIssues: [
        {
          url: 'https://github.com/acme/api/issues/17',
          title: 'Clarify timeout error message',
          closedAt: '2026-12-16T08:15:00Z',
          repository: { nameWithOwner: 'acme/api' },
        },
      ],
    }),
  );

  const res = runCapture(ctx);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout, '');

  const inbox = readFileSync(join(ctx.folder, 'inbox.md'), 'utf8');
  assert.equal(
    inbox,
    [
      '# Inbox',
      '',
      '## Candidates',
      '',
      '- 2026-12-16 [issue] acme/api: Clarify timeout error message (https://github.com/acme/api/issues/17)',
      '- 2026-12-16 [pr] acme/web: Fix flaky checkout tests (https://github.com/acme/web/pull/42)',
      '',
    ].join('\n'),
  );
  // A new inbox is owner-only: it quotes review comments of private repositories.
  if (process.platform !== 'win32') assert.equal(statSync(join(ctx.folder, 'inbox.md')).mode & 0o777, 0o600);
  // Must never write Dataview win-line fields or touch wins/.
  assert.doesNotMatch(inbox, /\[(?:kind|effect|part|seen|criterion)::/);
  assert.doesNotMatch(inbox, /\(source:/);
  assert.deepEqual(readdirSync(join(ctx.folder, 'wins')), []);

  const stamp = readFileSync(join(ctx.careerHome, 'last-run'), 'utf8').trim();
  assert.match(stamp, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
});

test('deduplicates by URL across runs and queries gh since the last-run stamp', () => {
  const ctx = makeEnv();
  writeFileSync(join(ctx.careerHome, 'config.json'), JSON.stringify({ folder: ctx.folder, capture: true }));
  writeFileSync(join(ctx.careerHome, 'last-run'), '2026-12-15T12:00:00Z\n');
  writeFileSync(
    join(ctx.folder, 'inbox.md'),
    '# Inbox\n\n## Candidates\n\n- 2026-12-15 [pr] acme/web: Existing PR (https://github.com/acme/web/pull/10)\n',
  );
  if (process.platform !== 'win32') chmodSync(join(ctx.folder, 'inbox.md'), 0o644);
  writeFileSync(
    ctx.fixturesPath,
    JSON.stringify({
      prs: [
        {
          url: 'https://github.com/acme/web/pull/10',
          title: 'Existing PR',
          closedAt: '2026-12-15T12:00:00Z',
          repository: { nameWithOwner: 'acme/web' },
        },
        {
          url: 'https://github.com/acme/web/pull/11',
          title: 'New PR',
          closedAt: '2026-12-16T11:00:00Z',
          repository: { nameWithOwner: 'acme/web' },
        },
      ],
      assignedIssues: [],
      authoredIssues: [],
    }),
  );

  const res = runCapture(ctx);
  assert.equal(res.status, 0, res.stderr);

  const calls = readCalls(ctx.log);
  assert.equal(calls.length, 4);
  for (const call of calls.slice(0, 3)) assert.ok(call.some((arg) => arg.startsWith('2026-12-15T12:00:00Z..')));
  assert.ok(calls[3].includes('q=is:pr author:@me updated:>=2026-12-15T12:00:00Z'));

  const inbox = readFileSync(join(ctx.folder, 'inbox.md'), 'utf8');
  assert.equal(
    inbox,
    [
      '# Inbox',
      '',
      '## Candidates',
      '',
      '- 2026-12-15 [pr] acme/web: Existing PR (https://github.com/acme/web/pull/10)',
      '- 2026-12-16 [pr] acme/web: New PR (https://github.com/acme/web/pull/11)',
      '',
    ].join('\n'),
  );
  if (process.platform !== 'win32') assert.equal(statSync(join(ctx.folder, 'inbox.md')).mode & 0o777, 0o600);
});

test('appends approving reviews with a comment by people who work on the repository as review candidates', () => {
  const ctx = makeEnv();
  writeFileSync(join(ctx.careerHome, 'config.json'), JSON.stringify({ folder: ctx.folder, capture: true }));
  writeFileSync(join(ctx.careerHome, 'last-run'), '2026-12-15T12:00:00Z\n');
  const review = (id, body, submittedAt, type = 'User', authorAssociation = 'MEMBER') => ({
    url: `https://github.com/acme/web/pull/42#pullrequestreview-${id}`, body, submittedAt, authorAssociation, author: { __typename: type },
  });
  writeFileSync(
    ctx.fixturesPath,
    JSON.stringify({
      reviews: [
        {
          title: 'Fix flaky checkout tests',
          repository: { nameWithOwner: 'acme/web' },
          reviews: {
            nodes: [
              review(1, 'Great catch on the race,\nthank you!', '2026-12-16T09:00:00Z'),
              review(2, '', '2026-12-16T09:05:00Z'),
              review(3, 'LGTM from the bot', '2026-12-16T09:10:00Z', 'Bot'),
              review(4, 'Nice work', '2026-12-14T09:00:00Z'),
              review(5, 'x'.repeat(130), '2026-12-16T10:00:00Z'),
              review(6, 'Approved by a stranger', '2026-12-16T10:05:00Z', 'User', 'NONE'),
            ],
          },
        },
      ],
    }),
  );

  assert.equal(runCapture(ctx).status, 0);
  assert.equal(
    readFileSync(join(ctx.folder, 'inbox.md'), 'utf8'),
    [
      '# Inbox',
      '',
      '## Candidates',
      '',
      '- 2026-12-16 [review] acme/web: "Great catch on the race, thank you!" on Fix flaky checkout tests (https://github.com/acme/web/pull/42#pullrequestreview-1)',
      `- 2026-12-16 [review] acme/web: "${'x'.repeat(117)}..." on Fix flaky checkout tests (https://github.com/acme/web/pull/42#pullrequestreview-5)`,
      '',
    ].join('\n'),
  );
});

test('a URL quoted in a candidate line does not hide that URL as a later candidate', () => {
  const ctx = makeEnv();
  writeFileSync(join(ctx.careerHome, 'config.json'), JSON.stringify({ folder: ctx.folder, capture: true }));
  writeFileSync(
    join(ctx.folder, 'inbox.md'),
    '# Inbox\n\n## Candidates\n\n- 2026-12-15 [review] acme/web: "See https://github.com/acme/web/pull/50 next" on Cache (https://github.com/acme/web/pull/42#pullrequestreview-1)\n',
  );
  writeFileSync(
    ctx.fixturesPath,
    JSON.stringify({
      prs: [{ url: 'https://github.com/acme/web/pull/50', title: 'Follow-up', closedAt: '2026-12-16T10:00:00Z', repository: { nameWithOwner: 'acme/web' } }],
    }),
  );

  assert.equal(runCapture(ctx).status, 0);
  assert.match(
    readFileSync(join(ctx.folder, 'inbox.md'), 'utf8'),
    /\n- 2026-12-16 \[pr\] acme\/web: Follow-up \(https:\/\/github\.com\/acme\/web\/pull\/50\)\n$/,
  );
});

test('a failed review query appends PR candidates and recovers the missed reviews on the next run', () => {
  const ctx = makeEnv();
  writeFileSync(join(ctx.careerHome, 'config.json'), JSON.stringify({ folder: ctx.folder, capture: true }));
  writeFileSync(join(ctx.careerHome, 'last-run'), '2026-12-15T12:00:00Z\n');
  writeFileSync(
    ctx.fixturesPath,
    JSON.stringify({
      prs: [{ url: 'https://github.com/acme/web/pull/77', title: 'Ship it', closedAt: '2026-12-16T10:00:00Z', repository: { nameWithOwner: 'acme/web' } }],
      reviews: [
        {
          id: 'PR_77',
          title: 'Ship it',
          repository: { nameWithOwner: 'acme/web' },
          reviews: {
            nodes: [
              {
                url: 'https://github.com/acme/web/pull/77#pullrequestreview-9',
                body: 'Clean rollback plan',
                submittedAt: '2026-12-16T09:00:00Z',
                authorAssociation: 'MEMBER',
                author: { __typename: 'User' },
              },
            ],
          },
        },
      ],
    }),
  );

  assert.equal(runCapture(ctx, ['--host', 'claude-code'], { GH_STUB_API_EXIT: '1' }).status, 0);
  assert.ok(readFileSync(join(ctx.folder, 'inbox.md'), 'utf8').includes('(https://github.com/acme/web/pull/77)'));
  const stampAfterFailure = readFileSync(join(ctx.careerHome, 'last-run'), 'utf8').trim().split('\n');
  assert.equal(stampAfterFailure.length, 2);
  assert.match(stampAfterFailure[0], /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.equal(stampAfterFailure[1], 'reviews=2026-12-15T12:00:00Z');

  // Next run advances PR/issue searches to the new stamp while retrying reviews from the preserved checkpoint.
  assert.equal(runCapture(ctx).status, 0);
  const calls = readCalls(ctx.log);
  assert.equal(calls.length, 8);
  assert.ok(calls[4].some((arg) => arg.startsWith(`${stampAfterFailure[0]}..`)));
  assert.ok(calls[7].includes('q=is:pr author:@me updated:>=2026-12-15T12:00:00Z'));
  const inbox = readFileSync(join(ctx.folder, 'inbox.md'), 'utf8');
  assert.ok(inbox.includes('Clean rollback plan'));
  assert.ok(inbox.includes('(https://github.com/acme/web/pull/77#pullrequestreview-9)'));
  assert.match(readFileSync(join(ctx.careerHome, 'last-run'), 'utf8').trim(), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
});

test('paginates search and per-PR review pages, and preserves the review checkpoint on a partial page failure', () => {
  const ctx = makeEnv();
  writeFileSync(join(ctx.careerHome, 'config.json'), JSON.stringify({ folder: ctx.folder, capture: true }));
  writeFileSync(join(ctx.careerHome, 'last-run'), '2026-12-15T12:00:00Z\n');
  const mkReview = (pr, id, body, submittedAt) => ({
    url: `https://github.com/acme/web/pull/${pr}#pullrequestreview-${id}`,
    body,
    submittedAt,
    authorAssociation: 'MEMBER',
    author: { __typename: 'User' },
  });
  writeFileSync(
    ctx.fixturesPath,
    JSON.stringify({
      reviewSearchPages: {
        '': {
          pageInfo: { hasNextPage: true, endCursor: 'search-p2' },
          nodes: [
            {
              id: 'PR_1',
              title: 'First PR',
              repository: { nameWithOwner: 'acme/web' },
              reviews: {
                pageInfo: { hasPreviousPage: true, startCursor: 'rev-older' },
                nodes: [mkReview(1, 2, '', '2026-12-16T09:10:00Z')],
              },
            },
          ],
        },
        'search-p2': {
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: [
            {
              id: 'PR_2',
              title: 'Second PR',
              repository: { nameWithOwner: 'acme/web' },
              reviews: {
                pageInfo: { hasPreviousPage: false, startCursor: null },
                nodes: [mkReview(2, 1, 'Second search page praise', '2026-12-16T10:00:00Z')],
              },
            },
          ],
        },
      },
      prReviewPages: {
        'PR_1:rev-older': {
          pageInfo: { hasPreviousPage: false, startCursor: null },
          nodes: [mkReview(1, 1, 'Earlier review page praise', '2026-12-16T09:00:00Z')],
        },
      },
    }),
  );

  assert.equal(runCapture(ctx).status, 0);
  const inbox = readFileSync(join(ctx.folder, 'inbox.md'), 'utf8');
  assert.ok(inbox.includes('Earlier review page praise'));
  assert.ok(inbox.includes('Second search page praise'));
  assert.match(readFileSync(join(ctx.careerHome, 'last-run'), 'utf8').trim(), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);

  // If a later page fails, the review checkpoint is preserved rather than advancing past missed pages.
  writeFileSync(join(ctx.careerHome, 'last-run'), '2026-12-15T12:00:00Z\n');
  writeFileSync(
    ctx.fixturesPath,
    JSON.stringify({
      reviewSearchPages: {
        '': {
          pageInfo: { hasNextPage: true, endCursor: 'search-p2' },
          nodes: [],
        },
        'search-p2': { errorExit: 1 },
      },
    }),
  );
  assert.equal(runCapture(ctx).status, 0);
  const partialStamp = readFileSync(join(ctx.careerHome, 'last-run'), 'utf8').trim().split('\n');
  assert.equal(partialStamp.length, 2);
  assert.equal(partialStamp[1], 'reviews=2026-12-15T12:00:00Z');
});

test('handles review responses over 1 MiB without hitting ENOBUFS', () => {
  const ctx = makeEnv();
  writeFileSync(join(ctx.careerHome, 'config.json'), JSON.stringify({ folder: ctx.folder, capture: true }));
  writeFileSync(join(ctx.careerHome, 'last-run'), '2026-12-15T12:00:00Z\n');
  const bigBody = 'a'.repeat(120_000);
  const nodes = Array.from({ length: 12 }, (_, i) => ({
    id: `PR_${i}`,
    title: `Big PR ${i}`,
    repository: { nameWithOwner: 'acme/web' },
    reviews: {
      nodes: [
        {
          url: `https://github.com/acme/web/pull/${i}#pullrequestreview-1`,
          body: bigBody,
          submittedAt: '2026-12-16T09:00:00Z',
          authorAssociation: 'MEMBER',
          author: { __typename: 'User' },
        },
      ],
    },
  }));
  writeFileSync(ctx.fixturesPath, JSON.stringify({ reviews: nodes }));

  assert.equal(runCapture(ctx).status, 0);
  const inbox = readFileSync(join(ctx.folder, 'inbox.md'), 'utf8');
  assert.ok(inbox.includes('(https://github.com/acme/web/pull/11#pullrequestreview-1)'));
  assert.match(readFileSync(join(ctx.careerHome, 'last-run'), 'utf8').trim(), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
});

test('a stale failed review query does not regress a newer successful last-run stamp or leave temp files', () => {
  const ctx = makeEnv();
  writeFileSync(join(ctx.careerHome, 'config.json'), JSON.stringify({ folder: ctx.folder, capture: true }));
  writeFileSync(join(ctx.careerHome, 'last-run'), '2026-12-15T12:00:00Z\n');
  const stampPath = join(ctx.careerHome, 'last-run');

  const res = runCapture(ctx, ['--host', 'claude-code'], {
    GH_STUB_API_EXIT: '1',
    GH_STUB_API_STAMP_PATH: stampPath,
  });
  assert.equal(res.status, 0);
  const stamp = readFileSync(stampPath, 'utf8').trim();
  assert.match(stamp, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.notEqual(stamp, '2026-12-15T12:00:00Z');
  assert.deepEqual(readdirSync(ctx.careerHome).sort(), ['config.json', 'last-run']);
});

test('does nothing and never fails when gh is missing, signed out, offline or returns invalid JSON', () => {
  const ctx = makeEnv();
  writeFileSync(join(ctx.careerHome, 'config.json'), JSON.stringify({ folder: ctx.folder, capture: true }));
  const initialStamp = '2026-12-14T00:00:00Z\n';
  writeFileSync(join(ctx.careerHome, 'last-run'), initialStamp);

  const missingGh = runCapture(ctx, ['--host', 'claude-code'], { PATH: '' });
  assert.equal(missingGh.status, 0);

  const signedOut = runCapture(ctx, ['--host', 'codex'], { GH_STUB_EXIT: '4', GH_STUB_STDERR: 'not logged in\n' });
  assert.equal(signedOut.status, 0);

  const offline = runCapture(ctx, ['--host', 'antigravity'], { GH_STUB_EXIT: '1', GH_STUB_STDERR: 'no route to host\n' });
  assert.equal(offline.status, 0);
  assert.equal(offline.stdout, '');

  const badJson = runCapture(ctx, ['--host', 'claude-code'], { GH_STUB_RAW: 'not-json' });
  assert.equal(badJson.status, 0);

  assert.equal(existsSync(join(ctx.folder, 'inbox.md')), false);
  assert.equal(readFileSync(join(ctx.careerHome, 'last-run'), 'utf8'), initialStamp);
});

test('each host manifest command runs hooks/hook.mjs end-to-end and skips Antigravity subagents', async () => {
  const claudeCmd = readJson('hooks/hooks.json').hooks.SessionEnd[0].hooks[0].command;
  const codexCmd = readJson('hooks/codex.json').hooks.SessionEnd[0].hooks[0].command;
  const agyCmd = readJson('hooks.json')['cedarloom-career'].Stop[0].command;

  const cases = [
    ['claude-code', claudeCmd, { CLAUDE_PLUGIN_ROOT: root }, '{"hook_event_name":"SessionEnd","session_id":"s1"}', ''],
    ['codex', codexCmd, { PLUGIN_ROOT: root }, '{"hook_event_name":"SessionEnd","session_id":"s1"}', ''],
    ['antigravity', agyCmd, {}, '{"hookEventName":"Stop","conversationId":"c1"}', '{"decision":"stop"}'],
  ];

  for (const [host, command, extraEnv, stdin, expectedStdout] of cases) {
    const ctx = makeEnv();
    writeFileSync(join(ctx.careerHome, 'config.json'), JSON.stringify({ folder: ctx.folder, capture: true }));
    writeFileSync(
      ctx.fixturesPath,
      JSON.stringify({
        prs: [{ url: `https://github.com/acme/app/pull/${host.length}`, title: `PR via ${host}`, closedAt: '2026-12-16T10:00:00Z', repository: { nameWithOwner: 'acme/app' } }],
      }),
    );

    const res = spawnSync('sh', ['-c', command], {
      cwd: root,
      env: {
        PATH: `${ctx.bin}:${process.env.PATH ?? ''}`,
        HOME: ctx.home,
        CAREER_HOME: ctx.careerHome,
        GH_STUB_LOG: ctx.log,
        GH_STUB_FIXTURES: ctx.fixturesPath,
        ...extraEnv,
      },
      input: stdin,
      encoding: 'utf8',
    });
    assert.equal(res.status, 0, `${host}: ${res.stderr}`);
    assert.equal(res.stdout, expectedStdout, host);
    await waitForInbox(ctx, `PR via ${host}`);
  }

  // Antigravity subagent stop must skip gh and still allow stopping; the capture, which gets the payload, skips it too.
  const subCtx = makeEnv();
  writeFileSync(join(subCtx.careerHome, 'config.json'), JSON.stringify({ folder: subCtx.folder, capture: true }));
  const subPayload = JSON.stringify({ hookEventName: 'Stop', conversationId: 'sub-1', rootConversationId: 'root-1' });
  assert.equal(runCapture(subCtx, ['--host', 'antigravity'], {}, subPayload).status, 0);
  assert.deepEqual(readCalls(subCtx.log), []);
  const subRes = runHook(subCtx, ['--host', 'antigravity'], {}, subPayload);
  assert.equal(subRes.status, 0);
  assert.equal(subRes.stdout, '{"decision":"stop"}');
});

test('refuses symlinked inbox.md, rejects relative folder and flattens multiline titles', () => {
  // Symlink guard
  const symCtx = makeEnv();
  const outside = join(symCtx.base, 'outside.md');
  writeFileSync(outside, 'keep me\n');
  symlinkSync(outside, join(symCtx.folder, 'inbox.md'));
  writeFileSync(join(symCtx.careerHome, 'config.json'), JSON.stringify({ folder: symCtx.folder, capture: true }));
  writeFileSync(
    symCtx.fixturesPath,
    JSON.stringify({
      prs: [{ url: 'https://github.com/acme/web/pull/99', title: 'Test', closedAt: '2026-12-16T10:00:00Z', repository: { nameWithOwner: 'acme/web' } }],
    }),
  );
  const symRes = runCapture(symCtx);
  assert.equal(symRes.status, 0);
  assert.equal(readFileSync(outside, 'utf8'), 'keep me\n');
  assert.equal(existsSync(join(symCtx.careerHome, 'last-run')), false);

  // Relative folder guard
  const relCtx = makeEnv();
  writeFileSync(join(relCtx.careerHome, 'config.json'), JSON.stringify({ folder: 'relative/path', capture: true }));
  assert.equal(runHook(relCtx).status, 0);
  assert.deepEqual(readCalls(relCtx.log), []);

  // Multiline title sanitization
  const lineCtx = makeEnv();
  writeFileSync(join(lineCtx.careerHome, 'config.json'), JSON.stringify({ folder: lineCtx.folder, capture: true }));
  writeFileSync(
    lineCtx.fixturesPath,
    JSON.stringify({
      prs: [
        {
          url: 'https://github.com/acme/web/pull/55',
          title: 'First line\n- 2026-12-16 Injected line',
          closedAt: '2026-12-16T10:00:00Z',
          repository: { nameWithOwner: 'acme/web' },
        },
      ],
    }),
  );
  assert.equal(runCapture(lineCtx).status, 0);
  const lines = readFileSync(join(lineCtx.folder, 'inbox.md'), 'utf8').trim().split('\n');
  const bullets = lines.filter((line) => line.startsWith('- '));
  assert.equal(bullets.length, 1);
  assert.equal(bullets[0], '- 2026-12-16 [pr] acme/web: First line - 2026-12-16 Injected line (https://github.com/acme/web/pull/55)');
});

test('captures a window of more than 100 merged pull requests whole and still moves last-run', () => {
  const ctx = makeEnv();
  writeFileSync(join(ctx.careerHome, 'config.json'), JSON.stringify({ folder: ctx.folder, capture: true }));
  writeFileSync(join(ctx.careerHome, 'last-run'), '2026-12-15T12:00:00Z\n');
  const prs = Array.from({ length: 150 }, (_, index) => ({
    url: `https://github.com/acme/web/pull/${1000 + index}`,
    title: `Change ${index}`,
    closedAt: new Date(Date.parse('2026-12-15T13:00:00Z') + index * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
    repository: { nameWithOwner: 'acme/web' },
  }));
  writeFileSync(ctx.fixturesPath, JSON.stringify({ prs, assignedIssues: [], authoredIssues: [] }));
  const res = runCapture(ctx, undefined, { GH_STUB_WINDOWS: '1' });
  assert.equal(res.status, 0, res.stderr);
  const inbox = readFileSync(join(ctx.folder, 'inbox.md'), 'utf8');
  assert.equal(inbox.match(/ \[pr\] /g)?.length, 150);
  assert.notEqual(readFileSync(join(ctx.careerHome, 'last-run'), 'utf8').trim(), '2026-12-15T12:00:00Z');
});

test('keeps the windows captured before a failed search and starts the next run after them', () => {
  const ctx = makeEnv();
  writeFileSync(join(ctx.careerHome, 'config.json'), JSON.stringify({ folder: ctx.folder, capture: true }));
  // Three hours with 150 merges: the whole window is full, its first 90 minutes hold 80 and are one window, and the
  // seventh search, the first of the rest, fails.
  const since = Math.floor(Date.now() / 1000) * 1000 - 3 * 3_600_000;
  const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
  writeFileSync(join(ctx.careerHome, 'last-run'), `${iso(since)}\n`);
  const prs = Array.from({ length: 150 }, (_, index) => ({
    url: `https://github.com/acme/web/pull/${1000 + index}`,
    title: `Change ${index}`,
    closedAt: iso(since + 630_000 + index * 60_000),
    repository: { nameWithOwner: 'acme/web' },
  }));
  writeFileSync(ctx.fixturesPath, JSON.stringify({ prs, assignedIssues: [], authoredIssues: [] }));
  const res = runCapture(ctx, undefined, { GH_STUB_WINDOWS: '1', GH_STUB_FAIL_SEARCH: '7' });
  assert.equal(res.status, 0, res.stderr);
  const stamp = Date.parse(readFileSync(join(ctx.careerHome, 'last-run'), 'utf8').split('\n')[0]);
  assert.ok(Math.abs(stamp - (since + 90 * 60_000)) < 60_000, iso(stamp));
  assert.equal(readFileSync(join(ctx.folder, 'inbox.md'), 'utf8').match(/ \[pr\] /g)?.length, 80);
});

test('reads a second with more than 100 merges whole', () => {
  const ctx = makeEnv();
  writeFileSync(join(ctx.careerHome, 'config.json'), JSON.stringify({ folder: ctx.folder, capture: true }));
  const since = Math.floor(Date.now() / 1000) * 1000 - 3_600_000;
  const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
  writeFileSync(join(ctx.careerHome, 'last-run'), `${iso(since)}\n`);
  const prs = Array.from({ length: 120 }, (_, index) => ({
    url: `https://github.com/acme/web/pull/${1000 + index}`,
    title: `Change ${index}`,
    closedAt: iso(since + 1_800_000),
    repository: { nameWithOwner: 'acme/web' },
  }));
  writeFileSync(ctx.fixturesPath, JSON.stringify({ prs, assignedIssues: [], authoredIssues: [] }));
  const res = runCapture(ctx, undefined, { GH_STUB_WINDOWS: '1' });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(readFileSync(join(ctx.folder, 'inbox.md'), 'utf8').match(/ \[pr\] /g)?.length, 120);
});

test('keeps a second with more than 1,000 merges pending without skipping it', () => {
  const ctx = makeEnv();
  writeFileSync(join(ctx.careerHome, 'config.json'), JSON.stringify({ folder: ctx.folder, capture: true }));
  const since = Math.floor(Date.now() / 1000) * 1000 - 30_000;
  const saturated = since + 10_000;
  const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
  writeFileSync(join(ctx.careerHome, 'last-run'), `${iso(since)}\n`);
  const prs = [
    {
      url: 'https://github.com/acme/web/pull/1',
      title: 'Before burst',
      closedAt: iso(since + 5_000),
      repository: { nameWithOwner: 'acme/web' },
    },
    ...Array.from({ length: 1001 }, (_, index) => ({
      url: `https://github.com/acme/web/pull/${1000 + index}`,
      title: `Burst ${index}`,
      closedAt: iso(saturated),
      repository: { nameWithOwner: 'acme/web' },
    })),
    {
      url: 'https://github.com/acme/web/pull/9999',
      title: 'After burst',
      closedAt: iso(since + 15_000),
      repository: { nameWithOwner: 'acme/web' },
    },
  ];
  writeFileSync(ctx.fixturesPath, JSON.stringify({ prs, assignedIssues: [], authoredIssues: [] }));
  const res = runCapture(ctx, undefined, { GH_STUB_WINDOWS: '1' });
  assert.equal(res.status, 0, res.stderr);
  const inbox = readFileSync(join(ctx.folder, 'inbox.md'), 'utf8');
  assert.equal(inbox.match(/ \[pr\] /g)?.length, 1);
  assert.ok(inbox.includes('(https://github.com/acme/web/pull/1)'));
  const stamp = Date.parse(readFileSync(join(ctx.careerHome, 'last-run'), 'utf8').split('\n')[0]);
  assert.equal(stamp, saturated - 1000, iso(stamp));
});

test('dates a candidate by the local date of its close, as log --from-prs does', () => {
  const ctx = makeEnv();
  writeFileSync(join(ctx.careerHome, 'config.json'), JSON.stringify({ folder: ctx.folder, capture: true }));
  writeFileSync(
    ctx.fixturesPath,
    JSON.stringify({
      prs: [{ url: 'https://github.com/acme/web/pull/7', title: 'Late merge', closedAt: '2026-11-05T03:00:00Z', repository: { nameWithOwner: 'acme/web' } }],
    }),
  );
  const res = runCapture(ctx, ['--host', 'claude-code'], { TZ: 'America/New_York' });
  assert.equal(res.status, 0, res.stderr);
  assert.match(readFileSync(join(ctx.folder, 'inbox.md'), 'utf8'), /^- 2026-11-04 \[pr\] acme\/web: Late merge/m);
});

test('Antigravity, which runs the hook after every turn, captures at most once in five minutes', async () => {
  const ctx = makeEnv();
  writeFileSync(join(ctx.careerHome, 'config.json'), JSON.stringify({ folder: ctx.folder, capture: true }));
  writeFileSync(join(ctx.careerHome, 'last-run'), `${new Date(Date.now() - 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z')}\n`);
  const res = runHook(ctx, ['--host', 'antigravity'], {}, '{"hookEventName":"Stop","conversationId":"c1"}');
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout, '{"decision":"stop"}');
  assert.deepEqual(readCalls(ctx.log), []);
  writeFileSync(join(ctx.careerHome, 'last-run'), `${new Date(Date.now() - 6 * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z')}\n`);
  runHook(ctx, ['--host', 'antigravity'], {}, '{"hookEventName":"Stop","conversationId":"c1"}');
  await waitFor(() => existsSync(join(ctx.careerHome, 'last-run')) && existsSync(ctx.log) && !existsSync(join(ctx.careerHome, 'capture.lock')));
});
