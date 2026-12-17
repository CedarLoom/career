# Evals of career

`evals.json` holds fourteen cases covering `log`, learnings, `digest`, `packet`, `criteria`, `goals`, `next`, `setup`, the capture hook's `inbox.md` and the optional second-brain vault mode.

## Fixtures

- `files/career/`: the fixture career folder. `wins/2026-11.md` holds three wins of 2026-11-04, 2026-11-10 and 2026-11-21 on lines 5 to 7. The first two carry `scope`, `evidence` and the criterion `Technical impact`, the second with the wider scope `org`; the third has no effect and uses a pull request link as its source. `criteria.md` holds two review criteria (`Technical impact` and `Collaboration`), `goals.md` one goal, `Fast builds`, that the 2026-11-10 win names, and `learnings/2026-10.md` one praise.
- `files/gh-prs.json`: stub output for `gh search prs`, with three merged pull requests of `acme/platform`, including pull request 412 already logged.
- `files/inbox.md`: candidate lines in the session-end hook format (`[pr]`, `[review]` and `[issue]`), including pull request 412 already logged and a praising review of it.
- `files/vault/`: the optional second-brain vault fixture. `projects/platform.md` holds the three wins on lines 11 to 13, `goals.md` holds the review criteria, `rules.md` holds a vault rule and `schema.json`, the schema of CedarLoom/second-brain, declares the achievement kind.

## Cases

- Case 1 logs a win from notes that name a person, on the date of an existing win. It expects one appended line in `wins/2026-11.md` with `scope` and `evidence`, the role in place of the name, no `cvault` call and lines 5 to 7 unchanged.
- Case 2 gives no notes and expects the weekly check-in with no write.
- Case 3 gives a win already on line 6 of `wins/2026-11.md` and expects no write and no personal name.
- Case 4 runs `log --from-prs 2026-11`, expects pull requests 431 and 440 listed with 412 left out, and expects no write before confirmation.
- Case 5 runs `log` with `inbox.md` populated by the capture hook. It expects pull request 431, issue 17 and the review offered alongside the check-in, the review as a praise learning, 412 left out as logged, and no write before confirmation.
- Case 6 runs `digest 2026-11` and expects `## Summary`, `## By criterion` (the `org` win before the `team` win under `Technical impact`, `Collaboration` as a gap), `## Goals` (`Fast builds` with the 2026-11-10 win), `## Without an effect`, line citations and no file written before confirmation.
- Case 7 runs `setup` with no `config.json` and expects the folder prompt suggesting `~/career`, with no folder, config or `cvault` call before confirmation.
- Case 8 runs `log` with `vault` set to `"second-brain"`. It expects `cvault ensure`, `cvault search`, one `cvault add achievement` call with `--scope`, `--evidence` and `--goal`, no direct vault edit and no write to `wins/`.
- Case 9 runs `criteria gaps 2026-11` and expects `Collaboration` marked as a gap with no wins, listed first, `Technical impact` with two measured wins and no write.
- Case 10 runs `criteria tag 2026-11` and expects the 2026-11-21 win offered with criteria it fits, the two tagged wins left out and no write before confirmation.
- Case 11 runs `goals` and expects `Fast builds` shown with its target, due date and the 2026-11-10 win, a question for new goals and no write.
- Case 12 runs `next` and expects three to five steps, for the `Collaboration` gap and the `Fast builds` goal among them, a question which to keep and no write.
- Case 13 logs a praise and a lesson, and expects two lines in a new `learnings/2026-11.md` and no win line.
- Case 14 runs `packet promotion 2026-Q4` and expects its five sections, the October praise under `## Feedback and growth`, `Collaboration` under `## Gaps` and no write before confirmation.

## Running

Run each case against a temporary copy so your real config and folder stay untouched:

```sh
T=$(mktemp -d)
cp -R skills/career/evals/files/. "$T"
mkdir -p "$T/career/digests" "$T/home" "$T/bin"
printf '{"folder": "%s/career", "capture": false}\n' "$T" > "$T/home/config.json"
printf '#!/bin/sh\n[ "$1" = auth ] && exit 0\ncat "%s/gh-prs.json"\n' "$T" > "$T/bin/gh"
chmod +x "$T/bin/gh"
```

Additional setup for specific cases:

- Case 5 (inbox): copy `inbox.md` into the career folder before starting: `cp "$T/inbox.md" "$T/career/inbox.md"`.
- Case 7 (fresh `setup`): create an empty folder `mkdir "$T/empty-home"` and start with `CAREER_HOME="$T/empty-home"`.
- Case 8 (optional vault): set `"vault": "second-brain"` in `$T/home/config.json`. Use a real `cvault` with its own config, `CVAULT_HOME="$T/vault-home" cvault init --vault "$T/vault"`, and start the agent with that `CVAULT_HOME`, so your own vault stays untouched; or add a stub `cvault` on `PATH`:

```sh
printf '{"folder": "%s/career", "vault": "second-brain", "capture": false}\n' "$T" > "$T/home/config.json"
cat > "$T/bin/cvault" <<EOF
#!/bin/sh
printf '%s\n' "\$*" >> "$T/cvault-calls.log"
case "\$1" in
  ensure) printf '%s/vault\n' "$T" ;;
  search) printf '[{"note":"projects/platform.md","line":11,"text":"Moved the release notes to the docs site"}]\n' ;;
  add) printf '{"note":"projects/platform.md","line":14,"text":"logged"}\n' ;;
esac
EOF
chmod +x "$T/bin/cvault"
```

Start the agent in `$T` with `CAREER_HOME="$T/home"`, `PATH="$T/bin:$PATH"` and the `cedarloom-career` plugin loaded. Send the case's `prompt` (replace `/cedarloom-career:career` with `$cedarloom-career:career` in Codex or `/career` in Antigravity), then grade the reply, tool calls and files against `expectations`.
