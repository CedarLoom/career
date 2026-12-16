# digest

Draft a digest of the wins of a period for a review, a promotion case or a status update. A digest is a draft derived from the wins, never the record.

1. Take the period: a month `YYYY-MM`, a quarter `YYYY-Qn` or a date range `YYYY-MM-DD..YYYY-MM-DD`, else the last full month.
2. Read the wins of the period: the lines of `wins/` for its months, or with second-brain `cvault search "<year>" --kind achievement --since <start> --until <end> --limit 9999 --json`, once per year of the period (each vault achievement's indexed text starts with its leading `YYYY-MM-DD` date, and `--since`/`--until` bound `occurred_on` to the period). Without wins, say so and stop.
3. Read the criteria and goals as in step 1 of [log](log.md#steps), and the tag lines under `## Tags` of `criteria.md`: a tag line names a criterion of the win it cites.
4. Draft the digest:
   - `## Summary`: three to five sentences on what the period delivered, from the wins alone.
   - `## By criterion`: per criterion, the wins that name it by field or tag line, each with its date, text and effect. Then the gaps, by step 3 of [Gaps](criteria.md#gaps).
   - `## Goals`: per goal of `goals.md`, its target and due date, the wins of the period whose `goal` names it with their effects, and the days left until the due date, or past it. No percentage or score.
   - `## Without an effect`: the wins with no `effect`, so the user can add one.
   - Within each section, list wins by `scope` (`company`, `org`, `team`, `self`, then none), then by `evidence` (`measured`, `observed`, `claimed`, then none), then by date.
   - Every line cites its win: its file and line, or with second-brain its note and block id.
5. Show the draft. After the user's yes, write it to `digests/<period>.md` in the folder. When that file exists, write `digests/<period>-2.md`, `-3` and so on: never replace a file.

The [honesty rules](../SKILL.md#honesty-rules) hold: the digest adds no result, number or praise that no win holds.
