# career

career is a plugin for coding agents that logs your wins at work and drafts digests from them, as plain Markdown files in a folder you pick. It runs only when you type it, so it costs no context until then.

It works on its own. When you also use [second-brain](https://github.com/CedarLoom/second-brain), setup can send your wins into its vault instead, through its `sb` command; nothing in career needs `sb` otherwise.

## Install

### Claude Code

Type these two lines at the Claude Code prompt, one at a time:

```text
/plugin marketplace add CedarLoom/career
/plugin install career@career
```

Then run `/reload-plugins` or start a new session.

### Codex

```sh
codex plugin marketplace add CedarLoom/career
codex plugin add career@career
```

### Antigravity

```sh
agy plugin install https://github.com/CedarLoom/career
```

Then start a new conversation.

### Copilot CLI

```sh
copilot plugin marketplace add CedarLoom/career
copilot plugin install career@career
```

Then start a new session.

## Use

| Claude Code, Copilot CLI | Codex | Antigravity | Does |
|---|---|---|---|
| `/career:career setup` | `$career setup` | `/career setup` | Picks the folder, suggesting `~/career`, your review criteria and, if you want, a second-brain vault to write wins into |
| `/career:career log [notes]` | `$career log [notes]` | `/career log [notes]` | Logs your wins from your notes or, without notes, a short check-in. `--from-prs [period]` lists your merged pull requests with `gh` and logs those you pick, with the effect you give |
| `/career:career digest [period]` | `$career digest [period]` | `/career digest [period]` | Drafts a digest of a month, a quarter or a date range, by review criterion, and writes it after your yes |

The agent writes only what you said or a linked source holds, keeps your numbers as given, names people by role, and asks rather than guesses.

## The folder

```text
~/career/
  wins/2026-11.md      the wins of a month, one line each
  criteria.md          your review criteria
  digests/2026-Q4.md   drafts derived from the wins
```

A win is one line:

```markdown
- 2026-11-04 Fixed the flaky checkout tests [kind:: delivery] [effect:: the suite has passed 50 runs in a row] [part:: found the race in the test setup] [seen:: the QA lead] (source: chat)
```

The fields are the Dataview inline fields that [Obsidian](https://obsidian.md/) reads, so the folder opens as an Obsidian vault. Writes only add: no line or file is changed or deleted. The config is `config.json` in `$CAREER_HOME`, by default `~/.config/career/`.

## Turn it off

- Claude Code: `/plugin` or `claude plugin disable career@career`.
- Codex: in `~/.codex/config.toml`, set `enabled = false` under `[plugins."career@career"]`.
- Copilot CLI: `copilot plugin disable career`.

## Acknowledgements

- [Agent Skills specification](https://agentskills.io/specification): its open skill directory and front matter specification is the format career's skills follow.

Full list: [Acknowledgements on the CedarLoom site](https://cedarloom.github.io/#acknowledgements).

## License

[MIT](LICENSE)
