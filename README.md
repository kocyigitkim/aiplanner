![A sprint board with seven tasks in four columns](assets/aiplanner.jpg)

# AIPlanner for VS Code

AIPlanner shows the project plan, task progress, and test results in VS Code. You can use Codex or Claude Code to do a task. You decide when to accept the result.

[Download v0.10.6](https://github.com/kocyigitkim/aiplanner/releases/download/v0.10.6/codex-plan-manager-0.10.6.vsix) · [Installation guide](INSTALL.md) · [Codex CLI](INSTALL.md#codex-cli) · [Claude Code](INSTALL.md#claude-code)

[Project Memory](#project-memory) · [Impact Analysis](#impact-analysis) · [Change requests](#change-requests) · [Upgrade to v0.10.6](INSTALL.md#upgrade-to-version-0106)

## Project Memory

Use a task record to check a decision, the files it affected, and the test results.

Open **Plan Manager → Project Memory → Task history**. Select a record to open **Memory details**. The example below shows a completed task from Sprint 11 of Okuma Rafı.

In version 0.10.6, select **Overview** to see the task sequence and the test results. Select **Replay** to see each step again. This action does not run the tests.

Select an image to open a larger view.

![The Clear search step shows two books. The test results show 28 of 28 tests passed.](assets/project-memory.jpg)

When a reader clears the title search, the reading status filter must stay active. An existing test checked both filters during a book edit. It did not check this operation separately.

The team added `tests/filter-reset.test.cjs`. The task rules prohibited changes to the interface and to existing files. After the run, the team compared the file changes with the original plan.

Select **Files** to find a file. Select **History** to compare the saved requirements with the current requirements. Select **Text report** to read the full report as text.

| In the report | What to check |
| --- | --- |
| Recorded rules and design criteria | Read the objective, decision, reason, alternative, and design limits at the start of the run. |
| Current task rules and design criteria | Compare the current requirements with the saved requirements. This section appears if they differ or if the earlier record has no saved requirements. |
| Files and symbols | Find the files and code symbols that the extension could identify. |
| Evidence | Compare the test results with the acceptance criteria. |
| Source | Identify the task and the run that supplied the evidence. |

### Check each acceptance criterion

Select a criterion to read its evidence. The count shows how many criteria have evidence. Check the evidence before you accept the task.

![Two open criteria show the test file and the results for Clear search and Reset status.](assets/memory-evidence.jpg)

| Operation | Result in Sprint 11 |
| --- | --- |
| Clear the title search. | The reading filter stayed active. The shelf showed *Harbor Lights* and *Forest Walk*. |
| Reset the reading status. | All four titles appeared in their original order. |
| Compare the saved data with the initial data. | All four book records were unchanged. |

The individual test passed. All 28 tests in the project also passed. **Complete** is the task status. **Observed** is the state of the memory record. Acceptance of a task does not verify each finding.

[Find, verify, and back up records](INSTALL.md#project-memory)

## Impact Analysis

Before you change a task, right-click it in **Development Plan**. Select **Impact Analysis**. To examine a specific file, open that file in the editor first. The report does not start a run or change the plan.

![Impact Analysis shows Medium risk, incomplete dependency data, the planned and observed test file, and two test results.](assets/impact-analysis.jpg)

[Check the regression test results](INSTALL.md#check-the-regression-test-results) in the installation guide.

Select a task under **Related tasks** to open its details. Select **Project Memory** to return to the task record when a record is available.

In Sprint 11, the test file appears under **Proposed and observed files**. The plan specified the file. The run record also includes it. The earlier **Forecast** was **High**. The current report shows **Medium** because dependency data is still incomplete. The project had no Git index. Check file references manually before you exclude a possible effect.

| Report section | Action |
| --- | --- |
| Proposed files | Check which files the task can affect. Confirm the scope before you edit them. |
| Observed files | Examine recorded file activity outside the proposed list. A read operation does not show that a file changed. |
| Dependency paths | Follow the path from the selected file to each file that uses it. |
| Related tasks | Check tasks that share files or use a dependent file. |
| Regression tests | Check the results and source references. Run the applicable tests again after a change. |

A report can omit sections if no data is available. An empty list does not prove that a change has no effect.

### Change requests

Use **Record a Decision, Rule, or Change Request** on the task menu. A request records the reason, the request ID, and a proposed replacement for each selected task.

- For a direct change, compare **Before** with **Proposed value**.
- For **Review only**, check the related file or prerequisite. The request does not specify a replacement for this task.
- If the task changed after the request, compare the current value with both recorded values before you edit the plan.

The request does not apply the change. [Record a request and check the affected tasks](INSTALL.md#record-a-change-request).


## Plan work with Codex or Claude Code

Select a planning provider. Check the proposed decisions, alternatives, rules, design limits,
files, affected tasks, and change requests in the preview. Check the dependency paths and tests.
Approve the plan only if the scope is correct.

Each new AI task needs at least two acceptance criteria. The agent must read the task and
check its impact before it starts work through MCP. If the task scope changes during the run,
check the revised plan and start a new run. Supply evidence for each criterion before acceptance.

## Find the next task

The project tree shows the phases, sprints, and tasks. Select a task to see its acceptance criteria and work history.

![The Reading List project tree and the history of the Search notes task](assets/panel.jpg)

The two progress indicators have different functions.

- **Sprint progress** shows the number of tasks that you accepted. In this example, you accepted 2 of 7 tasks.
- **Task progress** shows the number of steps that the tool completed. The tool completed 1 of 2 steps (50%).

## Run a task

1. Open a project folder that you trust.
2. Select a task with no open prerequisites.
3. Check the acceptance criteria.
4. Select **Run with App Server** for Codex or **Run with Claude Code** for Claude.
5. Check each request for permission before you approve it.

![Task controls for Codex, Claude Code, and the Strict design mode](assets/launch.jpg)

**Strict** mode gives the tool your design rules. These rules do not control file access or command execution.

## Check the result

For example, the search function must find both “Tree” and “tree”. When you clear the filter, all five notes must appear again.

![The same task before the test and after acceptance, with evidence for both criteria](assets/workflow.jpg)

1. Examine the file changes.
2. Run the project tests.
3. Compare the results with each acceptance criterion.
4. If all tests pass, select **Accept with evidence**.
5. Enter the result for each criterion.

The tool can submit a task for review. Only you can accept the task.

## Import a plan

You can use a local plan without an AI account. To import a Markdown file, use this format.

```markdown
## Phase 1 — Library
### Sprint 1 — Search
- [ ] Add a filter for the author.
- [ ] Show all notes when the user clears the filter.
```

## Data and permissions

AIPlanner stores the plan and task history in a local SQLite database. The AI provider can receive task instructions, project data, and design rules. Provider fees can apply.

Optional Codex hooks can record file names and task data. Examine the hook configuration before you enable it.

## Build the extension

Install Node.js 22.13 or later. Install the Codex CLI for the tests. Run these commands in the repository folder.

```sh
npm ci
npm run build
npm test
npm run package
```

The output file is `codex-plan-manager.vsix`. To start the Extension Development Host, press **F5** in VS Code.
