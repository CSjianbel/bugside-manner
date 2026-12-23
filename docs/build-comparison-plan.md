# Plan: does the structured build swarm beat the alternatives?

Status: **draft, needs approval.** Nothing here has been run.

## 1. Question

The build swarm (`docs/build-swarm.md`) built the task manager with defined roles, tests written first by QA, a review loop and enforced permissions. It cost about $48.61 and produced about 1,485 passing tests. We have no evidence that this structure was worth it. This experiment builds the same app in other ways and compares the results.

**Hypothesis, to be tested and not assumed:** the structured swarm produces fewer defects per dollar than one agent, and than an unstructured swarm.

## 2. The arms

All arms get the same inputs: `docs/plan.md`, `docs/contracts.md` and the five team briefs (`build-swarm/teams/`), at the same starting commit. None of them may see `.claude/agents/`, `build-swarm/lead-prompt.md` or the finished app.

| Arm                       | What runs                                                                                                                | Answers                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| **A. Structured**         | The build we already did: five leads, QA/junior/senior/security/UX roles, review loop, enforced permissions, integrator. | The baseline. Its data already exists.          |
| **B. Single**             | One Claude Code session builds all five parts in order from the same brief. No roles, no subagents.                      | Is the structure better than one capable agent? |
| **C. Unstructured swarm** | One lead is told to use as many subagents as it needs, with no defined roles, no test-first rule and no review loop.     | Do defined roles beat blind fan-out?            |
| D. Human-driven           | You prompt several Claude Code sessions by hand, one per service.                                                        | Optional. See below.                            |

Arm D is not a controlled arm. Your prompts, pace and judgment vary, so it can't be repeated. Run it only if you want the story, and record your time and the number of times you stepped in. Don't put it in the comparison table.

## 3. Controls

- Same model and effort for every arm: Sonnet 5.5 at medium effort, as in arm A.
- Same starting commit, in a fresh checkout. Remove `.claude/agents/` and `build-swarm/` from arms B and C.
- Same hard cost cap per arm (suggest $100) and the same resume procedure after usage limits.
- Same tools and the same permission limits for the leads: edit only inside the repo, no push, no installing packages beyond the pre-installed set.
- Same database setup: the test MySQL on port 3307.
- Do not tell arms B and C that a comparison is happening or what the other arms did.

## 4. How to score

Score with checks the agents never saw. Arm A's own tests can't be the judge, because arm A's QA agent wrote them.

1. **Hidden acceptance suite.** A set of API and end-to-end tests written from `docs/contracts.md` alone, kept outside the repo. Run it against every arm's finished stack. Primary metric: pass rate.
2. **Integration defects.** After each arm's work is merged, count the failures that only appear when the services run together, and rate their severity.
3. **Independent security review.** Run the same security-review agent, with the same prompt, on every arm. Count findings by severity.
4. **Test quality.** Run mutation testing (for example Stryker) on each arm's own tests. Count of passing tests alone is not a measure of quality.
5. **Static checks.** Typecheck, lint and format, pass or fail.
6. **Blind code review.** A fresh agent with a fixed rubric (correctness, structure, error handling, naming) scores each codebase with the arm labels removed. You score a sample yourself.
7. **Cost and effort.** Dollars, tokens, wall-clock time excluding usage-limit pauses, interruptions, and the number of times a human had to step in.

Report each metric per arm. Show the spread across runs, not only an average.

## 5. Run order

1. **Freeze arm A.** Save `build-swarm/runs/20261215-050352/` and the final commit hash. Its numbers are already in `docs/case-study/`.
2. **Write the hidden suite** from the contracts only, with a fresh agent that has not seen the code. Review it yourself. Keep it outside the repo.
3. **Make the starting checkout** (contracts, plan, briefs, skeleton, no agents).
4. **Pilot, one run of arm B**, then one run of arm C. Check the harness, the cost and the scoring before spending more.
5. **Score arms A, B and C** with section 4.
6. **Decide on repeats.** One run per arm is anecdotal. If the pilot shows a gap or a close call, run each arm at least 3 times. Run the structured arm again too, since we only have one run of it.
7. **Write up** the table, the gaps and the caveats. This replaces the "hypothesis" line in section 1 with a result.

## 6. Cost

Arm A cost about $48.61. We don't know what B and C cost, which is why step 4 is a pilot. If each costs about the same, a pilot is roughly $100 and three runs of each arm is roughly $450. Set the cap before launching, and stop an arm that reaches it.

## 7. What could make the result wrong

- **One run per arm** is noise, not a result. The spread across runs matters more than any single number.
- **The same model grades the work.** Use the hidden tests and mutation testing as the main evidence, and use agent review as a secondary signal.
- **The contracts favour arm A.** A contract-keeper agent wrote them for the structured build. Giving the same contracts to every arm is fair for the build, but it hides how well each arm would cope with an ambiguous spec. Consider a second experiment with a vaguer brief.
- **Leakage.** Arms B and C must not see the finished app, the case study or each other's output.
- **A clear spec flatters a single agent.** The brief here is detailed. The structure may matter more on vaguer or larger jobs.

A result where one agent matches the swarm on quality at lower cost is still a good outcome. It tells you when the structure isn't worth it.

## 8. Relation to phase 3

This compares **ways of building** the app. Phase 3's `--mode single` compares ways of **triaging a bug**. They are separate experiments and can share the scoring ideas: hidden tests, cost, time and interventions.
