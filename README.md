# career

[![Sponsor](https://img.shields.io/badge/Sponsor-eikelandin-db61a2?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/eikelandin)

career is a plugin for coding agents that logs your wins at work and drafts digests and review packets from them, as plain Markdown files in a folder you pick. It runs only when you type it, so it costs no context until then.

It works on its own. When you also use [second-brain](https://github.com/CedarLoom/second-brain), setup can send your wins into its vault instead, through the `cvault` command of [@cedarloom/vault](https://github.com/CedarLoom/vault); nothing in career needs `cvault` otherwise.

## Install

### Claude Code

Type these two lines at the Claude Code prompt, one at a time:

```text
/plugin marketplace add CedarLoom/career
/plugin install cedarloom-career@cedarloom-career
```

Then run `/reload-plugins` or start a new session.

### Codex

```sh
codex plugin marketplace add CedarLoom/career
codex plugin add cedarloom-career@cedarloom-career
```

### Antigravity

```sh
agy plugin install https://github.com/CedarLoom/career
```

Then start a new conversation.

### Copilot CLI

```sh
copilot plugin marketplace add CedarLoom/career
copilot plugin install cedarloom-career@cedarloom-career
```

Then start a new session.

## Use

| Claude Code, Copilot CLI | Codex | Antigravity | Does |
|---|---|---|---|
| `/cedarloom-career:career setup` | `$cedarloom-career:career setup` | `/career setup` | Picks the folder, suggesting `~/career`, your review criteria through `criteria`, an optional second-brain vault and whether to turn on session-end capture (`capture`, off by default) |
| `/cedarloom-career:career log [notes]` | `$cedarloom-career:career log [notes]` | `/career log [notes]` | Logs your wins, and your lessons, praise and feedback as learnings, from your notes, pending candidates in `inbox.md` or, without notes, a short check-in. `--from-prs [period]` lists your merged pull requests with `gh` and logs those you pick, with the effect you give |
| `/cedarloom-career:career digest [period]` | `$cedarloom-career:career digest [period]` | `/career digest [period]` | Drafts a digest of a month, a quarter or a date range, by review criterion, and writes it after your yes |
| `/cedarloom-career:career goals` | `$cedarloom-career:career goals` | `/career goals` | Adds goals with a measurable target and a due date, and shows the wins logged toward each |
| `/cedarloom-career:career criteria [tag\|gaps] [period]` | `$cedarloom-career:career criteria [tag\|gaps] [period]` | `/career criteria [tag\|gaps] [period]` | Adds review criteria, tags logged wins with them after your yes, or shows the gaps: criteria with fewer than two wins or only claimed evidence |
| `/cedarloom-career:career packet [self-review\|promotion] [period]` | `$cedarloom-career:career packet [self-review\|promotion] [period]` | `/career packet [self-review\|promotion] [period]` | Drafts a self-review or a promotion case from your wins, criteria, goals and learnings, and writes it to `digests/` after your yes |
| `/cedarloom-career:career next` | `$cedarloom-career:career next` | `/career next` | Suggests three to five concrete steps from your gaps, goals and recent wins; the ones you pick become goals |

Bare `/career <mode>` also works in Claude Code when no other skill shares the name. The agent writes only what you said or a linked source holds, keeps your numbers as given, names people by role, and asks rather than guesses.

## The folder

```text
~/career/
  wins/2026-11.md      the wins of a month, one line each
  learnings/2026-11.md the lessons, praise and feedback of a month, apart from the wins
  inbox.md             optional PR, issue and review candidates from the session-end hook
  criteria.md          your review criteria and the wins tagged with them
  goals.md             your goals, each with a measurable target and a due date
  digests/2026-Q4.md   drafts derived from the wins: digests and packets
```

A win is one line:

```markdown
- 2026-11-04 Fixed the flaky checkout tests [kind:: delivery] [effect:: the suite has passed 50 runs in a row] [part:: found the race in the test setup] [seen:: the QA lead] [scope:: team] [evidence:: measured] (source: chat)
```

`scope` says how far a win reached (`self`, `team`, `org` or `company`) and `evidence` how well it is backed (`measured`, `observed` or `claimed`). `log` sets both from your notes, proposes a `scope` your notes do not give, and shows both for you to confirm when it asks you anything; else it writes the line and shows it. Digests list wins by them.

A lesson, praise or feedback you received is a learning, one line in `learnings/`, apart from the wins:

```markdown
- 2026-11-12 Clear write-up of the cache design [type:: praise] [from:: a staff engineer] (source: chat)
```

The fields are the Dataview inline fields that [Obsidian](https://obsidian.md/) reads, so the folder opens as an Obsidian vault. Writes to wins, learnings, criteria, goals and digests only add: no line or file is changed or deleted. `log` removes handled candidate lines from `inbox.md`. The config is `config.json` in `$CAREER_HOME`, by default `~/.config/career/`, alongside `last-run` when capture is on.

## Session-end capture

When `capture` is `true` in `config.json` (off by default, configured in `setup`), a local Node hook runs at session end in Claude Code and Codex, and in Antigravity, which has no session end, after a turn at most once in five minutes. It makes no model call and uses no tokens.

- Reads merged pull requests, closed issues and approving reviews with a comment on your pull requests since `$CAREER_HOME/last-run` with `gh`, deduplicates by URL and appends candidate lines to `inbox.md`, each dated by the local date it closed. When a search returns GitHub's limit of 1,000 items, `last-run` stays, so the next run reads that window again.
- Never writes win or learning lines, or touches `wins/` and `learnings/`. You confirm candidates into wins and learnings the next time you run `log`.
- Does nothing when config is missing, `capture` is `false`, `gh` is missing or signed out, or offline, and never fails a session.

## Turn it off

- Claude Code: `/plugin` or `claude plugin disable cedarloom-career@cedarloom-career`.
- Codex: in `~/.codex/config.toml`, set `enabled = false` under `[plugins."cedarloom-career@cedarloom-career"]`.
- Antigravity: `agy plugin disable cedarloom-career`.
- Copilot CLI: `copilot plugin disable cedarloom-career`.

## Acknowledgements

- [Agent Skills specification](https://agentskills.io/specification): its open skill directory and front matter specification is the format career's skills follow.

Full list: [Acknowledgements on the CedarLoom site](https://cedarloom.github.io/#acknowledgements).

## License

[MIT](LICENSE)
