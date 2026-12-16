# criteria

Keep the review criteria, tie logged wins to them, and show which criteria lack evidence. This mode writes only into `criteria.md`, and only adds lines.

- `criteria`: [Add](#add) criteria.
- `criteria tag [period]`: [Tag](#tag) wins with criteria.
- `criteria gaps [period]`: show the [Gaps](#gaps).

A period is a month `YYYY-MM`, a quarter `YYYY-Qn` or a date range `YYYY-MM-DD..YYYY-MM-DD`.

## Add

1. Show the criteria: the lines under `## Criteria` of `criteria.md` or, with second-brain, under `### Criteria` of `## Review criteria` in the vault's `goals.md`.
2. Ask for new ones, one per line as `<name>: <what it means>`, or none.
3. Without second-brain, add only names not there yet under `## Criteria` in `criteria.md`, creating the file with `# Criteria`, a blank line and `## Criteria` when missing. With second-brain, tell the user to add them to the vault's `goals.md` under `### Criteria` of `## Review criteria`.

## Tag

1. Take the period, else the last three full months and the current one. Read the criteria as in [Add](#add); without any, say so and offer Add.
2. Read the wins of the period as in step 2 of [digest](digest.md), and the tag lines under `## Tags` of `criteria.md`. A win names a criterion by its `criterion` field or by a tag line with its date and text; when two wins share both, the tag's `(win: ...)` tells which.
3. List each win that fits a criterion it does not yet name, with its date, text, reference (`wins/<YYYY-MM>.md:line`, or with second-brain the note and block id, as in step 4) and those missing criteria, omitting every win-criterion pair already recorded, in one message, and ask which to confirm; the user may also name another win and criterion to tag. Write nothing before the user answers.
4. For each confirmed pair not already recorded (skipping any pair the win already names), add a tag line under `## Tags` at the end of `criteria.md`, adding the heading when missing, and creating a missing file with `# Criteria`, a blank line and `## Tags`:

   ```markdown
   - Quality: 2026-11-04 Fixed the flaky checkout tests (win: wins/2026-11.md:5)
   ```

   With second-brain, the win is its note and block id, as `(win: projects/platform.md#^a1k4r7)`. Never change a win line. Show each line as written.

## Gaps

1. Take the period, else the last six full months and the current one. Read the criteria, wins and tag lines as in [Tag](#tag). Without wins, go on: every criterion is then a gap.
2. Show one row per criterion: the wins that name it, and how many of them are `measured`, `observed` and `claimed`. A win without `evidence` gets it by the rule of step 2 of [log](log.md#steps).
3. Mark a criterion as a gap when fewer than two wins name it, or when none of its wins is `measured` or `observed`. List the gaps first; `next` suggests steps to close them.

The gaps view writes nothing.
