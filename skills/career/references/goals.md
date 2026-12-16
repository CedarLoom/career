# goals

Keep goals with a measurable target and a due date in `goals.md` of the career folder, and show the progress made on them. This mode writes only into `goals.md`, and only adds lines.

1. Read the goal lines under `## Goals` of `goals.md`, each in the shape of [The folder](../SKILL.md#the-folder). Show each with its progress as in step 4.
2. Ask for new goals: what the user wants to reach, a target that can be measured (a number, a date or a result that happened or not), and the due date. For a goal without a measurable target or a due date, ask once; still without one, write nothing for it.
3. After the user's yes, add each goal whose name is not there yet under `## Goals`, with today as `set`, creating the file with `# Goals`, a blank line and `## Goals` when missing:

   ```markdown
   - Fast builds: the nightly build runs under 15 minutes [due:: 2027-03-31] (set: 2026-12-16)
   ```

   Never change or delete a goal line. Show each line as written.
4. The progress of a goal: the wins whose `goal` field names it, each with its date, text and effect, and the days left until its due date, or past it. State no percentage or score: the user judges the target against the effects.
