# setup

Pick the career folder and capture setting. It changes no win or digest.

1. Read `config.json` in `$CAREER_HOME`, by default `~/.config/career/`. When it exists, show its values and ask what to change.
2. Ask for the career folder, suggesting `~/career`. Create it, with `wins/` and `digests/`, only after the user's yes. A folder that exists is used as it is.
3. Ask whether to turn on session-end capture (`capture`, default `false`). Explain that the hook runs a local Node script with `gh` (no model call) to append merged pull requests, closed issues and approving reviews with a comment on the user's pull requests to `inbox.md` in the career folder, and never writes wins or learnings on its own. Set `capture` to `true` on yes, else `false`.
4. Run [Add](criteria.md#add) of `criteria`.
5. Write `config.json` with `folder` and `capture`. Keep any key career does not own; `folder` and `capture` take this run's answers. Show the user the result.
