[AIPlanner](README.md) · [Codex CLI](#codex-cli) · [Claude Code](#claude-code) · [Command IDs](#command-ids)

# Install AIPlanner for VS Code

Use VS Code 1.120.0 or later. You can make a local plan without an AI account.

The installation images show VS Code on macOS. Some images show version 0.9.0. For an existing installation, see [Upgrade to version 0.10.5](#upgrade-to-version-0105).

To open the Command Palette, press **Command + Shift + P** on macOS. On Windows or Linux, press **Ctrl + Shift + P**.

## 1. Get the VSIX file

[Download codex-plan-manager-0.10.5.vsix](https://github.com/kocyigitkim/aiplanner/releases/download/v0.10.5/codex-plan-manager-0.10.5.vsix).

If you use the [release page](https://github.com/kocyigitkim/aiplanner/releases/tag/v0.10.5), select the VSIX file under **Assets**. Do not select a source code archive.

![The VSIX file in the VS Code Explorer](assets/download.jpg)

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
7. Make sure that **Version** is **0.10.5** and **Source** is **VSIX**.

![The extension details show version 0.9.0 and the VSIX source](assets/version.jpg)

## 4. Open the project plan

1. Select **File → Open Folder...**.
2. Select the project folder.
3. Select the **Plan Manager** icon on the Activity Bar.

You can also use the command with the ID `pm.open`.

![The Open plan command in VS Code](assets/open.jpg)

4. Move the pointer to the project name.
5. Select **+** to add a phase.
6. Select **+** on the phase to add a sprint.
7. Select **+** on the sprint to add a task.

![The project tree and the selected task in VS Code](assets/panel.jpg)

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

1. Select a task in the project tree.
2. Select **Run with Claude Code** (`pm.claude`).
3. Check the task name before you confirm the request.
4. Examine each request for permission in the terminal.

AIPlanner starts an MCP connection for this terminal session. Claude can read the project plan. The MCP connection permits changes only to the selected task. Claude Code controls file access separately.

![The task controls for Claude Code and Codex in VS Code](assets/launch.jpg)

## Make your first AI plan

The provider can charge for model use.

1. Restart VS Code after you install a command-line tool.
2. Open a project folder that you trust.
3. Select **Generate plan** (`pm.generate`).
4. Enter a project objective.

   > Make a sprint with two tasks. Add a filter for the author. Test the filter with five books.

5. Select the option for a development plan.
6. Select **Codex CLI** or **Claude Code**.
7. Check the tasks, dependencies, and acceptance criteria.
8. If the plan is correct, approve it.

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

## If VS Code cannot find the tool

1. Open a new terminal in VS Code.
2. Repeat the version check for your tool.
3. If the check fails, run `npm prefix -g`.
4. On macOS or Linux, check that `PATH` includes the `bin` directory under this path.
5. On Windows, check that `PATH` includes the path that npm shows.
6. Restart VS Code.

[Return to AIPlanner](README.md)

### Noninteractive Codex runs

Check that the local Plan Manager server has the correct path. If you trust this server,
allow the two read-only checks in its existing `[mcp_servers.plan_manager]` section in `~/.codex/config.toml`.

```toml
tools.get_task_memory.approval_mode = "approve"
tools.analyze_impact.approval_mode = "approve"
```

Start a new Codex session. Keep approval for other tools unchanged.

## Upgrade to version 0.10.5

1. Select **Extensions: Install from VSIX...**.
2. Select **codex-plan-manager-0.10.5.vsix**.
3. Run **Developer: Reload Window**.
4. Open **Plan Manager**.
5. Find **Project Memory** below **Development plan**.
6. If you use Codex, check the path with `codex mcp get plan_manager`.
7. Make sure that the path points to the new extension folder.

### Project Memory

Use a trusted folder. The extension saves records in `.aiplanner/memory`.
Review the records before you share them. Filters cannot detect all secrets.
Add `.aiplanner/` to the project ignore file if the records must stay local.

1. Select **Manage project memory**.
2. Select **Import task history** to review earlier runs.
3. Select **Scan tracked files** to examine JavaScript, TypeScript, HTML, and CSS references.
4. Select a record to inspect its files and evidence.
   Select **Report actions** to edit or review the record.
5. Check the evidence before you select **Verify**.

Use **Search project memory** to filter the list. Use **Clear memory filters** to show all active records.
Changes to linked files can invalidate approval. Review outdated records before you use them again.

### Impact Analysis

1. Open a file that you plan to change.
2. Open the task menu in **Development plan**.
3. Select **Impact Analysis**.
4. Select **Report actions** to open a file or a task.
5. Check the dependency paths, test results, and missing evidence.

An impact report does not start a task. Dynamic imports and files outside Git can require a manual check.

### Recovery

1. Select **Manage project memory**.
2. Select **Back up memory**.
3. Select a new JSON file outside the project.
4. To recover records, select **Restore memory**.
5. Review the conflicts before you select **Restore**.

The extension keeps the previous folder under `.aiplanner`. A restore does not delete unrelated records.
