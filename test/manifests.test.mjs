// The four host manifests, the marketplace and the skill: one name, one version, and a skill that runs only when typed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const json = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const MANIFESTS = ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json', '.antigravity-plugin/plugin.json', '.github/plugin/plugin.json'];

test('every manifest names career at the release version', () => {
  const version = json('.release-please-manifest.json')['.'];
  for (const path of MANIFESTS) assert.deepEqual([path, json(path).name, json(path).version], [path, 'career', version]);
  const extra = json('release-please-config.json').packages['.']['extra-files'].map((f) => f.path);
  assert.deepEqual(extra, MANIFESTS);
});

test('the marketplace lists the plugin at the repository root', () => {
  assert.deepEqual(json('.claude-plugin/marketplace.json').plugins.map((p) => [p.name, p.source]), [['career', './']]);
});

test('the skill runs only when typed', () => {
  const skill = readFileSync(new URL('../skills/career/SKILL.md', import.meta.url), 'utf8');
  const front = /^---\n([\s\S]*?)\n---\n/.exec(skill)?.[1] ?? '';
  assert.match(front, /^name: career$/m);
  assert.match(front, /^description: "\S.*"$/m);
  assert.match(front, /^disable-model-invocation: true$/m);
  assert.match(readFileSync(new URL('../skills/career/agents/openai.yaml', import.meta.url), 'utf8'), /allow_implicit_invocation: false/);
});

test('the host hook manifests point to hooks/hook.mjs', () => {
  assert.equal(json('hooks/hooks.json').hooks.SessionEnd[0].hooks[0].command, 'node "${CLAUDE_PLUGIN_ROOT}/hooks/hook.mjs" --host claude-code');
  assert.equal(json('hooks/codex.json').hooks.SessionEnd[0].hooks[0].command, 'node "$PLUGIN_ROOT/hooks/hook.mjs" --host codex');
  assert.equal(json('.codex-plugin/plugin.json').hooks, './hooks/codex.json');
  assert.equal(json('hooks.json').career.Stop[0].command, 'node ./hooks/hook.mjs --host antigravity');
});

test('no em dash in tracked text', () => {
  for (const path of execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(Boolean)) {
    assert.ok(!readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').includes('\u2014'), path);
  }
});
