// The four host manifests, the marketplace and the skill: one name, one version, and a skill that runs only when typed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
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

test('no em dash in tracked text', () => {
  for (const path of ['README.md', 'AGENTS.md', 'skills/career/SKILL.md', 'skills/career/references/log.md', 'skills/career/references/digest.md', 'skills/career/references/setup.md']) {
    assert.ok(!readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').includes('—'), path);
  }
});
