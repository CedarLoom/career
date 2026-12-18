# AGENTS.md

## Commands

- `node --test`: the manifest and skill checks in `test/`. CI runs them in `.github/workflows/checks.yml` on Node.js 26.
- Before every push, after your last edit: run `node --test`. Never use `--no-verify`.

## Repo rules

- career is one skill, `skills/career/`, with its modes in `references/`. It runs only when the user types it: its front matter keeps `disable-model-invocation: true`, and `agents/openai.yaml` keeps `allow_implicit_invocation: false`.
- career writes only into the folder the user picked and its own `config.json`, `last-run` and `capture.lock` in `$CAREER_HOME`. Writes to wins, learnings, criteria, goals and digests are additive: add lines and files, never change or delete one. Only `log` clears handled candidate lines from `inbox.md`, and the session-end hook appends only candidate lines to `inbox.md`.
- Critical: a change that lets career change or delete a line or file the user has, write outside the picked folder, or send wins anywhere.
- The four manifests (`.claude-plugin/`, `.codex-plugin/`, `.antigravity-plugin/`, `.github/plugin/`) carry one name and one version; release-please bumps the versions.
- Every action is pinned to a full commit SHA with its version comment; each job gets the least `permissions` it needs.
- No em dashes or emojis in tracked text.

## Every change considers

- Targets: the plugin installs alone in Claude Code, Codex, Antigravity and Copilot CLI.
- Commit subjects and pull request titles: [Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/).

## CI deviations

- CI calls the shared `gates.yml` of LandinHaus/workflows for the pull request title only (`title.yml`, `pr-title-only: true`) and runs its other checks in `checks.yml`, a deviation from the CI checklist in LandinHaus/workflows [`docs/ci-conventions.md`](https://github.com/LandinHaus/workflows/blob/main/docs/ci-conventions.md), which asks for the full `gates.yml`. [CedarLoom/.github#49](https://github.com/CedarLoom/.github/issues/49) moves them to `gates.yml` after the docs pass.
