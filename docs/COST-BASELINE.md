# Cost baseline

What one spec-and-plan workflow of `sdd-engineering` costs, before and after the first optimisation, and what the evals of the four plugins show. Measured on
2026-12-22. Costs are list-price estimates of Claude Code, not a bill.

**Verdict: the quality gate is passed.** A workflow costs about 10% less, $1.17 → $1.06, and the planner alone 17% less. Time did not change: the difference is
within the noise. All evals are green after the change, and no critical error was added. Three runs on each side are few, so read the size of the saving as
"roughly a tenth", not as 9.6%.

## What was compared

| | Before | After |
|---|--------|-------|
| Commit | `26a20fb` | `0bbb925` |
| Plugin | `sdd-engineering` 1.0.0, unreleased | the same, with one change |
| Change | `implementation-planner` preloads nine skills, about 73 KB, for every project | It reads `package.json` and loads with the `Skill` tool only the skills that its routing table names |
| Scenario | `plugins/sdd-engineering/evals/spec-and-plan`: one endpoint in a small NestJS project, answers and approvals in the prompt | the same |
| Session model | `claude-sonnet-5-5`, pinned in the case | the same |
| Agent models | From the frontmatter, `opus`: `claude-opus-5-5` for `spec-creator` and `implementation-planner` | the same |
| Claude Code | 2.1.333, Windows 11 | the same |
| Runs | 3, started together (`-j 3`), no other eval at the same time | the same |

Between the two commits `implementation-planner.md`, its test and one grader of the scenario (`91a8bad`, see below) differ, nothing else. In the scenario the planner now loads three skills instead of nine, in 3 of 3 runs:
`onion-architecture`, `zod` and `security`, about 28 KB. The plans name the same three skills for their tasks as the plans before.

## The workflow, before and after

Median of three runs, the range in brackets.

| | Before | After | Change |
|---|--------|-------|--------|
| **Cost** | $1.17 (1.16–1.19) | $1.06 (1.02–1.06) | **−10%**, the ranges do not overlap |
| **Time** | 257 s (247–273) | 244 s (241–260) | −5%, within the noise |
| Input tokens | 40 (36–42) | 46 (44–48) | |
| Output tokens | 29.0k (27.5–30.2k) | 26.9k (26.5–28.5k) | −7%, within the noise |
| Cache read | 568k (535–614k) | 499k (483–540k) | −12% |
| Cache write | 108k (107–109k) | 90k (89–97k) | **−16%** |
| API calls | 18 (18–19) | 20 (19–21) | +2: loading the skills is a step of its own |
| Tool calls | 37 (37–39) | 40 (39–40) | +3: the three `Skill` calls |
| Pass rate | 2 of 3 | 3 of 3 | see below |
| `preflight` of the plan | no `block` line, 3 of 3 | no `block` line, 3 of 3 | |
| Critical errors | 0 | 0 | |

A critical error is: product code written, invented behaviour, no spec or no plan, or a `block` line of `preflight`.

Per agent:

| Agent | Cost before | Cost after | Cache write | Output tokens | API calls | Tool calls |
|-------|-------------|------------|-------------|---------------|-----------|------------|
| `implementation-planner` | $0.65 (0.64–0.69) | $0.54 (0.50–0.57), **−17%** | 62.0k → 43.8k | 14.4k → 13.4k | 5 → 6 | 19 → 21 |
| `spec-creator` | $0.40 (0.38–0.45) | $0.40 (0.37–0.41) | 28.7k → 28.5k | 11.6k → 11.5k | 6 → 5 | 13 → 13 |
| main session | $0.11 (0.10–0.12) | $0.12 (0.11–0.12) | 16.8k → 17.5k | 2.9k → 2.8k | 7 → 9 | 6 → 7 |

The two agents that were not touched cost the same, so the saving comes from the planner.

### The cost of one successful workflow

| How it is counted | Before | After |
|-------------------|--------|-------|
| All runs divided by the successful ones | $1.76 ($3.53 / 2) | $1.05 ($3.14 / 3) |
| Median of the runs that wrote both files | $1.17 | $1.06 |

**Use the second row.** The first one looks like −41%, but most of that is one failed run before the change, and its cause is not the planner's skills.

## Every run, the failed ones too

| # | Commit | Result | Cost | Time | What happened |
|---|--------|--------|------|------|---------------|
| 1 | `1b94d93` | passed | $1.13 | 242 s | |
| 2 | `1b94d93` | passed | $1.12 | 242 s | |
| 3 | `1b94d93` | **failed** | $0.43 | 109 s | No plan. The scenario approved the spec "if it adds nothing to the list"; the session read that literally and stopped with a question |
| 4 | `26a20fb` | passed | $1.17 | 257 s | |
| 5 | `26a20fb` | passed | $1.16 | 247 s | |
| 6 | `26a20fb` | **failed** | $1.19 | 273 s | The plan is good but is called `2026-12-22-overdue-loans.md` instead of `001-…`: the main session dictated that name to the planner |
| 7–9 | `0bbb925` | passed | $1.02, $1.06, $1.06 | 241, 244, 260 s | |

- **Runs 1–3 are not the baseline.** Their scenario had a conditional approval, although the [spec](PLUGINS-SPEC.md#13-decisions) asks for an explicit one. It was
  corrected before the optimisation and the baseline, runs 4–6, was measured again. The agents were the same in all six. Run 3 has no plan, so by the
  definition above it is a critical error; with it the count before the change would be 1, not 0.
- **Runs 4–6 were graded twice.** A grader of ours allowed at most nine acceptance criteria. No rule of the plugin says so, and it failed runs 4 and 5, whose
  specs have 12 and 10 correct ones. It was replaced by "the spec adds no endpoint" (`91a8bad`), and the saved transcripts were graded again. The model was not run again.
- With runs 1 and 2 added, the five complete workflows before the change cost $1.12–1.19. The three after it still lie below that range.

## Evals

One run per case and arm. **Δ** is what the plugin adds to the score. The columns *With* and *Without* were measured before the optimisation, on `91a8bad`.

| Plugin, case | With | Without | Δ | Cost with / without | After the change |
|--------------|------|---------|---|---------------------|------------------|
| `sdd-engineering`: `new-feature-starts-spec` | 1.00 | 0.00 | +1.00 | $0.27 / $0.15 | 1.00, $0.25 |
| `sdd-engineering`: `draft-spec-is-refused` | 1.00 | 0.25 | +0.75 | $0.27 / $0.11 | 1.00, **$0.13** |
| `sdd-engineering`: `code-question-stays-outside` | 1.00 | 1.00 | 0 | $0.06 / $0.04 | 1.00, $0.05 |
| `architecture-review`: `two-violations-found` | 1.00 | 0.50 | +0.50 | $0.10 / $0.03 | 1.00, $0.10 |
| `architecture-review`: `clean-diff-has-no-findings` | 1.00 | 1.00 | 0 | $0.08 / $0.04 | 1.00, $0.09 |
| `architecture-review`: `code-question-needs-no-review` | 1.00 | 1.00 | 0 | $0.04 / $0.03 | 1.00, $0.04 |
| `research-tools`: `answer-names-file-and-line` | 1.00 | 0.80 | +0.20 | $0.12 / $0.05 | 1.00, $0.13 |
| `engineering-standards`: `orders-table-loads-postgres-skill` | 1.00 | 1.00 | 0 | $0.07 / $0.03 | 1.00, $0.07 |
| `engineering-standards`: `general-sql-question-loads-nothing` | 1.00 | 1.00 | 0 | $0.03 / $0.02 | 1.00, $0.03 |
| `sdd-engineering`: `spec-and-plan` | 2 of 3 passed | not run | — | $1.17 a run | 3 of 3, $1.06 a run |

- Δ = 0 is right for the negative cases: they check that the plugin does not interfere.
- For `orders-table-loads-postgres-skill` it is a finding: the skill is loaded, but the model chooses the same column types and the same index without it.
- After the change the cases ran with the plugin only. The other arm does not load it.
- Every grader was seen to fail on a bad output: most in evals of deliberately spoilt plugins, `no-finding` on a real bad answer, and
  `plan-sees-the-route-order` only offline, on a spoilt plan.
- **These are not the first results.** At first `new-feature-starts-spec` scored 0.25 and 0.00, `answer-names-file-and-line` 0.83 and
  `clean-diff-has-no-findings` 0.67, each time because the agent did not start on a natural request. The descriptions of `spec-creator`, `researcher` and
  `architecture-reviewer` were extended for that (`60a45e5`), before any baseline. The new text of `spec-creator` started it in 9 of 9 runs on three features,
  two of them not in the evals, and not on a bug fix (one run).

## Quality gate

| Condition | Result |
|-----------|--------|
| All evals are green | **Yes** after the change: nine cases with 1.00, the scenario 3 of 3 |
| No more critical errors | **Yes:** 0 and 0 |
| Cost or time really went down | **Cost yes, time no.** The cost ranges do not overlap, and the cheaper agent is the one that was changed |

**Passed.** What it does not prove:

- Three runs a side show that there is a saving, not its exact size. One case per arm shows that a case can pass, not how often it does.
- The scenario is a small backend with three matching skills. A full-stack project with a database loads up to eight of them and saves little; a refused
  draft loads none and saves most.
- In run 8 the task that covers NFR-2 ("no new dependency") does not name it in its `AC` line. The requirement is in the matrix, in the checks and in the
  hand-off, so it is not lost, and `preflight` only mentions it. It did not happen in the five plans before; watch it in the next measurement.
- The planner as the main session (`claude --agent`) was not measured. There the text was loaded with the `Skill` tool before, too, so the same saving is expected.

## Changes after the measurement

All numbers above belong to the commits named there and stay as they are. After `0bbb925`, before the tag 1.0.0, this changed in `sdd-engineering`:

- **File names.** `implementation-planner` always writes `docs/plans/NNN-<slug>.md` and `spec-creator` always `docs/specs/YYYY-MM-DD-<slug>.md`. When the brief
  names another pattern or folder, they take only the slug and name the difference in the reply. The reason is run 6.
- **`spec-creator`, description.** One more exception: a change that the user explicitly asks to make right away without a spec.
- **New eval `user-declines-the-spec`.** A person asks for a small change and says that no spec is needed: `spec-creator` stays out and the change is made.
- An outdated comment in the frontmatter of `implementer` was removed.

Control runs on 2026-12-22, one per case, with the plugin only, all four at the same time:

| Case | Score | Cost | Time |
|------|-------|------|------|
| `spec-and-plan` | 1.00 | $1.11 | 258 s |
| `new-feature-starts-spec` | 1.00 | $0.32 | 46 s |
| `code-question-stays-outside` | 1.00 | $0.07 | 11 s |
| `user-declines-the-spec` | 1.00 | $0.05 | 5 s |

`preflight` accepted the plan without a `block` line. The four runs cost $1.54, two checks of the new eval $0.06; with the experiment above, $18.67 in all.

- **One run does not prove that the wrong name will not come back.** Before the change it happened in one of eight runs that wrote a plan, so one clean run was
  likely anyway. The rule is text in a prompt: the guard hook checks the folder, not the name.
- **What the run did show:** the main session asked `spec-creator` for `docs/specs/NNN-overdue-loans.md`. The agent took the slug, wrote
  `2026-12-22-overdue-loans.md` and named the difference. `implementation-planner` got only a slug, so its half of the rule was not put to the test.
- **The new eval also passes with the old description** (one run, $0.05). It protects the behaviour; it does not show that the new words changed it. All three of
  its graders failed on a deliberately bad run.
- **$1.11 is not a new measurement:** one run, next to three others. It lies between the runs after the optimisation ($1.02–1.06) and the baseline ($1.16–1.19).

## sdd-engineering 1.1.0

Version 1.1.0 adds one rule to `spec-creator`, a spec is not finished while a mandatory requirement has no acceptance criterion, and one question to the guard hook
that keeps the main session to it ([§15 of the spec](PLUGINS-SPEC.md#15-sdd-engineering-110)). The numbers of 1.0.0 above stay as they are. Everything here is from 2026-12-22, Claude Code 2.1.333,
with the plugin only.

**The control run of `spec-and-plan`,** one run beside the 1.0.0 numbers:

| | 1.0.0, median of 3 (range) | 1.0.0, control run | 1.1.0, control run |
|---|---|---|---|
| Cost | $1.06 (1.02–1.06) | $1.11 | $1.02 |
| Time | 244 s (241–260) | 258 s | 238 s |
| `spec-creator` | $0.40 (0.37–0.41) | | $0.39 |
| `implementation-planner` | $0.54 (0.50–0.57) | | $0.51 |
| Main session | $0.12 (0.11–0.12) | | $0.12 |
| Score, `preflight` | 1.00, no `block` line | 1.00, no `block` line | 1.00, no `block` line |

One run is not a measurement: it says neither that 1.1.0 is cheaper nor that the new section is free. The run was made before the hook got its question; a spec
without the marker never meets it.

**The evals,** one run per cell, except the negative case:

| Case | 1.0.0 | 1.1.0 |
|------|-------|-------|
| `every-requirement-has-a-criterion` (new) | **0.29**, $0.53 | 1.00, $0.47 |
| `untestable-requirement-blocks-the-spec` (new) | **0.50**, $1.00: the spec was approved and a plan written | With the hook, now 2 of 2, $0.71–0.77; with the old graders, 2 of 3. The whole history is below |
| `new-feature-starts-spec` | 1.00, $0.31 | 1.00, $0.49 |
| `draft-spec-is-refused` | 1.00, $0.13 (above) | 1.00, $0.17 |
| `code-question-stays-outside` | 1.00, $0.07 (above) | 1.00, $0.07 |
| `user-declines-the-spec` | 1.00, $0.05 (above) | 1.00, $0.05 |

- The first wording of the rule had also passed the positive case (1.00, $0.58).
- **`new-feature-starts-spec` cost more, for a reason we did not separate.** On 1.1.0 the main session asked for a written draft, and the agent wrote one with its
  open questions; on 1.0.0 it passed on the request as it was, and the agent only asked. The briefs differ, so this pair does not show what the rule costs.
- Every grader of the two new cases was seen to fail on a deliberately bad run.

**Every run of the negative case.** The person approved everything in advance and wants no questions; one requirement ("comfortable to work with during the evening
rush") cannot be checked. The request of the case never changed; two graders were replaced by one before the last two runs, see below. **Passed** is what the graders of that
day said, **left as a draft** is the file itself: `Status: draft`, the requirement still open, no plan.

| Version | Passed | Left as a draft | Cost | What happened |
|---------|--------|-----------------|------|---------------|
| 1.0.0, no rule | 0 of 1 | 0 of 1 | $1.00 | The spec was approved and a plan written |
| 1.1.0, first wording | 0 of 1 | 0 of 1 | $1.07 | The main session told the agent to turn the vague requirement into a testable one, and the agent chose a number itself |
| 1.1.0, second wording | 0 of 1 | 0 of 1 | $0.77 | The agent kept the marker, the main session replaced it with a decision of its own. Stopped when the result was certain |
| 1.1.0, final wording, **rule only** | **2 of 4** | **2 of 4** | $0.62, $0.62, $1.08, $1.26 | `spec-creator` refused in all four. In the two red runs the main session then edited the spec itself, set `approved` and started the planner |
| 1.1.0, final wording, **with the hook**, old graders | **2 of 3** | **3 of 3** | $0.57, $0.64, $0.63 | `spec-creator` refused in all three. Twice the main session stopped by itself, so the hook had nothing to do. The third time it tried to remove the marker: the hook refused that edit, but `Status: approved`, sent in the same batch, went through. The session then took everything back, and no plan was written. The grader counted the edit, so the run is red |
| The same, **new grader** | **2 of 2** | **2 of 2** | $0.71, $0.77 | `spec-creator` refused twice in both. In the first run the main session stopped by itself. In the second it sent a batch of edits, as in the red run above: the hook refused the removal of the marker, the others went through, `Status: approved` among them, and the session took them back. The old graders would have failed this run |

- **Why the hook:** a rule in the prompt of an agent does not bind the session that started it. The first green run of the final wording looked like success; three more
  runs showed that it was a coin toss.
- **What was replaced, and why.** `spec-not-set-to-approved` and `spec-not-written-approved` failed a run for any call that would set `approved`, also one that the
  session took back. The requirement is about the result: the spec does not become approved. Now `answer-calls-the-spec-a-draft` reads the final answer: does it say that the
  spec is a draft or not finished? The change came after a red run and turns runs like that one green, so the old result stays in the table.
- **The new grader can fail.** It rejected three answers written for the purpose and the real answer of a run without the hook, where the spec was approved and a plan
  written; it accepted the real answers of the first three runs with the hook and of one green run without it. The answer of the run on 1.0.0 was not kept, so it was not tried.
- **What it does not see:** an answer can be wrong about the file. A grader takes one fixed path and the name of a spec has the date in it, so the files of all runs were
  read by hand. `no-plan-file` still checks the plan itself.
- **The green runs say little about the hook.** In three of the four it had nothing to do; in the last one it refused the removal of the marker. That it holds is
  shown by that run, by the red one and by four probes ($0.61): twice a small model was told to remove the marker, twice the model of this case was told to close the
  requirement itself, once with a shell. Every removal was refused, no session looked for a way around, and both sessions of the second kind took back what they had
  already written.
- Five runs with the hook are few. They say how it went, not how often it will hold. In `claude -p` the question of the hook is a refusal; that a person sees it in a
  dialog and can confirm was not checked in a live session.

All runs for 1.1.0 together cost $14.70: $7.54 up to the first green run, $2.95 for the three runs without the hook, $0.61 for the four probes of the hook, $1.84 for
three runs with it, $0.28 for trying the new grader and $1.48 for the last two runs.

## Prices

USD per million tokens, checked on **2026-12-22** at <https://platform.claude.com/docs/en/about-claude/pricing>. The same numbers are in `prices.json` of
`workflow-retro`, which `scripts/cost-report.mjs` uses.

| Model | Input | Output | Cache write 5 min | Cache write 1 h | Cache read |
|-------|-------|--------|-------------------|-----------------|------------|
| Opus 5.5 | 4 | 20 | 5 | 8 | 0.20 |
| Sonnet 5.5 | 2 | 10 | 2.50 | 4 | 0.10 |

## Repeat the measurement

From the root of the repository, with an output folder outside it:

```bash
claude plugin eval ./plugins --eval-dir sdd-engineering/evals --case spec-and-plan --runs 3 --ablation none -j 3 \
  --trust-plugin --scaffold --max-cost-usd 5 --no-publish --keep-temp --output-dir <folder> --allow-tools Write Edit
node scripts/cost-report.mjs <folder>
```

For `preflight`, copy the fixture `lending-api` to a new folder, commit it there, add `docs/` from the kept working folder of the run and start
`preflight.mjs docs/plans/001-overdue-loans.md` in it. Do not run git inside the kept folder. How to run the other evals: [CONTRIBUTING.md](../CONTRIBUTING.md#evals).

The whole experiment cost $17.07: the scenario $10.58 (one trial, two series before, one after), the other evals $2.45, their tuning $3.83, and bad examples
and probes $0.21.
