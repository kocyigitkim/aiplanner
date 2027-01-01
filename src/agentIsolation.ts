import {
  lstatSync,
  realpathSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFile } from 'node:child_process'
import type { Profile, Role } from './agentProfiles'
import type { Request, Reply } from './orchestrator'
import { capabilities } from './agentSettings'
import { selectModel } from './agentModels'

export function boundary(
  root: string,
  role: Role,
  p: Profile,
  files: string[],
  log: (message: string) => void,
) {
  const base = realpathSync(root)
  const deny = (): never => {
    const msg = 'Denied an action outside the ' + role + ' scope.'
    log(msg)
    throw Error(msg)
  }
  function target(file: string, write: boolean) {
    if (
      typeof file !== 'string' ||
      !files.includes(file) ||
      !p.paths.some((dir) => dir === '.' || dir === file || file.startsWith(dir + '/')) ||
      !p.tools.includes(write ? 'write' : 'read') ||
      !file ||
      file.length > 512
    )
      return deny()
    let path = base
    for (const segment of file.split('/')) {
      if (
        !segment.trim() ||
        segment.trim() !== segment ||
        /[:\\\x00-\x1f]/.test(segment) ||
        /^(\.{1,2}|\.git.*|\.env.*|\.aiplanner|node_modules|\.npmrc|\.ssh|\.vscode)$/i.test(
          segment,
        ) ||
        /\.(pem|key|p12)$/i.test(segment)
      )
        return deny()
      path = join(path, segment)
      const st = lstatSync(path, { throwIfNoEntry: false })
      if (
        st &&
        (st.isSymbolicLink() ||
          realpathSync(path) !== path ||
          (!st.isDirectory() && (!st.isFile() || st.nlink !== 1 || st.size > 256000)))
      )
        return deny()
    }
    return path
  }
  return {
    deny,
    read(file: string) {
      const path = target(file, false)
      return lstatSync(path, { throwIfNoEntry: false }) ? readFileSync(path, 'utf8') : null
    },
    apply(edits: { path: string; content: string }[]) {
      if (
        !Array.isArray(edits) ||
        !edits.length ||
        new Set(edits.map((e) => e.path)).size !== edits.length
      )
        return deny()
      for (const edit of edits) {
        if (
          !edit ||
          typeof edit.content !== 'string' ||
          Buffer.byteLength(edit.content) > 256000 ||
          edit.content.includes('\0')
        )
          return deny()
        target(edit.path, true)
      }
      for (const edit of edits) {
        const path = target(edit.path, true)
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(target(edit.path, true), edit.content)
      }
    },
  }
}

// Only the host can apply proposed edits. The provider sees a temporary empty directory.
export async function isolated(q: Request, p: Profile): Promise<Reply> {
  const dir = mkdtempSync(join(tmpdir(), 'pm-agent-'))
  try {
    const sel = selectModel(p, await capabilities(p, q.bin, dir))
    const codex = p.provider === 'Codex'
    const args = codex
      ? [
          'exec',
          '--ignore-user-config',
          '--ignore-rules',
          '--no-subagents',
          '--disable',
          'shell_tool',
          '--disable',
          'unified_exec',
          '--sandbox',
          'read-only',
          '--skip-git-repo-check',
          '--ephemeral',
          '--json',
          '-c',
          'web_search="disabled"',
        ]
      : [
          '-p',
          '--output-format',
          'json',
          '--tools',
          '',
          '--strict-mcp-config',
          '--mcp-config',
          '{"mcpServers":{}}',
          '--setting-sources',
          '',
          '--permission-mode',
          'dontAsk',
        ]
    if (sel.selectedModel) args.push('--model', sel.selectedModel)
    if (sel.effort !== 'default')
      args.push(
        ...(codex
          ? ['-c', 'model_reasoning_effort="' + sel.effort + '"']
          : ['--effort', sel.effort]),
      )
    if (codex) args.push('-')
    const env = Object.fromEntries(
      [
        'HOME',
        'USER',
        'PATH',
        'LANG',
        'TMPDIR',
        'SystemRoot',
        ...(codex
          ? ['CODEX_HOME', 'OPENAI_API_KEY']
          : ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN']),
      ].map((k) => [k, process.env[k]]),
    )
    const out = await new Promise<string>((resolve, reject) => {
      const child = execFile(
        q.bin,
        args,
        { cwd: dir, env, signal: q.signal, timeout: p.minutes * 60000, maxBuffer: 4000000 },
        (err, stdout) =>
          err
            ? reject(
                Error(
                  'The isolated provider request failed. Check the CLI and the approved model.',
                ),
              )
            : resolve(stdout),
      )
      child.stdin?.on('error', () => {}).end(q.text)
    })
    if (!codex) {
      const v = JSON.parse(out),
        u = v.usage
      if (v.is_error || !v.session_id || !v.result)
        throw Error('Check the isolated Claude Code result.')
      const input = u
        ? u.input_tokens + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0)
        : undefined
      return {
        ...sel,
        reportedModel: v.model ?? Object.keys(v.modelUsage || {})[0],
        session: v.session_id,
        text: v.result,
        input,
        cached: u?.cache_read_input_tokens,
        output: u?.output_tokens,
        tokens: u ? input + u.output_tokens : undefined,
      }
    }
    const rows = out
      .trim()
      .split('\n')
      .map((v) => JSON.parse(v))
    const session = rows.find((v) => v.type === 'thread.started')?.thread_id
    const text = rows
      .filter((v) => v.type === 'item.completed' && v.item?.type === 'agent_message')
      .at(-1)?.item.text
    const u = rows.find((v) => v.type === 'turn.completed')?.usage
    if (
      !session ||
      !text ||
      rows.some(
        (v) =>
          v.type === 'turn.failed' ||
          ['command_execution', 'mcp_tool_call', 'file_change'].includes(v.item?.type),
      )
    )
      throw Error('Check the isolated Codex result.')
    return {
      ...sel,
      session,
      text,
      input: u?.input_tokens,
      cached: u?.cached_input_tokens,
      output: u?.output_tokens,
      tokens: u ? u.input_tokens + u.output_tokens : undefined,
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
