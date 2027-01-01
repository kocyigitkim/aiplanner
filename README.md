# AIPlanner for VS Code

[Türkçe](README.tr.md) · [Türkçe kurulum](INSTALL.tr.md)

Plan a sprint with Codex or Claude Code. Follow each task in VS Code. Compare the test results with the acceptance criteria before you accept the work.

[Download v0.26.2](https://github.com/kocyigitkim/aiplanner/releases/download/v0.26.2/codex-plan-manager-0.26.2.vsix) · [Install](INSTALL.md) · [Upgrade](INSTALL.md#upgrade-to-version-0262) · [Set up Codex](INSTALL.md#codex-cli) · [Set up Claude Code](INSTALL.md#claude-code)

![VS Code shows the Okuma Rafı project tree and the two completed tasks in Sprint 12.](assets/sprint.png)

[New chats](#continue-work-in-a-new-chat) · [Task requirements](#check-the-task-requirements) · [Sprint 13](#example-from-sprint-13) · [Project Memory](#project-memory) · [Impact Analysis](#impact-analysis) · [Change requests](#change-requests)

## Language support in version 0.27.0

Run **Plan Manager: Change Language**. Select English, Turkish, German, Spanish, Italian, French or the VS Code language. You can change the panel language during a run. The task ID and test results stay the same.

[Set the panel and chat languages](INSTALL.md#select-a-language). The download link above is for version 0.26.2. That version does not include the language control.

## Changes in version 0.26.2

- Follow the active check and its elapsed time. The panel updates the test counts as it receives TAP results.
- Return to the panel to see the current run. You do not need to restart the run.
- Check the command, exit code and test totals in the review evidence.
- If the project has no npm test script, select the Node.js test command. Use a file such as `tests/example.test.cjs` in a Git repository with an initial commit.

## Changes in version 0.26.0

Open a trusted workspace. Run **Plan Manager: Open Orchestrator**. Select the project or the sprints to run. Check the task list before you start.

| Mode | Control |
| --- | --- |
| Supervised | Review each change. Start repairs manually. |
| Assisted | Permit repairs. You can enable automatic acceptance for low-risk tasks. |
| Autonomous | You can enable automatic acceptance for low-risk and normal-risk tasks. Protected changes still need approval. |

Set the provider, model and limits for each role. Use a separate model for routine work if necessary. Check the test results and the evidence before you accept a change.

Use **Usage** to compare token counts for each call. Include repeat reviews in your comparison. A task that stops early can use fewer tokens.

## Changes in version 0.21.5

[Check the installation](INSTALL.md#3-check-the-installation) · [Select project skills](INSTALL.md#select-project-skills) · [Read source code at task start](#tool-selection-for-mcp-tasks)

### Find the decision that blocks a task

Open **Plan Manager: Review pending decisions**. Each question shows the tasks that it affects. A critical question blocks the linked tasks until you confirm an answer.

![The Pending decisions list shows two questions for the Reading List project. The first question affects two tasks.](assets/v0.21.5/decisions.png)

In this sample plan, the team must decide what an empty search returns. [Review the requirement](INSTALL.md#review-a-requirement) before you start the filter task.

### Check the effect of a delay

Run **Plan Manager: Preview a schedule delay**. Select an unfinished task. Enter the delay in minutes. The preview keeps the plan unchanged.

![The delay report shows a 20-minute change, zero available slack and three changed finish times.](assets/v0.21.5/delay.png)

The filter task has no spare time. A 20-minute delay moves the finish time of the filter, count and browser test tasks. The forecast has low confidence because the sample has no recorded durations. [Try the preview](INSTALL.md#preview-a-delay).

### Check a GitHub release

Use **Plan Manager: Preview a GitHub release** to find commits without a task link. The command displays a report. It does not publish a release.

![The VS Code release preview shows ten commits between two AIPlanner revisions. None has a link to a task in the sample plan.](assets/v0.21.5/release.png)

This example compares [v0.10.11 with v0.21.5](https://github.com/kocyigitkim/aiplanner/compare/v0.10.11...v0.21.5) against the Reading List sample plan. All ten commits lack a task link in that plan. [Check your own repository](INSTALL.md#check-github-revisions).

## Continue work in a new chat

Open the project folder in VS Code. In the Command Palette, select **Plan Manager: Set up new chats**.

![The VS Code Command Palette shows Plan Manager: Set up new chats as the first result.](assets/set-up-new-chats.png)

Follow the [setup procedure](INSTALL.md#set-up-new-chats). Then start a new chat in the project folder. Ask a question in your language.

> Which task can I start next? Show the reason. Do not start the task.

The instructions tell the assistant to read the current plan before it reads project files. Plan Manager supplies the project name, work mode, active tasks, and next available task.

| Project state | Expected response |
| --- | --- |
| No plan | The assistant asks for the objective and limits. It prepares a plan for your approval. |
| A task is ready | The assistant identifies the task and checks its prerequisites. |
| A task is active | The assistant reports the current work and stops. |
| No task is ready | The assistant reports the status. Check for incomplete prerequisites or tasks that need review. |
| The connection fails | The assistant reports the problem and stops. It must not select work from a Markdown file. |

The instructions apply to chats that load the project files. They do not restrict file access. You can still [import a Markdown plan](#import-a-plan) when you choose.

The instructions specify ASD-STE100 Simplified Technical English for plans, decisions, progress reports, and evidence. Automatic checks detect some language errors and long sentences. Review technical terms and meaning before you approve the plan.

## Find a task in a sprint

Open **Plan Manager → Development Plan**. Select a sprint. Use **Filter tasks** to find a task by name.

Select a row to see the acceptance criteria and the last run. This example shows Sprint 12 of Okuma Rafı in VS Code on macOS.

![The selected task in Sprint 12 has two acceptance criteria for the browser tests.](assets/task-preview.png)

Under **Activity**, select **Open task** for the full record. In a sprint with more than 60 tasks, the row opens the task directly.

<img src="assets/task-activity.png" width="320" alt="Activity shows the last run and the Open task button.">

Expand **Dependency graph** in the sprint to check the order of the tasks.

## Check the task requirements

In a trusted project, expand **Project tools**. Select **Generate plan**. Enter the objective and select a provider. Examine the proposed tasks before you approve the plan.

For each AI task, the plan generator checks 17 fields and at least two different acceptance criteria. Use this table to check the content.

| Question | Fields to check |
| --- | --- |
| What must the task do? | **Objective** and **Technical requirements** |
| Which method will the agent use? | **Decision**, **Reason**, and **Alternative** |
| What must stay the same? | **Task rules** and **Design criteria** |
| What can the change affect? | **Expected files**, **Affected tasks**, and **Change requests** |
| How will you check existing functions? | **Regression tests** |
| Which actions must the agent do in sequence? | **Implementation steps** |
| Which limits apply? | **Constraints** |
| What must happen for each unusual input or failure? | **Edge cases** |
| Which result is necessary for completion? | **Definition of done** |
| How will you measure the result? | **Validation procedure** |
| When and how can you restore the previous behavior? | **Rollback strategy** |

### Example from Sprint 13

The first task changed the search function in `raf.js`. The second task added two browser tests. The reviewer had to accept the first task before the second task could start.

Open the first task. Expand **Requirements and decisions**. The six new fields follow **Regression tests**.

![The first task in Sprint 13 shows the six fields from Implementation steps to Rollback strategy.](assets/sprint-13-fields.png)

| New field | Example for the search change |
| --- | --- |
| Implementation steps | 1. Check how the search reads a prefix. 2. Change the prefix check in `renderRecords`. |
| Constraints | Change only `raf.js`. Keep the interface and saved books unchanged. |
| Edge cases | For `kitap: cilt: iki`, keep the second colon in the search text. |
| Definition of done | The title and author filters accept spaces before the colon. |
| Validation procedure | Run `node --test tests/search.test.cjs tests/search-spacing.test.cjs`. Make sure that all six tests pass. |
| Rollback strategy | If ordinary search gives a different result, revert only the prefix change in `raf.js`. |

The two new tests failed with the original search function. After the change, all 32 tests passed. The total includes the two new tests.

### Check progress and results

Check the approved steps in **Run history**. The assistant must keep the step names and sequence. Plan Manager adds a final step for regression tests and validation.

![The plan update for the second task lists the file check, the two browser tests, and the final validation step.](assets/sprint-13-steps.png)

Follow the second task in **Codex Activity**. At **2/3**, one step remains. At **3/3**, the task still needs your review.

<img src="assets/sprint-13-progress.png" width="440" alt="Codex has completed two of the three steps.">
<img src="assets/sprint-13-review.png" width="440" alt="All three steps are complete. The task is in review.">

Compare each result with the applicable edge case, validation check, and acceptance criterion. If a result is missing, check **Run history**. Correct the report before you accept the task.

A rollback strategy describes a recovery action. It does not authorize that action. Older tasks and tasks from Markdown files can have fewer fields.

## Run a task

1. Select a task with no open prerequisites.
2. Check the files and the design rules. In **Strict** mode, give the agent the limits for interface changes.
3. Select **Run with App Server** for Codex or **Run with Claude Code** for Claude.
4. Examine each request for permission before you approve it.
5. Check **Run history**. Examine the file changes and run the specified tests.
6. Compare the results with each acceptance criterion. If all criteria are satisfied, select **Accept with evidence**. Enter the result for each criterion.

The agent receives instructions to stop if the task requires a change of scope. Design rules do not control file access or command execution. The agent can submit a task for review. Only you can accept it.

<details>
<summary>Compare the evidence with the run history in Sprint 12</summary>

![The task view shows the evidence for the two browser tests beside the run history.](assets/task.png)

</details>

### Tool selection for MCP tasks

Plan Manager keeps the project design limits for every task. It omits optional design guides when the task preserves the interface or has a clear backend scope. Approved design briefs and explicit visual checks take priority. Required catalog checks remain in the task.

With compact progress, `start_task` can return source code in the same response as the run ID. The VS Code editor below shows one function from a real `sourceContext.functions` response. The full response contained four functions.

![The JSON excerpt shows bookQuotes on lines 251 to 254 and its call to validQuote. The excerpt is complete.](assets/v0.21.5/source.png)

Check `incomplete` and `truncated` before you reuse the code. If either value is `true`, read the missing code in the file. The `source` field still identifies the run as `MCP`.

Read `task.toolPlan` in the work response from `get_context`. The same plan is available in `get_task` with `bundle` set to `work`. The plan guides the agent. It does not change access permissions.

- For a small task, group local file reads. Read the test output directly. A small task has at most two implementation steps and three proposed files. Its risk is low or medium. The final validation step does not count. Use the same local tools for three implementation steps if only one file is outside the test paths and step three specifies tests in a named test file. Keep the file and risk limits. Report all three steps.
- For larger tasks, high risk or unknown scope, group up to eight function names from one JavaScript or TypeScript file in the `symbol` field of `get_file_context`. Separate the names with commas. Check missing or truncated code in the local file.
- For these larger tasks, use `test_evidence` in the test script for successful TAP output from 1,024 to 1,000,000 bytes. Keep the full output if a test fails. Use local commands if the tools are unavailable.

Read each function once. Request missing lines if an excerpt is incomplete. For a new request, send `sourceDigest` only if you still have the source. The server checks the file again. It can reuse a complete batch for a subset of the same functions. If the file changes, the server returns a new excerpt.

The source budget is 2,048, 4,096 or 8,192 UTF-8 bytes per request. Risk and file count determine the limit. All functions and adjacent headers share this budget. Local reads use the limit as a target. Expand the read if a check needs more code. The limit does not apply to required guides, acceptance criteria or test failures.

For a large task, read local helpers and named functions together after you verify the run ID. A batch can include the next function header to locate an edit. Requested functions have priority over headers.

For a small task, a client with script support can combine the start and the first read. For compact progress, set `path` to one expected JavaScript or TypeScript file. Set `symbol` to one to eight function names separated by commas. Both fields are optional as a pair. Check the run ID and compact mode first. Reuse the returned `sourceContext`. Check incomplete excerpts locally. A file read error cancels a new start. Use a second script for the known edits. Wait for each patch to succeed. Send its progress report immediately. Check the completed step and the next step. Run all required tests only after the last confirmation. Inspect the results before you submit evidence separately. Never repeat a confirmed step.

For larger tasks with low or medium risk, a script can run three or more known edits in sequence. Check each edit. Wait for Plan Manager to confirm its progress record before the next edit. Stop on an error or a new decision. Use separate calls if the client cannot check each result. Use separate edits for high or unknown risk.

After all progress checks pass, run all required tests together. Keep the full output for failures. Submit evidence separately for human review.

## Project Memory

Use **Project Memory** to find the reason for a change and the evidence from a run. Select **Task history**. Select a record to open **Memory details**.

![Project Memory shows one file, six evidence entries, and 30 passed tests for the search task.](assets/project-memory.png)

- **Overview** shows the task sequence and test results. Select **Replay** to see the sequence again. This action does not run the tests.
- **Files** lists the files in the record. Compare them with the expected files.
- **History** shows the recorded requirements and evidence. If the requirements changed, compare the recorded rules with the current rules.
- **Text report** opens a read-only copy in the editor.

### Compare the report with the evidence

For a task with all 17 fields, check the **Agent report** entries in the record. Compare the observations with the test output and the files from the same run. A later run can verify a file that an earlier run changed. Check both runs if the last run shows no file changes.

### Check each acceptance criterion

Expand a criterion to read its evidence. The count **2/2** means that both criteria have evidence. It does not show the number of tests.

![Two criteria show the search results. Decision gives the reason for a separate test file and the alternative.](assets/memory-evidence.png)

The Sprint 12 example uses a separate file, `tests/search-spacing.test.cjs`, for the two browser tests. This kept the test cases out of the shared test helpers.

| Test | Result in Sprint 12 |
| --- | --- |
| Search for a title or an author with repeated spaces. | The search found the correct books. A search for an absent name returned no books. |
| Search notes and quotations. Compare the saved data before and after each search. | The search found the correct records. The saved data did not change. |

**Complete** is the task status. **Observed** is the state of the memory record. Task acceptance does not verify each finding.

[Find, verify, and back up records](INSTALL.md#project-memory)

## Impact Analysis

Before you change a task, right-click it in **Development Plan**. Select **Impact Analysis**. To examine a file, open it in the editor first. You can also select **Impact Analysis** in **Memory details**.

![Impact Analysis shows one proposed file, one observed file, no related tasks, and medium risk.](assets/impact-analysis.png)

In Sprint 12, the same test file appears in both lists. All 30 tests passed. The report still shows **Medium** risk because the dependency data is incomplete. Check file references before you exclude a possible effect.

| Report section | What to check |
| --- | --- |
| Proposed files | Check which files the task can affect. |
| Observed files | Compare recorded file activity with the proposed list. A read operation does not show that a file changed. |
| Dependency paths | Follow the path from the selected file to each file that uses it. |
| Related tasks | Check tasks that share files or use a dependent file. |
| Regression tests | Check the run ID and the results. Run the applicable tests again after a change. |

The report uses the available records. It does not change the plan or run tests. An empty list does not prove that a change has no effect.

[Check regression test results](INSTALL.md#check-the-regression-test-results) · [Interpret the risk level](INSTALL.md#interpret-the-risk-level)

### Change requests

Use **Record a Decision, Rule, or Change Request** on the task menu. A request records the reason, the request ID, and a proposed replacement for each selected task.

- For a direct change, compare **Before** with **Proposed value**.
- For **Review only**, check the related file or prerequisite. The request does not specify a replacement for this task.
- If the task changed after the request, compare the current value with both recorded values before you edit the plan.

The request does not apply the change. [Record a request and check the affected tasks](INSTALL.md#record-a-change-request).

## Import a plan

You can use a local plan without an AI account. Select **Import** to add tasks from a Markdown file. Use this format.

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
