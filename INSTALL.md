[AIPlanner](README.md) · [Codex CLI](#codex-cli) · [Claude Code](#claude-code) · [Command IDs](#command-ids)

# Install AIPlanner for VS Code

Use VS Code 1.120.0 or later. You can make a local plan without an AI account.

The installation screenshots show VS Code on macOS. The Plan Manager controls show an English preview. Version 0.9.0 has Turkish labels. Use the [command IDs](#command-ids) to identify the controls.

To open the Command Palette, press **Command + Shift + P** on macOS. On Windows or Linux, press **Ctrl + Shift + P**.

## 1. Get the VSIX file

[Download codex-plan-manager-0.9.0.vsix](https://github.com/kocyigitkim/aiplanner/releases/download/v0.9.0/codex-plan-manager-0.9.0.vsix).

If you use the [release page](https://github.com/kocyigitkim/aiplanner/releases/tag/v0.9.0), select the VSIX file under **Assets**. Do not select a source code archive.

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
7. Make sure that **Version** is **0.9.0** and **Source** is **VSIX**.

![The extension details show version 0.9.0 and the VSIX source](assets/version.jpg)

## 4. Open the project plan

1. Select **File → Open Folder...**.
2. Select the project folder.
3. Select the **Plan Manager** icon on the Activity Bar.

You can also use the command with the ID `pm.open`.

![The Open plan command in the English preview](assets/open.jpg)

4. Move the pointer to the project name.
5. Select **+** to add a phase.
6. Select **+** on the phase to add a sprint.
7. Select **+** on the sprint to add a task.

![The project tree and the selected task in the English preview](assets/panel.jpg)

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

![The task controls for Claude Code and Codex in the English preview](assets/launch.jpg)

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
