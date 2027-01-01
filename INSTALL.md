[Türkçe](INSTALL.tr.md) · [Select a language](#select-a-language)

[AIPlanner](README.md) · [Upgrade](#upgrade-to-version-0262) · [New chats](#set-up-new-chats) · [Codex CLI](#codex-cli) · [Claude Code](#claude-code) · [Command IDs](#command-ids)

# Install AIPlanner for VS Code

Use VS Code 1.120.0 or later. You can make a local plan without an AI account.

The screenshots show VS Code on macOS. Select an image to open a larger view. For an existing installation, see [Upgrade to version 0.26.2](#upgrade-to-version-0262).

To open the Command Palette, press **Command + Shift + P** on macOS. On Windows or Linux, press **Ctrl + Shift + P**.

## 1. Get the VSIX file

[Download codex-plan-manager-0.26.2.vsix](https://github.com/kocyigitkim/aiplanner/releases/download/v0.26.2/codex-plan-manager-0.26.2.vsix).

If you use the [release page](https://github.com/kocyigitkim/aiplanner/releases/tag/v0.26.2), select the VSIX file under **Assets**. Do not select a source code archive.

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
7. Make sure that **Version** is **0.26.2** and **Source** is **VSIX**.

![The Codex Plan Manager installation details show version 0.21.5 and VSIX as the source.](assets/v0.21.5/installed.png)

If the version is incorrect, [repeat the upgrade](#upgrade-to-version-0262). After you open a project, [check the new commands](#check-the-new-commands) and [select project skills](#select-project-skills).

## Select a language

For this feature, install the version 0.27.0 VSIX file. The version 0.26.2 package in step 1 does not include this feature.

1. Run **Plan Manager: Change Language** (`pm.language`).
2. Select **English**, **Türkçe**, **Deutsch**, **Español**, **Italiano**, **Français** or **Auto — Follow VS Code**. The panels change immediately.
3. To change native command titles, run **Configure Display Language**. Select the language. Install the language pack if necessary. Restart VS Code.

The `aiPlanner.language` setting controls the panels. If VS Code uses an unsupported language, automatic selection gives you English.

To set the chat language, set `aiPlanner.conversationLanguage` to `auto`, `en`, `tr`, `de`, `es`, `it` or `fr`. Then [set up new chats](#set-up-new-chats). Use STE-100 English for project records. Keep commands and test output in their original form.

## 4. Open the project plan

1. Select **File → Open Folder...**.
2. Select the project folder.
3. Select the **Plan Manager** icon on the Activity Bar.

You can also run **Plan Manager: Open plan** (`pm.open`).

![The Open plan command in VS Code](assets/open.jpg)

For a new or existing project, [set up new chats](#set-up-new-chats) before you send the first request. For a local plan, use the following steps.

1. Move the pointer to the project name.
2. Select **+** to add a phase.
3. Select **+** on the phase to add a sprint.
4. Select **+** on the sprint to add a task.

### Check the sprint view

1. Select the sprint in **Development Plan**.
2. Enter part of a task name in **Filter tasks**.
3. Select the task. Check **Acceptance criteria**.

   ![The selected task in Sprint 12 has two acceptance criteria.](assets/task-preview.png)

4. Under **Activity**, select **Open task**. In a sprint with more than 60 tasks, the task opens directly.

   <img src="assets/task-activity.png" width="320" alt="The Open task button is below the date and time of the last run.">

5. Expand **Requirements and decisions** if the task has detailed instructions.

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
2. Open the Command Palette.
3. Select **Plan Manager: Install MCP server** (`pm.installMcp`).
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

## Set up new chats

Use this procedure once for each project folder. You can start with an empty folder or an existing project. Install and sign in to the tool that you want to use.

### Add the project instructions

1. Open the project folder in VS Code. Check that you trust the folder.
2. Save open instruction files. Wait for any active task to stop.
3. Select **Set up** in the project notification. If the notification is closed, use the Command Palette.

   - Enter `Set up new chats`.
   - Select **Plan Manager: Set up new chats**.

   ![The Command Palette highlights Plan Manager: Set up new chats above Plan Manager: Project chats.](assets/set-up-new-chats.png)

4. Check the folder and the file names. Select **Add instructions**.

| Tool | File in the project folder |
| --- | --- |
| Codex | `AGENTS.md`. If `AGENTS.override.md` contains text, the extension uses that file instead. |
| Claude Code | `CLAUDE.md` |

The extension adds or updates the section between `<!-- aiplanner:begin -->` and `<!-- aiplanner:end -->`. It keeps the text outside that section. Check the changes before you share the files.

If you select **Do not ask again**, you can still run the setup command. The command does not import a Markdown plan.

### Connect your tool

| Tool | Procedure | Check in the project terminal |
| --- | --- | --- |
| Codex | Select **Set up Codex**. Follow the [Codex MCP procedure](#optional-connection-to-codex-chat). | Run `codex mcp get plan_manager`. Check the path to `out/mcp.js`. |
| Claude Code | Select **Set up Claude Code**. Check the folder and select **Connect**. | Run `claude mcp get plan_manager`. Check for **Connected** and local scope. |

For Claude Code, you can also run **Plan Manager: Connect Claude Code to this project**. This connection applies to new chats in the current project. **Run with Claude Code** starts a separate session for one task.

### Check the first request

1. Start a new chat in the project folder.
2. Send this request in your language.

   > Check the project name and the current plan. Which task is ready? Do not start work or change files.

3. Compare the answer with **Development Plan** in VS Code.

| If you see this result | Do this |
| --- | --- |
| The project has no plan. | Specify the objective and limits. Review the proposed plan before you approve it. |
| A task is ready. | Check the sprint, prerequisites, and task ID before you request implementation. |
| A task is active. | Open the current run in VS Code. Do not start a second run. |
| No task is ready. | Check tasks that need review and incomplete prerequisites. |
| The assistant selects a task from a Markdown file. | Stop the run. Check the project folder, instruction files, and MCP connection. Start a new chat. |
| The server is unavailable. | Check the server path and the project folder. Keep the current plan unchanged. |

### Check new chats after an upgrade

1. Open the project folder in VS Code.
2. Run **Plan Manager: Check hook connection**.
3. Check the CLI version and the MCP result for each provider. If a check fails, follow the instruction for that provider.
4. Start a new chat. Check the selected task before you permit file changes.

The check uses a temporary database for the MCP response. It does not change your connection settings. A successful check does not confirm your sign-in status.

#### Check compact progress

Run **Plan Manager: Set up new chats** to update the project instructions. Start a new chat.
For a task with approved steps, the assistant can request the task, memory and impact in one `get_context` call.

With compact progress, `start_task` opens the first step. The assistant reports each implementation step by number.
After the tests pass, `submit_review` records the last step and sends the evidence for review.
Open **Run history** to check the sequence. Each step must have a separate record. A person must accept the task.

#### Test two new chats in a development copy

This optional test uses your Codex and Claude Code accounts. Both providers can charge for usage. The test uses two temporary projects. Each project has a different task and a conflicting `PLAN.md` file.

1. Sign in to both CLIs.
2. Open the AIPlanner source folder. Run `npm ci` and then `npm run build`.
3. In a macOS terminal, run `PM_LIVE_CHATS=1 node --test test/chatUpgrade.test.cjs`.
4. Check that each session calls `get_context` first. Check that the session IDs, task IDs and run IDs differ.
5. Check the two criterion results for each task. The final status must be `review`.

If a provider has no active account, sign in before you repeat the check. If a task is active, do not start a second run. The test removes its temporary projects after the check. It does not accept a task.

### Check the language of project records

Use ASD-STE100 Simplified Technical English for task details, steps, decisions, test results, and evidence. You can discuss the work in your language. Put exact test data, commands, and existing labels in backticks.

Use one instruction per sentence. Keep each implementation step and progress statement within 20 words per sentence. Use at most 25 words per sentence for descriptions. The checks cover some language errors. Review the words and the technical meaning.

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

Open a task in the new plan. Expand **Requirements and decisions**. Check [the 17 planning fields](README.md#check-the-task-requirements). Make sure that the agent can identify the permitted files and the test procedure.

In this example from Sprint 13, only `raf.js` can change. The two test files under **Expected files** are for reference only. Check **Constraints** before you select **Edit**.

![The pending search task shows all 17 fields and the Edit button.](assets/sprint-13-task.png)

### Check the plan before the first run

1. Make sure that each task has at least two different numbered actions. Enter the actions on one line.
2. For each edge case, enter the input and the expected result. Use `->` between them.
3. For each validation check, specify a command or a manual action and the expected result.
4. Separate pairs with a semicolon. For example, enter `Empty list -> Show zero results; One match -> Show one title.`
5. Specify when to stop and how to restore the previous state. Do not start recovery without approval.
6. To correct one field, select **Edit** on the task. Check the title. Select the field and change its value.
7. Review the acceptance criteria. Use `|` between criteria.

Plan Manager adds a final validation step. The assistant must report one result for each edge case and each validation check. It must supply separate evidence for each acceptance criterion.

### Check the results

1. Open **Run history**. Compare the [steps in the run](README.md#check-progress-and-results) with the approved steps.
2. Under **Acceptance criteria**, expand **Evidence** for each criterion.
3. Compare the results with the test output.

In the second task of Sprint 13, **2/2** refers to the two acceptance criteria. The first criterion specifies the tests. The second criterion specifies which commands must pass.

<img src="assets/sprint-13-evidence.png" width="490" alt="Both criteria for the browser tests have a check mark and an Evidence section.">

If the App Server blocks the task, open **Run history**. Check the validation message. For example, four edge cases require four results, even if two tests cover them. Correct the cause before you run the task again.

## Check the new commands

In a trusted workspace, run **Plan Manager: Open Orchestrator**. Make sure that the panel opens in the editor. Select **Supervised** to review each change. You can [compare the three modes](README.md#changes-in-version-0260) before you start a run.

Open a trusted project folder. Use the Command Palette for each procedure. The screenshots use a sample project named **Reading List**.

### Review a requirement

1. Run **Plan Manager: Review project requirements**.
2. Find a question that blocks work. The number beside the question shows how many tasks it blocks.
3. Check the source of each **Detected** requirement before you rely on it.

![The first requirement blocks two tasks. The second blocks none. The third comes from a project file.](assets/v0.21.5/requirements.png)

4. Select the question. Enter an answer in English. Use the answer below only if it matches your project.

![The answer to the empty search question is “Show all notes and quotes in the original order.”](assets/v0.21.5/answer.png)

5. Press **Enter**. Check the requirement, revision and linked tasks in the confirmation dialog.
6. Select **Confirm** only if the answer is correct. To defer the decision, cancel the dialog.
7. Run **Plan Manager: Review pending decisions**. Check that the confirmed question is no longer pending.

If the project has no requirements, Plan Manager displays a message. You can still preview a delay for an unfinished task.

### Preview a delay

1. Run **Plan Manager: Preview a schedule delay**.
2. Select an unfinished task. In this example, select **Filter notes and quotes**.

![The delay preview lists four pending tasks. Filter notes and quotes is selected.](assets/v0.21.5/delay-list.png)

3. Enter `20` for a delay of 20 minutes. Press **Enter**.
4. Compare **Finish before delay** with **Finish after delay**. Check **Available slack** and **Changed finish times**.
5. Compare the result with the [sample delay report](README.md#check-the-effect-of-a-delay). Other plans can give different results.

### Check GitHub revisions

1. Open the Command Palette. Enter `Plan Manager: GitHub`.
2. Select the command for your check.

![VS Code lists the commands to check a revision, preview a release and read GitHub links.](assets/v0.21.5/github.png)

| To check | Select | Input |
| --- | --- | --- |
| Links to project tasks | **Read GitHub links** | Repository name |
| Checks for one revision | **Check a GitHub task revision** | A linked revision or a full commit ID |
| Changes between two revisions | **Preview a GitHub release** | A base tag or commit ID and the full target commit ID |

3. Enter the repository name in the form `owner/name`. For a public repository, you can leave the token field empty.
4. If access requires a token, enter a read-only token in the password field. Keep tokens out of project files.
5. For a release preview, enter the base tag. Then enter the full target commit ID.
6. Check the linked tasks, unlinked commits and GitHub checks. [See the example report](README.md#check-a-github-release).

For the public example, use `kocyigitkim/aiplanner`, `v0.10.11` and `0d6e05cf9fbae71ef4048ab4671638fd78f13d88`. Task links depend on the open plan. If GitHub reports a request limit, wait before you retry.

## Command IDs

For a command with a different label, open **Keyboard Shortcuts** in VS Code. Enter the ID in the search box. For example, enter `@command:pm.open` to find the command label.

| Function | Command ID |
| --- | --- |
| Review project requirements | `pm.requirements` |
| Review pending decisions | `pm.decisions` |
| Review a task transfer | `pm.transfer` |
| Preview a schedule delay | `pm.delay` |
| Read GitHub links | `pm.githubLinks` |
| Check a GitHub task revision | `pm.githubChecks` |
| Preview a GitHub release | `pm.releasePreview` |
| Open design settings | `pm.design` |
| Open the plan | `pm.open` |
| Add a phase, sprint, or task | `pm.add` |
| Generate a plan | `pm.generate` |
| Set up new chats | `pm.chatSetup` |
| Connect Claude Code to this project | `pm.connectClaude` |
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

## Upgrade to version 0.26.2

1. Save your files. Wait for active tasks to stop.
2. [Download the VSIX file](#1-get-the-vsix-file).
3. Run **Extensions: Install from VSIX...**. Select **codex-plan-manager-0.26.2.vsix**.
4. Run **Developer: Reload Window**. [Check the installed version](#3-check-the-installation).
5. Open an existing sprint. Compare the task count and the acceptance criteria with the previous plan.
6. For each chat tool, [check the MCP connection](#connect-your-tool). Check that the server path contains `local.codex-plan-manager-0.26.2`.
7. Run **Plan Manager: Set up new chats** in the project folder. [Check the first request](#check-the-first-request).

Existing tasks keep their original requirements. Generate a new plan to use all 17 fields.

In [Sprint 13](README.md#example-from-sprint-13), **Task board** shows **2/2**. Both tasks are complete. The count of failed runs includes earlier attempts.

<img src="assets/sprint-13-board.png" width="380" alt="The Sprint 13 board shows two completed tasks and the acceptance criteria for the selected task.">

### If the server path shows an earlier version

Check the command, arguments, and database path before you remove an entry. Keep a copy of custom settings. If another tool owns the entry, stop and check the configuration.

- **Codex** — If the entry points to the old AIPlanner extension, run `codex mcp remove plan_manager`. Then run **Plan Manager: Install MCP server**.
- **Claude Code** — Check that the old entry has local scope in this project. Run `claude mcp remove plan_manager --scope local`. Then run **Plan Manager: Connect Claude Code to this project**.

Check the path again. Start a new chat in the project folder.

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

## Select project skills

The project catalog is off until you approve entries.
The existing design settings for Interface Design and Impeccable stay separate.

1. Open a trusted project. Select the project in Plan Manager.
2. Run **Plan Manager: Design settings**. Check the design mode, planning guides and design limits. In **Design system**, select **Review project skills**.

![The Design system menu shows Review project skills below Keep current system and Edit system.](assets/v0.21.5/catalog.png)

3. Find the source ID and its local path in the JSON editor. The example shows a disabled entry. Its commit and license fields are empty.

![The VS Code editor shows the design-taste-frontend catalog entry. The enabled and required values are false.](assets/v0.21.5/skill.png)

4. Check the source, commit and license. Compare the local file with the reviewed revision.
5. Put the reviewed `SKILL.md` file at the exact relative path in the entry. Do not use a symbolic link.
6. Enter the full 40-character commit ID and the license. Keep both provider names.
7. In `sections`, list the exact level-two headings without the `## ` prefix. Use at most 1,800 characters of text per guide.
8. Set `enabled` to `true`. Set `preferred` to `true` to prefer a guide in a group.
9. Set `required` to `true` only if the task must have evidence for that guide.
10. Select **Preview**. Check every section for private data and unwanted instructions.
11. Select **Save** only if you permit the selected provider to receive the text.

The catalog records the commit and license that you supply. It does not verify the upstream repository.
Plan Manager checks the local file digest on each selection. It does not install packages or run guide scripts.
A selection can include two optional guides and the required checks. Project rules take priority.
A new project can use an explicit objective. In a mixed repository, include the target file path in the objective.

### Check the results

Review the guide IDs, reasons and exclusions in the plan preview.
For each required guide, include one entry in the `skills` array of the review JSON.
Copy `id`, `hash` and `check` from the task. Use the current run ID in `run`.
Give a specific observation in `result`. Set `status` to `passed` only after the check passes.
After acceptance, open **Project Memory** and select **Test knowledge**.

### Recover the previous behavior

If a file changes, review the new content and commit before you approve the entry again.
If the required selection changes, review the affected plan again before starting a new run.
To disable selection, set all catalog entries to `enabled: false`. Select **Preview**, then **Save**.
This action keeps the local files. It does not change the design settings.

[Return to AIPlanner](README.md)
