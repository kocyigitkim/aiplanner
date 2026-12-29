[AIPlanner](README.md) · [Codex CLI](#codex-cli) · [Claude Code](#claude-code) · [Command IDs](#command-ids)

# Install AIPlanner for VS Code

Use VS Code 1.120.0 or later. You can make a local plan without an AI account.

The screenshots show VS Code on macOS. Select an image to open a larger view. For an existing installation, see [Upgrade to version 0.10.9](#upgrade-to-version-0109).

To open the Command Palette, press **Command + Shift + P** on macOS. On Windows or Linux, press **Ctrl + Shift + P**.

## 1. Get the VSIX file

[Download codex-plan-manager-0.10.9.vsix](https://github.com/kocyigitkim/aiplanner/releases/download/v0.10.9/codex-plan-manager-0.10.9.vsix).

If you use the [release page](https://github.com/kocyigitkim/aiplanner/releases/tag/v0.10.9), select the VSIX file under **Assets**. Do not select a source code archive.

## 2. Install the extension

1. Open the Command Palette.
2. Select **Extensions: Install from VSIX...**.
3. Select the VSIX file.
4. Wait for the installation message.

![The installation command in the Command Palette](assets/install.jpg)

## 3. Check the installation

1. Save all open files.
2. Open the Command Palette.
3. Select **Developer: Reload Window**.

![The command to reload the VS Code window](assets/reload.jpg)

4. Open **Extensions**.
5. Enter `@installed Codex Plan Manager` in the search box.
6. Select **Codex Plan Manager**.
7. Make sure that **Version** is **0.10.9** and **Source** is **VSIX**.

## 4. Open the project plan

1. Select **File → Open Folder...**.
2. Select the project folder.
3. Select the **Plan Manager** icon on the Activity Bar.

You can also run **Plan Manager: Open plan** (`pm.open`).

![The Open plan command in VS Code](assets/open.jpg)

4. Move the pointer to the project name.
5. Select **+** to add a phase.
6. Select **+** on the phase to add a sprint.
7. Select **+** on the sprint to add a task.

### Check the sprint view

1. Select the sprint in **Development Plan**.
2. Enter part of a task name in **Filter tasks**.
3. Select the task. Check **Acceptance criteria** and **Activity**.
4. Select **Open task**. In a sprint with more than 60 tasks, the task opens directly.
5. Expand **Requirements and decisions** if the task has detailed instructions.

![Sprint 12 shows the selected task, both criteria, and the Open task button.](assets/task-preview.png)

The example shows a completed sprint. A new task can have no runs or evidence. Clear the filter to see all tasks.

[Set up Project Memory](#project-memory) · [Check the impact of a change](#impact-analysis)

## Prepare the terminal

Install only the tool that you need. If you install both tools, you can select one for each task.

1. Install [Node.js](https://nodejs.org/en/download) 22.13 or later with npm.
2. In VS Code, select **Terminal → New Terminal**.
3. Check the two version numbers.

```sh
node --version
npm --version
```

The screenshots show installations in a separate test directory. Your version numbers can be different.

## Codex CLI

### Install Codex

If you already have Codex, go to step 2.

1. Install the [OpenAI Codex package](https://github.com/openai/codex#quickstart).

   ```sh
   npm install -g @openai/codex
   ```

2. Check the version.

   ```sh
   codex --version
   ```

![The VS Code terminal shows the installation command and Codex CLI version 0.180.0](assets/codex-setup.jpg)

### Sign in to Codex

1. Start the sign-in procedure.

   ```sh
   codex login
   ```

2. Select the ChatGPT account option in the browser.
3. Complete the sign-in procedure.
4. Return to the terminal.
5. Check the account status.

   ```sh
   codex login status
   ```

If the command confirms the connection, you can use **Run with App Server** (`pm.develop`).

### Optional connection to Codex chat

The App Server does not require a separate chat extension. For access to the plan from Codex chat, use the Model Context Protocol (MCP).

1. Open the project folder in VS Code.
2. In the Command Palette, enter `Plan Manager MCP`.
3. Select the installation command (`pm.installMcp`).
4. Examine the proposed configuration.
5. If the configuration is correct, approve the change.
6. Check the server entry in the project terminal.

   ```sh
   codex mcp get plan_manager
   ```

7. Start a new Codex session in the project folder.
8. Enter this instruction.

   > Use Plan Manager to list the tasks in this project. Do not change any files or tasks.

9. Compare the task list with the list in VS Code.

## Claude Code

### Install Claude Code

If you already have Claude Code, go to step 2.

1. Install the [Anthropic Claude Code package](https://code.claude.com/docs/en/setup).

   ```sh
   npm install -g @anthropic-ai/claude-code@latest
   ```

2. Check the version.

   ```sh
   claude --version
   ```

![The VS Code terminal shows the installation command and Claude Code version 2.1.358](assets/claude-setup.jpg)

### Sign in to Claude Code

1. Start the sign-in procedure.

   ```sh
   claude auth login
   ```

2. Complete the sign-in procedure in the browser.
3. Return to the terminal.
4. Check the account status.

   ```sh
   claude auth status
   ```

5. Make sure that the output contains `"loggedIn": true`.

Do not share the sign-in code or your account details.

### Connect Claude Code to a task

1. Open a pending task in a trusted project.
2. Select **Run with Claude Code** (`pm.claude`).
3. Check the task name before you confirm the request.
4. Examine each request for permission in the terminal.

AIPlanner starts an MCP connection for this terminal session. Claude can read the project plan. The MCP connection permits changes only to the selected task. Claude Code controls file access separately.

If the task is complete, select a pending task to see **Run with Claude Code**.

## Make your first AI plan

The provider can charge for model use.

1. Restart VS Code after you install a command-line tool.
2. Open a project folder that you trust.
3. Open the project details. Expand **Project tools**. Select **Generate plan** (`pm.generate`).
4. Enter a project objective.

   > Make a sprint with two tasks. Add a filter for the author. Test the filter with five books.

5. Select the option for a development plan.
6. Select **Codex CLI** or **Claude Code**.
7. Check the objective, technical requirements, and decision for each task.
8. Check the design limits, affected files, dependencies, and change requests.
9. Make sure that each task has at least two different acceptance criteria and a test procedure.
10. Approve the plan only if the scope is correct.

Open a task in the new plan. Expand **Requirements and decisions**. Check [the 11 planning fields](README.md#check-the-task-requirements). Make sure that the agent can identify the permitted files and the test procedure.

![A completed task shows the objective, the control for requirements, and evidence beside the run history.](assets/task.png)

## Command IDs

For a command with a different label, open **Keyboard Shortcuts** in VS Code. Enter the ID in the search box. For example, enter `@command:pm.open` to find the command label.

| Function | Command ID |
| --- | --- |
| Open the plan | `pm.open` |
| Add a phase, sprint, or task | `pm.add` |
| Generate a plan | `pm.generate` |
| Install the Codex MCP server | `pm.installMcp` |
| Run a task with Codex App Server | `pm.develop` |
| Run a task with Claude Code | `pm.claude` |
| Accept a task with evidence | `pm.complete` |
| Manage project memory | `pm.manageMemory` |
| Search project memory | `pm.searchMemory` |
| Clear memory filters | `pm.clearMemory` |
| Record a decision, rule, or change request | `pm.recordContext` |
| Open Impact Analysis | `pm.impact` |
| Show report actions | `pm.reportActions` |

## If VS Code cannot find the tool

1. Open a new terminal in VS Code.
2. Repeat the version check for your tool.
3. If the check fails, run `npm prefix -g`.
4. On macOS or Linux, check that `PATH` includes the `bin` directory under this path.
5. On Windows, check that `PATH` includes the path that npm shows.
6. Restart VS Code.

### Noninteractive Codex runs

Check that the local Plan Manager server has the correct path. If you trust this server,
allow the two read-only checks in its existing `[mcp_servers.plan_manager]` section in `~/.codex/config.toml`.

```toml
tools.get_task_memory.approval_mode = "approve"
tools.analyze_impact.approval_mode = "approve"
```

Start a new Codex session. Keep approval for other tools unchanged.

## Upgrade to version 0.10.9

1. Select **Extensions: Install from VSIX...**.
2. Select **codex-plan-manager-0.10.9.vsix**.
3. Run **Developer: Reload Window**.
4. Open **Plan Manager**.
5. Find **Project Memory** below **Development Plan**.
6. If you use Codex, check the path with `codex mcp get plan_manager`.
7. Make sure that the path points to the new extension folder.
8. If the path still contains the previous version, repeat the [MCP installation procedure](#optional-connection-to-codex-chat).
9. Open an existing sprint. Check the task count. Select a row and compare the criteria with the task record.

![The project tree shows 24 completed tasks. The sprint view shows the two tasks in Sprint 12.](assets/sprint.png)

## Project Memory

Open a project folder that you trust. You can inspect records without an AI account. The extension stores the plan in a local SQLite database. It saves project memory as JSON files in `.aiplanner/memory` inside the project folder.

**Before you share the project**, examine the records for sensitive information. Filters cannot detect all secrets. To keep new records out of Git, add `.aiplanner/` to `.gitignore`. This rule does not remove files that Git already tracks.

### Open the first record

1. Open **Plan Manager**.
2. In **Development Plan**, select a task in the correct project.
3. Expand **Project Memory** below the plan.
4. Expand **Task history**.

<img src="assets/memory-tree.png" width="318" alt="Project Memory shows three task records and the other record categories.">

5. Select a record. Make sure that the task title in **Memory details** is correct.
6. Select **Overview**. Select **Replay** to see the sequence. You can also select one step to read its description.
7. Check **Test results**. If no results are available, check the run record before you accept the task.

![The Sprint 12 overview shows six evidence entries and 30 passed tests.](assets/project-memory.png)

8. Select **Files**. Select a file name to open the file.
9. Select **History** to read the full requirements, decisions, and evidence.
10. To open a read-only copy in the text editor, select **Text report**.

The number beside each category shows how many records match the filters. A new project can have zero records. Start a planned task to record a new run. To use earlier runs, import the task history.

### Import history or scan files

1. Open the Command Palette.
2. Select **Plan Manager: Manage project memory**.
3. Select the operation that you need.

![The Project Memory menu lists Import task history, Scan tracked files, Back up memory, and Restore memory.](assets/memory-tools.jpg)

| Operation | Procedure |
| --- | --- |
| **Import task history** | Examine the task names and the number of checks and proofs. Select **Import** if the list is correct. |
| **Scan tracked files** | Use this option in a Git project. Examine the component list. Select **Update** to save the map. |

The scan examines references in JavaScript, TypeScript, HTML, and CSS files. A scan does not run tests. An import cannot recover information that the original run did not record.

### Find a record and check its state

1. Run **Plan Manager: Search project memory**.
2. Enter part of a file path, a task description, or a request ID. For the example in this guide, enter `search-spacing.test.cjs`.
3. Select **All states** or select one state.
4. Open the matching record. Compare the source task, file, and test results.
5. Select **Report actions** below the task details.

![The record action menu shows the linked file, the source task, Impact Analysis, and the review commands.](assets/report-actions.png)

| State | Meaning and action |
| --- | --- |
| **Observed** | The extension recorded an event or entry. Check the source. |
| **Inferred** | A finding needs review. Check the reason and the evidence. |
| **Verified** | A reviewer confirmed the finding. Check that it still applies to the task. |
| **Outdated** | The source or a verification condition changed. Check the current files and rules. Edit the record before you verify it again. |
| **Rejected** | The reviewer did not accept the finding. Read the reason before you use related information. |
| **Archived** | The active list does not show this record. Clearing filters does not restore it. |

Select **Verify** only if the evidence supports the finding. Confirm **Verify this record**. To reject a finding, select **Reject** and enter the reason. The available actions depend on the record type and state.

To remove the search and state filters, run **Plan Manager: Clear memory filters**. If the list is still empty, check the selected project and workspace trust.

### Record a decision or a rule

1. Right-click a task in **Development Plan**.
2. Select **Record a Decision, Rule, or Change Request**.
3. Select **Decisions** or **Task rules**.
4. Enter the decision or rule. Give the reason.
5. For a decision, enter the alternative if one applies.
6. Check the saved entry in **Project Memory**.

## Impact Analysis

### Check a task before a change

1. Open the file that you plan to change, if applicable.
2. Right-click the task in **Development Plan**.
3. Select **Impact Analysis**.
4. Check the task title, risk level, and reasons.

![The report shows medium risk because the dependency data is incomplete.](assets/impact-analysis.png)

5. Select **Files**. Check the proposed files, observed files, and dependency paths.
6. Select **Report actions** to open a related file or task.
7. Select **History**. Compare the current task rules with the proposed change. Select the regression tests that you must run.

### Check the regression test results

In **Overview**, find **Regression tests**. Compare the run ID at the end of each line. In this example, both results are from the same run.

![The risk factor is incomplete dependency data. The two search tests and all 30 tests in the project passed.](assets/impact-checks.png)

The two search tests took 1,560 ms. The full suite took 18,184 ms. The suite includes the two search tests. Count the 30 tests only once.

### Interpret the risk level

| Level | Condition |
| --- | --- |
| **Low** | The analysis found no risk factors. |
| **Medium** | The analysis found one or two factors. No protected file or failed test triggered a High rating. |
| **High** | A protected file is in scope, a related test failed, or the analysis found at least three factors. |

If the report shows **Incomplete dependency data**, check untracked files and dynamic imports manually. If the report shows **No related tests**, identify a test for each affected behavior. The analysis does not run the tests.

### Record a change request

1. Right-click the first task that needs a change.
2. Select **Record a Decision, Rule, or Change Request**.
3. Select **Change requests**.
4. Enter the reason. Enter the request ID.
5. Select the other tasks that need a direct change. Press **Enter**. If no other task needs a direct change, press **Enter** without a selection.
6. For each selected task, select **Title**, **Requirements**, or **Acceptance criteria**.
7. Enter the new value for the selected field. The value must differ from the original value.
8. Open **Impact Analysis** for an affected task. Compare **Before** with **Proposed value**.

| Report text | What to do |
| --- | --- |
| **Proposed** | The original value is still in the plan. Review the request before you change the task. |
| **Matches proposal** | The current value matches the request. Check the implementation and tests separately. |
| **Task changed since this request** | The current value differs from both recorded values. Resolve the difference first. |
| **Review only** | Check the file relationship or prerequisite. No replacement is specified. |
| **Task unavailable** | Check that the task still exists in the selected project. |

The extension saves the request separately. It does not edit the selected tasks.

### Check the result after a run

1. Open the run in **Project Memory → Task history**.
2. On **Overview**, expand each acceptance criterion. Read the evidence. Check any files outside the planned scope.
3. Run the applicable tests. Check that the results apply to the current files.
4. If all criteria are satisfied, select **Accept with evidence** on the task. Enter the result for each criterion.
5. Open the record again. Check the task status and the saved evidence.

![The evidence shows the search results and the check for changes to saved data.](assets/memory-evidence.png)

The **Forecast** in the record applies to the start of the run. **Impact Analysis** uses the information available when you open the report. The two risk levels can differ.

## Back up and restore project memory

1. Run **Plan Manager: Manage project memory**.
2. Select **Back up memory**.
3. Save the backup as a new JSON file outside the project folder.
4. To restore records, open the correct project. Run **Plan Manager: Manage project memory** again.
5. Select **Restore memory**. Select the backup file.
6. Check the list of records that will change. Select **Restore** only if the list is correct.
7. Open **Task history** and check a restored record.

The extension keeps the previous folder under `.aiplanner`. A restore keeps unrelated records. The memory backup does not contain the complete plan database or the project source files.

[Return to AIPlanner](README.md)
