import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execute, getCliPath } from './helpers/cliHelper'

// A stand-in for ClickHouse: the ping succeeds, every query fails the way ClickHouse reports an error.
let server: Server
let host: string

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url?.startsWith('/ping')) {
      res.end('Ok.\n')
      return
    }
    req.resume()
    req.on('end', () => {
      res.writeHead(500, { 'X-ClickHouse-Exception-Code': '62' })
      res.end('Code: 62. DB::Exception: Syntax error: failed at position 1. (SYNTAX_ERROR)\n')
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  host = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

const runMigrate = async (extraArgs: string): Promise<Record<string, unknown>[]> => {
  const command = `node ${getCliPath()} migrate --host=${host} --db=analytics --migrations-home=tests/migrations/one --log-format=json ${extraArgs}`
  const { error, stdout, stderr } = await execute(command, { cwd: '.' })
  expect(error?.code).toBe(1)

  const lines = `${stdout}${stderr}`.split('\n').filter((line) => line !== '')
  expect(lines.length).toBeGreaterThan(0)
  return lines.map((line) => {
    try {
      return JSON.parse(line) as Record<string, unknown>
    } catch {
      throw new Error(`output line is not JSON: ${line}`)
    }
  })
}

describe('client log records in json mode', () => {
  it('a failed request prints only JSON lines and no client error', async () => {
    const records = await runMigrate('')

    expect(records.some((r) => r.severity === 'ERROR' && String(r.message).includes("Can't create the database"))).toBe(
      true,
    )
    expect(records.filter((r) => r.component === '@clickhouse/client')).toEqual([])
  })

  it('a timeout above 60000 prints the client warning as a JSON line', async () => {
    const records = await runMigrate('--timeout=120000')

    expect(
      records.some(
        (r) =>
          r.severity === 'WARN' &&
          r.component === '@clickhouse/client' &&
          String(r.message).includes('send_progress_in_http_headers'),
      ),
    ).toBe(true)
  })

  it('the client report of a failed request is a debug record', async () => {
    const records = await runMigrate('--log-level=debug')

    const clientErrors = records.filter(
      (r) => r.component === '@clickhouse/client' && String(r.message).includes('HTTP request error'),
    )
    expect(clientErrors.length).toBeGreaterThan(0)
    expect(clientErrors.every((r) => r.severity === 'DEBUG' && String(r.err).includes('Syntax error'))).toBe(true)
  })
})
