// Capture hook: SessionEnd in Claude Code and Codex, Stop (after every turn, at most one capture in five minutes) in Antigravity:
// node hooks/hook.mjs --host <claude-code|codex|antigravity>
// Reads $CAREER_HOME/config.json (default ~/.config/career/config.json). When enabled, starts a detached --capture
// child and returns immediately. The child locks $CAREER_HOME/capture.lock and queries gh for the
// user's merged pull requests, closed issues and approving reviews with a comment on the user's pull requests since
// $CAREER_HOME/last-run, deduplicates by URL against <folder>/inbox.md, appends candidate lines (never win or learning
// lines) and updates $CAREER_HOME/last-run.
// Does nothing when config is missing, capture is not true, gh is missing or signed out, or offline, and never fails
// the session.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  closeSync, constants, fchmodSync, fstatSync, futimesSync, lstatSync, openSync, readFileSync, readSync, renameSync,
  statSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

const DAY_MS = 24 * 60 * 60 * 1000;
const ANTIGRAVITY_GAP_MS = 5 * 60_000;
// A capture renews its lock after each saved window: a lock this old belongs to a capture that crashed.
const LOCK_STALE_MS = 15 * 60_000;
const GH_TIMEOUT_MS = 10_000;
// gh search reads at most 100 items per request inside its timeout; a full answer may have cut some.
const SEARCH_LIMIT = 100;
// A full one-second window is read whole: gh pages up to GitHub's 1,000 results of one search, in a longer timeout.
const SECOND_LIMIT = 1000;
const SECOND_TIMEOUT_MS = 60_000;
const SEARCH_FIELDS = 'url,title,closedAt,repository';
// The searches of one window: merged pull requests, closed issues assigned to the user and closed issues the user opened.
const SEARCHES = [
  ['pr', ['search', 'prs', '--author', '@me', '--merged'], '--merged-at'],
  ['issue', ['search', 'issues', '--assignee', '@me', '--state', 'closed'], '--closed'],
  ['issue', ['search', 'issues', '--author', '@me', '--state', 'closed'], '--closed'],
];

const GH_MAX_BUFFER = 16 * 1024 * 1024;
const INBOX_HEADER = '# Inbox\n\n## Candidates\n\n';
const URL_PATTERN = /^https?:\/\/[^\s()]+$/;
// The URL a candidate line ends with; a URL quoted inside a line's text is no candidate.
const CANDIDATE_URL_PATTERN = /\((https?:\/\/[^\s()]+)\)[ \t\r]*$/gm;
const DATE_PREFIX = /^\d{4}-\d{2}-\d{2}/;
const EXCERPT_CHARS = 120;
// Reviewers who work on the repository; anyone else can approve a public pull request.
const TRUSTED_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
const REVIEWS_QUERY = `query($q: String!, $after: String) {
  search(query: $q, type: ISSUE, first: 25, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { ... on PullRequest { id title repository { nameWithOwner }
      reviews(states: APPROVED, last: 25) {
        pageInfo { hasPreviousPage startCursor }
        nodes { url body submittedAt authorAssociation author { __typename } }
      }
    } }
  }
}`;
const PR_REVIEWS_QUERY = `query($id: ID!, $before: String!) {
  node(id: $id) { ... on PullRequest {
    reviews(states: APPROVED, last: 50, before: $before) {
      pageInfo { hasPreviousPage startCursor }
      nodes { url body submittedAt authorAssociation author { __typename } }
    }
  } }
}`;

const isoSeconds = (date) => date.toISOString().replace(/\.\d{3}Z$/, 'Z');
const cleanText = (value) => (typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim() : '');

function expandHome(raw, home) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed === '~') return home;
  if (trimmed.startsWith('~/')) return join(home, trimmed.slice(2));
  return isAbsolute(trimmed) ? trimmed : null;
}

function readPayload() {
  if (process.stdin.isTTY) return {};
  try {
    const raw = readFileSync(0, 'utf8').trim();
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function readConfig(configDir) {
  try {
    const parsed = JSON.parse(readFileSync(join(configDir, 'config.json'), 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function parseStamp(raw, nowMs) {
  const ts = Date.parse(raw);
  return Number.isFinite(ts) && ts <= nowMs ? new Date(ts) : null;
}

function readLastRun(stampPath, now) {
  const fallback = new Date(now.getTime() - DAY_MS);
  let fd;
  try {
    fd = openSync(stampPath, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    return error?.code === 'ENOENT'
      ? { ok: true, exists: false, since: fallback, reviewsSince: fallback, hasReviewsPending: false }
      : { ok: false };
  }
  try {
    if (!fstatSync(fd).isFile()) return { ok: false };
    const lines = readFileSync(fd, 'utf8').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const nowMs = now.getTime();
    const since = lines[0] ? parseStamp(lines[0], nowMs) ?? fallback : fallback;
    let reviewsSince = since;
    let hasReviewsPending = false;
    for (const line of lines.slice(1)) {
      if (!line.startsWith('reviews=')) continue;
      const parsed = parseStamp(line.slice('reviews='.length), nowMs);
      if (parsed) {
        reviewsSince = parsed;
        hasReviewsPending = true;
      }
      break;
    }
    return { ok: true, exists: true, since, reviewsSince, hasReviewsPending };
  } finally {
    closeSync(fd);
  }
}

function ghSearch(args, timeout = GH_TIMEOUT_MS) {
  const run = spawnSync('gh', args, {
    encoding: 'utf8',
    timeout,
    maxBuffer: GH_MAX_BUFFER,
    killSignal: 'SIGKILL',
    windowsHide: true,
  });
  if (run.error || run.status !== 0) return null;
  try {
    const parsed = JSON.parse(run.stdout);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

// The items closed or merged from `since` to `now`, window by window from the oldest on: a window whose answer is full,
// which may have cut items, is searched again over its earlier half, down to one second, and a full second is read with
// gh's paging up to GitHub's cap of 1,000 results. Yields each finished window's groups and end, and stops at the first
// failed search or second that still fills the 1,000-result cap, so the caller can keep every window finished before it.
function* captureWindows(since, now) {
  let from = since;
  while (from.getTime() <= now.getTime()) {
    let to = now;
    let found;
    for (;;) {
      found = SEARCHES.map(([, args, qualifier]) =>
        ghSearch([...args, qualifier, `${isoSeconds(from)}..${isoSeconds(to)}`, '--limit', String(SEARCH_LIMIT), '--json', SEARCH_FIELDS]),
      );
      if (found.some((items) => items === null)) return;
      if (found.every((items) => items.length < SEARCH_LIMIT)) break;
      if (to.getTime() === from.getTime()) {
        const second = `${isoSeconds(from)}..${isoSeconds(to)}`;
        found = SEARCHES.map(([, args, qualifier], index) =>
          found[index].length < SEARCH_LIMIT
            ? found[index]
            : ghSearch([...args, qualifier, second, '--limit', String(SECOND_LIMIT), '--json', SEARCH_FIELDS], SECOND_TIMEOUT_MS),
        );
        // A second that could not be read whole, or hit GitHub's 1,000-result cap, stays pending for the next run.
        if (found.some((items) => items === null || items.length >= SECOND_LIMIT)) return;
        break;
      }
      to = new Date(from.getTime() + Math.floor((to.getTime() - from.getTime()) / 2000) * 1000);
    }
    yield { groups: SEARCHES.map(([kind], index) => [kind, found[index]]), to };
    from = new Date(to.getTime() + 1000);
  }
}

function ghGraphql(query, vars) {
  const args = ['api', 'graphql', '-f', `query=${query}`];
  for (const [key, value] of Object.entries(vars)) {
    if (value !== undefined && value !== null) args.push('-f', `${key}=${value}`);
  }
  const run = spawnSync('gh', args, {
    encoding: 'utf8',
    timeout: GH_TIMEOUT_MS,
    maxBuffer: GH_MAX_BUFFER,
    killSignal: 'SIGKILL',
    windowsHide: true,
  });
  if (run.error || run.status !== 0) return null;
  try {
    const parsed = JSON.parse(run.stdout);
    if (Array.isArray(parsed?.errors) && parsed.errors.length > 0) return null;
    return parsed?.data ?? null;
  } catch {
    return null;
  }
}

function collectPrReviews(pr, since) {
  const entries = [];
  const seenCursors = new Set();
  let connection = pr.reviews;
  for (;;) {
    for (const review of connection?.nodes ?? []) {
      const body = cleanText(review?.body);
      if (!body || review?.author?.__typename !== 'User' || !TRUSTED_ASSOCIATIONS.has(review.authorAssociation)) continue;
      if (!(Date.parse(review.submittedAt) >= since)) continue;
      const chars = Array.from(body);
      const excerpt = chars.length > EXCERPT_CHARS ? `${chars.slice(0, EXCERPT_CHARS - 3).join('')}...` : body;
      entries.push({ url: review.url, title: `"${excerpt}" on ${cleanText(pr.title)}`, closedAt: review.submittedAt, repository: pr.repository });
    }
    if (!connection?.pageInfo?.hasPreviousPage) return entries;
    const before = connection.pageInfo.startCursor;
    if (!pr.id || !before || seenCursors.has(before)) return null;
    seenCursors.add(before);
    const data = ghGraphql(PR_REVIEWS_QUERY, { id: pr.id, before });
    const next = data?.node?.reviews;
    if (!Array.isArray(next?.nodes)) return null;
    connection = next;
  }
}

// Approving reviews with a comment, by people who work on the repository, on the user's pull requests updated since
// `sinceIso`, paginating both the pull request search and each pull request's review history.
function ghReviews(sinceIso) {
  const since = Date.parse(sinceIso);
  const entries = [];
  const seenCursors = new Set();
  let after;
  for (;;) {
    const data = ghGraphql(REVIEWS_QUERY, { q: `is:pr author:@me updated:>=${sinceIso}`, after });
    const search = data?.search;
    if (!Array.isArray(search?.nodes)) return null;
    for (const pr of search.nodes) {
      if (!pr || typeof pr !== 'object') continue;
      const prEntries = collectPrReviews(pr, since);
      if (prEntries === null) return null;
      entries.push(...prEntries);
    }
    if (!search.pageInfo?.hasNextPage) return entries;
    const next = search.pageInfo.endCursor;
    if (!next || seenCursors.has(next)) return null;
    seenCursors.add(next);
    after = next;
  }
}

function readExistingInbox(inboxPath) {
  let fd;
  try {
    fd = openSync(inboxPath, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    return error?.code === 'ENOENT' ? { ok: true, exists: false, urls: new Set() } : { ok: false };
  }
  try {
    if (!fstatSync(fd).isFile()) return { ok: false };
    const text = readFileSync(fd, 'utf8');
    return { ok: true, exists: true, urls: new Set(Array.from(text.matchAll(CANDIDATE_URL_PATTERN), (match) => match[1])) };
  } finally {
    closeSync(fd);
  }
}

function appendCandidates(inboxPath, exists, lines) {
  const block = `${lines.join('\n')}\n`;
  if (!exists) {
    try {
      // Owner-only: the inbox quotes review comments, which can come from private repositories.
      const fd = openSync(inboxPath, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
      try {
        writeFileSync(fd, `${INBOX_HEADER}${block}`);
        return;
      } finally {
        closeSync(fd);
      }
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
    }
  }
  const fd = openSync(inboxPath, constants.O_RDWR | constants.O_APPEND | constants.O_NOFOLLOW);
  try {
    const { size, mode } = fstatSync(fd);
    if (process.platform !== 'win32' && (mode & 0o077) !== 0) fchmodSync(fd, 0o600);
    if (size === 0) {
      writeFileSync(fd, `${INBOX_HEADER}${block}`);
    } else {
      const last = Buffer.alloc(1);
      readSync(fd, last, 0, 1, size - 1);
      writeFileSync(fd, last[0] === 0x0a ? block : `\n${block}`);
    }
  } finally {
    closeSync(fd);
  }
}

function writeLastRun(stampPath, now, reviewsSucceeded, reviewsSince) {
  const existing = readLastRun(stampPath, new Date(Math.max(Date.now(), now.getTime())));
  if (!existing.ok) return;
  let finalSince = now;
  if (existing.exists && existing.since.getTime() > finalSince.getTime()) finalSince = existing.since;

  let pendingReviews = null;
  if (reviewsSucceeded) {
    if (existing.exists && existing.hasReviewsPending && existing.reviewsSince.getTime() > now.getTime()) {
      pendingReviews = existing.reviewsSince;
    }
  } else {
    const coveredByNewerSuccess = existing.exists && !existing.hasReviewsPending && existing.since.getTime() >= now.getTime();
    if (!coveredByNewerSuccess) {
      if (existing.exists && !existing.hasReviewsPending && existing.since.getTime() > reviewsSince.getTime()) {
        pendingReviews = existing.since;
      } else if (existing.exists && existing.hasReviewsPending && existing.reviewsSince.getTime() < reviewsSince.getTime()) {
        pendingReviews = existing.reviewsSince;
      } else {
        pendingReviews = reviewsSince;
      }
    }
  }

  const content = pendingReviews ? `${isoSeconds(finalSince)}\nreviews=${isoSeconds(pendingReviews)}\n` : `${isoSeconds(finalSince)}\n`;
  if (lstatSync(stampPath, { throwIfNoEntry: false })?.isSymbolicLink()) return;
  const tmpPath = `${stampPath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  const fd = openSync(tmpPath, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try {
    writeFileSync(fd, content);
  } catch (error) {
    closeSync(fd);
    try { unlinkSync(tmpPath); } catch {}
    throw error;
  }
  closeSync(fd);
  try {
    if (lstatSync(stampPath, { throwIfNoEntry: false })?.isSymbolicLink()) {
      unlinkSync(tmpPath);
      return;
    }
    renameSync(tmpPath, stampPath);
  } catch (error) {
    try { unlinkSync(tmpPath); } catch {}
    throw error;
  }
}

// The local date of `at`, as `log --from-prs` dates a merge, so the two find each other's entries.
function localDate(at) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

function collectCandidates(groups, seenUrls, fallbackDate) {
  const items = [];
  for (const [kind, entries] of groups) {
    for (const entry of entries) {
      const url = typeof entry?.url === 'string' ? entry.url.trim() : '';
      if (!URL_PATTERN.test(url) || seenUrls.has(url)) continue;
      seenUrls.add(url);
      const title = cleanText(entry.title) || url;
      const repo = cleanText(entry.repository?.nameWithOwner);
      const closedAt = typeof entry.closedAt === 'string' ? entry.closedAt.trim() : '';
      const closed = new Date(closedAt);
      const date = !DATE_PREFIX.test(closedAt) ? fallbackDate : Number.isFinite(closed.getTime()) ? localDate(closed) : closedAt.slice(0, 10);
      const line = `- ${date} [${kind}] ${repo ? `${repo}: ` : ''}${title} (${url})`;
      items.push({ sortKey: closedAt || date, url, line });
    }
  }
  items.sort((a, b) => a.sortKey.localeCompare(b.sortKey) || a.url.localeCompare(b.url));
  return items.map((item) => item.line);
}

// The status of the file at `path`, read through its descriptor; undefined for a link or no file.
function statFile(path) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    return undefined;
  }
  try {
    return fstatSync(fd);
  } finally {
    closeSync(fd);
  }
}

// Takes the lock at `path` away when it is stale; false while it is fresh, or when another capture took or renewed it
// first, which then keeps it.
function removeStaleLock(path) {
  const stale = statFile(path);
  if (!stale?.isFile() || Date.now() - stale.mtimeMs <= LOCK_STALE_MS) return false;
  const moved = `${path}.${process.pid}`;
  renameSync(path, moved);
  const taken = statFile(moved);
  if (taken?.dev === stale.dev && taken.ino === stale.ino) {
    unlinkSync(moved);
    return true;
  }
  renameSync(moved, path);
  return false;
}

// Runs capture(renew) while holding the lock at `path`; does nothing while another capture holds it.
function withCaptureLock(path, capture) {
  let fd;
  try {
    fd = openSync(path, 'wx', 0o600);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (!removeStaleLock(path)) return;
    fd = openSync(path, 'wx', 0o600);
  }

  try {
    writeFileSync(fd, String(process.pid));
    capture(() => {
      const now = new Date();
      futimesSync(fd, now, now);
    });
  } finally {
    const owned = fstatSync(fd);
    closeSync(fd);
    const current = statFile(path);
    if (current?.dev === owned.dev && current.ino === owned.ino) unlinkSync(path);
  }
}

function run(configDir, home, payload, renewLock) {
  const config = readConfig(configDir);
  if (!config || config.capture !== true) return;

  const folder = expandHome(config.folder, home);
  if (!folder || !statSync(folder, { throwIfNoEntry: false })?.isDirectory()) return;

  const now = new Date(Math.floor(Date.now() / 1000) * 1000);
  const stampPath = join(configDir, 'last-run');
  const lastRun = readLastRun(stampPath, now);
  if (!lastRun.ok) return;
  // Antigravity has no session end and runs this on Stop, after every turn: one capture in ANTIGRAVITY_GAP_MS is enough.
  if (host === 'antigravity' && lastRun.exists && now.getTime() - lastRun.since.getTime() < ANTIGRAVITY_GAP_MS) return;

  // The host's session-end budget would end the searches: a detached copy of this hook runs them, with the payload.
  if (!isCapture) {
    const child = spawn(process.execPath, [process.argv[1], '--host', host, '--capture'], {
      detached: true, stdio: ['pipe', 'ignore', 'ignore'],
    });
    child.on('error', () => {});
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(payload));
    child.unref();
    return;
  }

  const inboxPath = join(folder, 'inbox.md');
  const inbox = readExistingInbox(inboxPath);
  if (!inbox.ok) return;

  const reviewsSinceIso = isoSeconds(lastRun.reviewsSince);
  // Each finished window is appended and saved at once: a run that fails or is stopped later keeps it, and the next
  // run starts after it. The reviews window stays pending until the reviews are read below.
  let captured = null;
  let exists = inbox.exists;
  for (const { groups, to } of captureWindows(lastRun.since, now)) {
    const lines = collectCandidates(groups, inbox.urls, localDate(now));
    if (lines.length > 0) appendCandidates(inboxPath, exists, lines);
    exists ||= lines.length > 0;
    writeLastRun(stampPath, to, false, lastRun.reviewsSince);
    renewLock();
    captured = to;
  }
  if (captured === null) return;

  // Keep PR and issue capture moving when the review query fails, and preserve the review window in last-run for retry.
  const reviews = ghReviews(reviewsSinceIso);

  const lines = collectCandidates(
    [['review', reviews ?? []]],
    inbox.urls,
    localDate(now),
  );
  if (lines.length > 0) appendCandidates(inboxPath, exists, lines);
  writeLastRun(stampPath, captured, reviews !== null, lastRun.reviewsSince);
}

const args = process.argv.slice(2);
const host = args[0] === '--host' ? args[1] : undefined;

const isCapture = args.includes('--capture');

function main() {
  const payload = readPayload();
  const sessionId = payload.conversationId ?? payload.conversation_id ?? payload.sessionId ?? payload.session_id;
  if (payload.rootConversationId && payload.rootConversationId !== sessionId) return;

  const home = homedir();
  const rawHome = process.env.CAREER_HOME?.trim();
  const configDir = rawHome ? expandHome(rawHome, home) : join(home, '.config', 'career');
  if (!configDir) return;

  if (isCapture) withCaptureLock(join(configDir, 'capture.lock'), (renewLock) => run(configDir, home, payload, renewLock));
  else run(configDir, home, payload);
}

try {
  main();
} catch {
  // Never fail or block a session.
} finally {
  if (!isCapture && host === 'antigravity') process.stdout.write('{"decision":"stop"}');
}
