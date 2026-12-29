![A sprint board with seven tasks in four columns](assets/aiplanner.jpg)

# AIPlanner for VS Code

AIPlanner shows the project plan, task progress, and test results in VS Code. You can use Codex or Claude Code to do a task. You decide when to accept the result.

[Download v0.10.5](https://github.com/kocyigitkim/aiplanner/releases/download/v0.10.5/codex-plan-manager-0.10.5.vsix) · [Installation guide](INSTALL.md) · [Codex CLI](INSTALL.md#codex-cli) · [Claude Code](INSTALL.md#claude-code)

The task screens show sample data in VS Code.

## Project Memory and Impact Analysis

[Version 0.10.5](INSTALL.md#upgrade-to-version-0105) adds **Project Memory** below the development plan.
Open a record to review its task, files, tests, and decisions.
Use **Impact Analysis** before a change to identify related tasks and tests.
Check the evidence before you approve a finding for use by Codex or Claude Code.

Right-click a task. Select **Record a Decision, Rule, or Change Request**.
Enter the reason for each decision or rule. For a change request, enter the request ID.
Select the other tasks that need a change. Enter one proposed replacement for each task.
Open **Impact Analysis** to compare the previous value with the proposal.
Tasks with related files or dependencies can require review. The request does not change the plan.

New runs store the task requirements, acceptance criteria, design limits, and task rules.
Open **Memory details** to compare the saved values with the current values.
For older runs, the report shows only the available information.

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
