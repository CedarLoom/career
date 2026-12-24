# AGENTS.md

## Commands

- `node --test`: the manifest, skill and hook tests. It needs no install. CI adds the shared gates and CodeQL (`ci.yml`). Run it after your last edit, before every push. Never use `--no-verify`.

## Code

- The user's files are the risk here. A change is critical when it lets career change or delete a line or file the user has, write outside the picked folder, or send wins anywhere.
- career writes only into the folder the user picked, and `config.json`, `last-run` and `capture.lock` in `$CAREER_HOME`.
- Writes to wins, learnings, criteria, goals and digests only add lines and files. They never change or delete one.
- Only `log` clears lines from `inbox.md`, and only handled candidates. The session-end hook only appends candidates there.
- career runs only when the user types it. Never loosen `disable-model-invocation` or `allow_implicit_invocation`.
- The plugin installs alone in Claude Code, Codex, Antigravity and Copilot CLI. A change works in all four.
- release-please sets the version in the four manifests. Never change it by hand.
- Each workflow job gets the least `permissions` it needs.
- No emojis in tracked text. The tests catch only em dashes.
