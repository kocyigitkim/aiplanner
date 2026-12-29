import { claudePlan } from './claude'
import { alternative, rejectedModel, plannerModel } from './model'
import * as v from 'vscode'
import { execFile } from 'node:child_process'
import { executable } from './observe'
export interface PlanProvider {
  label: string
  generate: (prompt: string, cancel: v.CancellationToken) => Promise<string>
}
export function providers(root: string, override?: string): PlanProvider[] {
  const model = override ?? plannerModel()
  return [
    {
      label: 'Codex CLI · salt okunur proje analizi' + (model ? ' · ' + model : ''),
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
                  Error('Codex plan üretemedi. CLI oturumunu ve proje erişimini kontrol edin.'),
                )
              else resolve(out)
            },
          )
          const sub = token.onCancellationRequested(() => proc.kill())
          proc.stdin?.on('error', () => {}).end(prompt)
        }),
    },
    {
      label: 'Claude Code · talep, proje notu ve seçilen tasarım rehberleri',
      generate: (prompt, token) => claudePlan(executable('claude'), root, prompt, token),
    },
    {
      label: 'VS Code dil modeli · talep, proje notu ve seçilen tasarım rehberleri',
      async generate(prompt, token) {
        const models = await v.lm.selectChatModels()
        if (!models.length) throw Error('VS Code dil modeli bulunamadı.')
        const pick = await v.window.showQuickPick(
          models.map((model) => ({ label: model.name, description: model.vendor, model })),
        )
        if (!pick) throw new v.CancellationError()
        const response = await pick.model.sendRequest(
          [v.LanguageModelChatMessage.User(prompt)],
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
