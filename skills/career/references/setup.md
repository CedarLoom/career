# setup

Pick where wins go. It changes no win or digest.

1. Read `config.json` in `$CAREER_HOME`, by default `~/.config/career/`. When it exists, show its values and ask what to change.
2. Ask for the career folder, suggesting `~/career`. Create it, with `wins/` and `digests/`, only after the user's yes. A folder that exists is used as it is.
3. Ask whether wins should go into a second-brain vault instead of `wins/`. Only after a yes, run `cvault ensure` and check the vault's schema as in steps 1 and 2 of [With second-brain](../SKILL.md#with-second-brain), without stopping setup: when both succeed, set `vault` to `"second-brain"`; otherwise show why, with the install command when the shell finds no `cvault`, keep the folder alone, say so and go on. A no removes `vault`.
4. Ask whether to turn on session-end capture (`capture`, default `false`). Explain that the hook runs a local Node script with `gh` (no model call) to append merged pull requests, closed issues and approving reviews with a comment on the user's pull requests to `inbox.md` in the career folder, and never writes wins or learnings on its own. Set `capture` to `true` on yes, else `false`.
5. Run [Add](criteria.md#add) of `criteria`.
6. Write `config.json` with `folder`, `capture` and, when set, `vault`. Keep any key career does not own; `folder`, `capture` and `vault` take this run's answers. Show the user the result.
