// SessionEnd hook for Claude Code, Codex and Antigravity:
// node hooks/hook.mjs --host <claude-code|codex|antigravity>
// Reads $CAREER_HOME/config.json (default ~/.config/career/config.json). When capture is true, queries gh for the
// user's merged pull requests, closed issues and approving reviews with a comment on the user's pull requests since
// $CAREER_HOME/last-run, deduplicates by URL against <folder>/inbox.md, appends candidate lines (never win or learning
// lines) and updates $CAREER_HOME/last-run.
// Does nothing when config is missing, capture is not true, gh is missing or signed out, or offline, and never fails
// the session.
import { spawnSync } from 'node:child_process';
import { closeSync, constants, fchmodSync, fstatSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

const DAY_MS = 24 * 60 * 60 * 1000;
const GH_TIMEOUT_MS = 10_000;
const INBOX_HEADER = '# Inbox\n\n## Candidates\n\n';
const URL_PATTERN = /^https?:\/\/[^\s()]+$/;
// The URL a candidate line ends with; a URL quoted inside a line's text is no candidate.
const CANDIDATE_URL_PATTERN = /\((https?:\/\/[^\s()]+)\)[ \t\r]*$/gm;
const DATE_PREFIX = /^\d{4}-\d{2}-\d{2}/;
const EXCERPT_CHARS = 120;
// Reviewers who work on the repository; anyone else can approve a public pull request.
const TRUSTED_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
// shortcut: one page of 100 pull requests and their last 100 approvals, as the searches above stop at 100; page with
// pageInfo when a session-end window holds more.
const REVIEWS_QUERY = `query($q: String!) {
  search(query: $q, type: ISSUE, first: 100) {
    nodes { ... on PullRequest { title repository { nameWithOwner }
      reviews(states: APPROVED, last: 100) { nodes { url body submittedAt authorAssociation author { __typename } } } } }
  }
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

function readLastRun(stampPath, now) {
  const fallback = new Date(now.getTime() - DAY_MS);
  let fd;
  try {
    fd = openSync(stampPath, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    return error?.code === 'ENOENT' ? { ok: true, since: fallback } : { ok: false };
  }
  try {
    if (!fstatSync(fd).isFile()) return { ok: false };
    const ts = Date.parse(readFileSync(fd, 'utf8').trim());
    if (Number.isFinite(ts) && ts <= now.getTime()) return { ok: true, since: new Date(ts) };
    return { ok: true, since: fallback };
  } finally {
    closeSync(fd);
  }
}

function ghSearch(args) {
  const run = spawnSync('gh', args, {
    encoding: 'utf8',
    timeout: GH_TIMEOUT_MS,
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

// Approving reviews with a comment, by people who work on the repository, on the user's pull requests updated since `sinceIso`, as entries of
// collectCandidates whose title quotes the comment.
function ghReviews(sinceIso) {
  const run = spawnSync('gh', [
    'api', 'graphql', '-f', `query=${REVIEWS_QUERY}`, '-f', `q=is:pr author:@me updated:>=${sinceIso}`,
  ], { encoding: 'utf8', timeout: GH_TIMEOUT_MS, killSignal: 'SIGKILL', windowsHide: true });
  if (run.error || run.status !== 0) return null;
  let nodes;
  try {
    nodes = JSON.parse(run.stdout)?.data?.search?.nodes;
  } catch {
    return null;
  }
  if (!Array.isArray(nodes)) return null;
  const since = Date.parse(sinceIso);
  const entries = [];
  for (const pr of nodes) {
    for (const review of pr?.reviews?.nodes ?? []) {
      const body = cleanText(review?.body);
      if (!body || review?.author?.__typename !== 'User' || !TRUSTED_ASSOCIATIONS.has(review.authorAssociation)) continue;
      if (!(Date.parse(review.submittedAt) >= since)) continue;
      const chars = Array.from(body);
      const excerpt = chars.length > EXCERPT_CHARS ? `${chars.slice(0, EXCERPT_CHARS - 3).join('')}...` : body;
      entries.push({ url: review.url, title: `"${excerpt}" on ${cleanText(pr.title)}`, closedAt: review.submittedAt, repository: pr.repository });
    }
  }
  return entries;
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

function writeLastRun(stampPath, nowIso) {
  const fd = openSync(stampPath, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, 0o600);
  try {
    writeFileSync(fd, `${nowIso}\n`);
  } finally {
    closeSync(fd);
  }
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
      const date = DATE_PREFIX.test(closedAt) ? closedAt.slice(0, 10) : fallbackDate;
      const line = `- ${date} [${kind}] ${repo ? `${repo}: ` : ''}${title} (${url})`;
      items.push({ sortKey: closedAt || date, url, line });
    }
  }
  items.sort((a, b) => a.sortKey.localeCompare(b.sortKey) || a.url.localeCompare(b.url));
  return items.map((item) => item.line);
}

function run() {
  const payload = readPayload();
  const sessionId = payload.conversationId ?? payload.conversation_id ?? payload.sessionId ?? payload.session_id;
  if (payload.rootConversationId && payload.rootConversationId !== sessionId) return;

  const home = homedir();
  const rawHome = process.env.CAREER_HOME?.trim();
  const configDir = rawHome ? expandHome(rawHome, home) : join(home, '.config', 'career');
  if (!configDir) return;

  const config = readConfig(configDir);
  if (!config || config.capture !== true) return;

  const folder = expandHome(config.folder, home);
  if (!folder || !statSync(folder, { throwIfNoEntry: false })?.isDirectory()) return;

  const now = new Date();
  const nowIso = isoSeconds(now);
  const stampPath = join(configDir, 'last-run');
  const lastRun = readLastRun(stampPath, now);
  if (!lastRun.ok) return;

  const inboxPath = join(folder, 'inbox.md');
  const inbox = readExistingInbox(inboxPath);
  if (!inbox.ok) return;

  const sinceIso = isoSeconds(lastRun.since);
  const prs = ghSearch([
    'search', 'prs', '--author', '@me', '--merged', '--merged-at', `>=${sinceIso}`,
    '--limit', '100', '--json', 'url,title,closedAt,repository',
  ]);
  if (prs === null) return;

  const assignedIssues = ghSearch([
    'search', 'issues', '--assignee', '@me', '--state', 'closed', '--closed', `>=${sinceIso}`,
    '--limit', '100', '--json', 'url,title,closedAt,repository',
  ]);
  if (assignedIssues === null) return;

  const authoredIssues = ghSearch([
    'search', 'issues', '--author', '@me', '--state', 'closed', '--closed', `>=${sinceIso}`,
    '--limit', '100', '--json', 'url,title,closedAt,repository',
  ]);
  if (authoredIssues === null) return;

  // Review praise is a bonus: a failed review query, such as an SSO-protected organization, adds none.
  const reviews = ghReviews(sinceIso) ?? [];

  const lines = collectCandidates(
    [['pr', prs], ['issue', assignedIssues], ['issue', authoredIssues], ['review', reviews]],
    inbox.urls,
    nowIso.slice(0, 10),
  );
  if (lines.length > 0) appendCandidates(inboxPath, inbox.exists, lines);
  writeLastRun(stampPath, nowIso);
}

const args = process.argv.slice(2);
const host = args[0] === '--host' ? args[1] : undefined;

try {
  run();
} catch {
  // Never fail or block a session.
} finally {
  if (host === 'antigravity') process.stdout.write('{"decision":"stop"}');
}
