// Run with: node --test .claude/team/session-status.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { clean, hookReply, openQuestions, parseState, parseTeam, pendingFor, render, stageRow } from "./session-status.mjs";

const team = parseTeam(`# Team

## People

| Role | GitHub username | AI-DLC question labels | Answers questions about |
|---|---|---|---|
| Engagement Manager | @Ann | Product owner | Scope |
| Solution Architect | @bob | Architect | Integrations |
| Developer | @cat | Developer | Code |

## Stages

| Stage | Owner | Approvers in GitHub |
|---|---|---|
| Requirements | Engagement Manager | Solution Architect |
| Mockups | Developer | Engagement Manager |
| Domain design, units, contracts | Solution Architect | Engagement Manager, Developer |
`);
const graph = [{ slug: "requirements-analysis", name: "Requirements Analysis", number: "2.3" }];
const questions = `# Questions

## Q1. [Product owner] Who approves a leave request?
A. Line manager
X. Other (please specify)

[Answer]: A

## Q2. [Architect] How will users log in?
[Answer]:

## Q3. [Product owner] Which countries?
[Answer]:

## Q4. [Lawyer] How long is data kept?
[Answer]:

## Q5. [Architect] Which calendar?
[Answer]:
The company calendar

\`\`\`
## Q9. Example
[Answer]:
\`\`\`

## Consolidated Summary Confirmation
[Answer]:
`;
const state = (mark) => parseState(`- **Project**: Leave app
- **Status**: Running
- **Current Stage**: requirements-analysis

- [x] intent-capture — EXECUTE
- [${mark}] requirements-analysis — EXECUTE
`);
const pull = (extra) => ({
  number: 12, url: "https://github.com/o/r/pull/12", author: "ann", requested: [], reviews: new Map(),
  state: state("-"), questionFiles: [], ...extra,
});
const brief = (items) => items.map(({ users, text }) => [users.join(), text]);

test("finds only the questions with no answer", () => {
  assert.deepEqual(openQuestions(questions).map(({ id, label }) => [id, label]),
    [["Q2", "Architect"], ["Q3", "Product owner"], ["Q4", "Lawyer"], [null, null]]);
});

test("sends each question to its role, and the rest to the stage owner", () => {
  const items = pendingFor(pull({ questionFiles: [{ stage: "requirements-analysis", questions: openQuestions(questions) }] }), team);
  assert.deepEqual(brief(items), [
    ["bob", "Q2. How will users log in?"], ["ann", "Q3. Which countries?"],
    ["ann", "Q4. How long is data kept?"], ["ann", "Confirm: Consolidated Summary Confirmation"],
  ]);
});

test("matches AI-DLC stages to TEAM.md rows", () => {
  const row = (slug) => stageRow(team, slug)?.stage;
  assert.equal(row("requirements-analysis"), "Requirements");
  assert.equal(row("refined-mockups"), "Mockups");
  assert.equal(row("units-generation"), "Domain design, units, contracts");
  assert.equal(row("contract-design"), "Domain design, units, contracts");
  assert.equal(row("nfr-requirements"), undefined);
});

test("follows a stage through review", () => {
  assert.deepEqual(brief(pendingFor(pull({}), team)), [["ann", "No open questions, so continue the stage in Claude"]]);
  assert.deepEqual(brief(pendingFor(pull({ state: state("?") }), team)), [["bob", "Review the pull request"]]);
  assert.deepEqual(brief(pendingFor(pull({ state: state("?"), reviews: new Map([["bob", "CHANGES_REQUESTED"]]) }), team)),
    [["ann", "Make the changes the reviewers asked for"]]);
  assert.deepEqual(brief(pendingFor(pull({ state: state("?"), reviews: new Map([["bob", "APPROVED"]]) }), team)),
    [["ann", "Approve the stage in Claude, then merge"]]);
  assert.deepEqual(brief(pendingFor(pull({ state: state("?"), requested: ["bob"], reviews: new Map([["bob", "CHANGES_REQUESTED"]]) }), team)),
    [["bob", "Review the pull request"]]);
  assert.deepEqual(brief(pendingFor(pull({ requested: ["bob"] }), team)), [["ann", "No open questions, so continue the stage in Claude"]]);
  assert.deepEqual(brief(pendingFor(pull({ state: null, requested: ["cat"] }), team)), [["cat", "Review the pull request"]]);
});

test("splits the status into you and others", () => {
  const pulls = [pull({ questionFiles: [{ stage: "requirements-analysis", questions: openQuestions(questions) }] })];
  const text = render({ login: "Bob", team, pulls, mainStates: [], graph });
  assert.match(text, /for @Bob \(Solution Architect\)/);
  assert.match(text, /Leave app: Requirements Analysis \(2\.3\), in progress, \[PR 12\]/);
  assert.match(text, /Waiting on you:\*\*\n- Q2\. How will users log in\?/);
  assert.match(text, /Waiting on others:\*\*\n- @ann \(Engagement Manager\): 3 questions to answer/);
  assert.match(render({ login: null, team, pulls, mainStates: [], graph }), /Waiting on people:\*\*\n- @bob/);
});

test("says so when GitHub can't be read", () => {
  const text = render({ login: null, team: { people: [], stages: [] }, pulls: [], mainStates: [], graph, problem: "GitHub could not be read." });
  assert.match(text, /unknown\. GitHub could not be read/);
  assert.doesNotMatch(text, /nothing/);
});

test("keeps repository text to one harmless line", () => {
  assert.equal(clean("Pick\n\n## <b>one</b> [x](y)"), "Pick ## bone/b x(y)");
  assert.equal(clean("a".repeat(200)).length, 140);
});

test("shows the status itself in a terminal, and asks Claude to in the cloud", () => {
  assert.match(hookReply("**Hi**", false).systemMessage, /^Hi$/);
  assert.equal(hookReply("**Hi**", true).systemMessage, undefined);
  assert.match(hookReply("**Hi**", true).hookSpecificOutput.additionalContext, /Start your first reply/);
});
