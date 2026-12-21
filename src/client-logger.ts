import {
  ClickHouseLogLevel,
  type Logger as ClientLogger,
  type ErrorLogParams,
  type LogParams,
  type WarnLogParams,
} from '@clickhouse/client'
import type { ILogger, Level } from './logger'
import { sanitizeErrorMessage } from './validation'

const CLIENT_COMPONENT = '@clickhouse/client'

const CLIENT_LEVEL: Record<Level, ClickHouseLogLevel> = {
  trace: ClickHouseLogLevel.TRACE,
  debug: ClickHouseLogLevel.DEBUG,
  info: ClickHouseLogLevel.INFO,
  warn: ClickHouseLogLevel.WARN,
  error: ClickHouseLogLevel.ERROR,
  fatal: ClickHouseLogLevel.ERROR,
  silent: ClickHouseLogLevel.OFF,
}

const fields = ({ module, args, err }: LogParams & { err?: Error }): Record<string, unknown> => ({
  component: CLIENT_COMPONENT,
  module,
  ...(args !== undefined && { args }),
  ...(err !== undefined && { err: sanitizeErrorMessage(err.message) }),
})

/**
 * Builds the `log` option of `createClient` so that the client's own records go through the tool's logger
 * and obey `--log-format` and `--log-level`.
 *
 * A record that carries `err` reports a failed request. The tool always reports that failure itself as an
 * error, so the client's copy is lowered to debug. The client's only info record is "Log level is set to …",
 * written on every client it creates, so it is lowered to debug too.
 */
export const clientLogConfig = (
  logger: ILogger,
): { LoggerClass: new () => ClientLogger; level: ClickHouseLogLevel } => {
  class ToolLogger implements ClientLogger {
    trace(params: LogParams): void {
      logger.trace(fields(params), params.message)
    }
    debug(params: LogParams): void {
      logger.debug(fields(params), params.message)
    }
    info(params: LogParams): void {
      logger.debug(fields(params), params.message)
    }
    warn(params: WarnLogParams): void {
      if (params.err) {
        logger.debug(fields(params), params.message)
      } else {
        logger.warn(fields(params), params.message)
      }
    }
    error(params: ErrorLogParams): void {
      logger.debug(fields(params), params.message)
    }
  }

  return { LoggerClass: ToolLogger, level: CLIENT_LEVEL[logger.level] }
}
