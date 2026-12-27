import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { checkTauriCommandsAsync, scanCommandsInSource } from './check-tauri-commands-async.mjs'

const dirs: string[] = []
afterEach(() => dirs.splice(0).forEach(d => rmSync(d, { recursive: true, force: true })))

function makeFixture(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'tauri-async-gate-'))
  dirs.push(dir)
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content)
  }
  return dir
}

describe('check-tauri-commands-async static gate', () => {
  it('passes on the real src-tauri/src codebase with zero violations', () => {
    const res = checkTauriCommandsAsync(resolve('src-tauri/src'))
    expect(res.problems).toEqual([])
    expect(res.asyncCommands).toBeGreaterThan(100)
  })

  it('rejects a new unallowlisted synchronous #[tauri::command]', () => {
    const dir = makeFixture({
      'mod.rs': `
#[tauri::command]
pub fn sneaky_sync_cmd() -> Result<(), String> {
    Ok(())
}
`,
    })
    const res = checkTauriCommandsAsync(dir, new Map())
    expect(res.problems).toHaveLength(1)
    expect(res.problems[0]).toContain('sneaky_sync_cmd')
  })

  it('accepts #[tauri::command(async)] and async fn commands with std::fs / Command', () => {
    const dir = makeFixture({
      'ok.rs': `
#[tauri::command(async)]
pub fn ok_threadpool_io() -> Result<String, String> {
    std::fs::read_to_string("a.txt").map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn ok_async_fn() -> Result<(), String> {
    let _ = std::process::Command::new("git");
    Ok(())
}
`,
    })
    const res = checkTauriCommandsAsync(dir, new Map())
    expect(res.problems).toEqual([])
    expect(res.asyncCommands).toBe(2)
  })

  it('rejects blocking primitives even inside an allowlisted sync command', () => {
    const dir = makeFixture({
      'leak.rs': `
#[tauri::command]
pub fn allowlisted_fn() -> Result<String, String> {
    std::fs::read_to_string("secret.json").map_err(|e| e.to_string())
}
`,
    })
    const res = checkTauriCommandsAsync(dir, new Map([['leak.rs:allowlisted_fn', 'test']]))
    expect(res.problems.some(p => p.includes('std::fs'))).toBe(true)
  })

  it('does not bleed async attribute from the next function into a sync command above it', () => {
    const cmds = scanCommandsInSource('lib.rs', `
#[tauri::command]
fn sync_one() { do_fast(); }

#[tauri::command(async)]
fn async_two() { do_io(); }
`)
    expect(cmds).toHaveLength(2)
    expect(cmds[0].name).toBe('sync_one')
    expect(cmds[0].isAsync).toBe(false)
    expect(cmds[1].name).toBe('async_two')
    expect(cmds[1].isAsync).toBe(true)
  })
})
