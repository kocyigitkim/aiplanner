import { projectRule } from './chatGuidance'
import { claudePlan } from './claude'
import { alternative, rejectedModel, plannerModel } from './model'
import * as v from 'vscode'
import { execFile } from 'node:child_process'
import { executable } from './observe'
function projectPrompt(prompt: string) {
  return /ASD-STE100|STE-100/.test(prompt) ? prompt : projectRule + '\n' + prompt
}
export interface PlanProvider {
  label: string
  generate: (prompt: string, cancel: v.CancellationToken) => Promise<string>
}
export function providers(root: string, override?: string): PlanProvider[] {
  const model = override ?? plannerModel()
  return [
    {
      label: 'Codex CLI · read-only project analysis' + (model ? ' · ' + model : ''),
      generate: (prompt, token) =>
        new Promise((resolve, reject) => {
          const proc = execFile(
            executable('codex'),
            [
              'exec',
              ...(model ? ['-m', model] : []),
              '--sandbox',
              'read-only',
              '--skip-git-repo-check',
              '-',
            ],
            { cwd: root, timeout: 180000, maxBuffer: 2000000 },
            async (err, out, stderr) => {
              if (err && !override && !token.isCancellationRequested && rejectedModel(stderr)) {
                sub.dispose()
                try {
                  const next = await alternative()
                  if (next && !token.isCancellationRequested)
                    return resolve(providers(root, next)[0].generate(prompt, token))
                  return reject(new v.CancellationError())
                } catch (e) {
                  return reject(e)
                }
              }
              sub.dispose()
              if (err)
                reject(
                  Error('Codex could not make a plan. Check the CLI session and project access.'),
                )
              else resolve(out)
            },
          )
          const sub = token.onCancellationRequested(() => proc.kill())
          proc.stdin?.on('error', () => {}).end(projectPrompt(prompt))
        }),
    },
    {
      label: 'Claude Code · project plan, memory, and design guides',
      generate: (prompt, token) => claudePlan(executable('claude'), root, projectPrompt(prompt), token),
    },
    {
      label: 'VS Code language model · project plan, memory, and design guides',
      async generate(prompt, token) {
        const models = await v.lm.selectChatModels()
        if (!models.length) throw Error('No VS Code language model available.')
        const pick = await v.window.showQuickPick(
          models.map((model) => ({ label: model.name, description: model.vendor, model })),
        )
        if (!pick) throw new v.CancellationError()
        const response = await pick.model.sendRequest(
          [v.LanguageModelChatMessage.User(projectPrompt(prompt))],
          {},
          token,
        )
        let result = ''
        for await (const t of response.text) result += t
        return result
      },
    },
  ]
}
