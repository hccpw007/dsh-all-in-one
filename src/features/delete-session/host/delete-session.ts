/**
 * 会话删除。
 *
 * 宿主只提供归档（把会话 id 记进归档集合），不提供删除，因此这里直接按宿主
 * 的存储布局删掉两处内容：
 *   - 会话目录 `$DSH_HOME/sessions/<项目 slug>/session-<uuid>/`，对话正文在此；
 *   - 该会话的派生记录（投影缓存、工作区排序与归档集合），见 session-records。
 *
 * 目录名来自会话 id，必须先按宿主的 id 形状校验，避免请求把路径带到别处。
 *
 * 删除是幂等的：目录或派生记录已经不存在时仍按成功处理，重复删除同一会话
 * 不会报错——界面上残留的会话条目正是靠这条路径清掉的。
 *
 * 批量删除先把全部项目目录各列一次、建立「会话 → 目录」映射，再并发删目录，
 * 最后一次性清理派生记录：复杂度从「N 会话 × P 项目次 stat + N 次全量读改写」
 * 降到「P 次 readdir + N 次删除 + 一次读改写」。
 */
import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

import type { Dirent } from 'node:fs'

import { resolveDshHome } from '../../../common/dsh-home'
import { logPerf } from '../../../common/perf'
import type { SessionStoreApi, WorkspaceRegistryApi } from '../../../types/host'
import type { ProjectionCacheStore } from './projcache-store'
import { forgetSessionRecords, forgetSessionRecordsBatch } from './session-records'

/** 会话标识的长度上限：宿主实际远小于此，限制只用于挡掉超长请求。 */
const MAX_SESSION_ID_LENGTH = 200

/** 批量删除目录时的并发上限：磁盘删除是 I/O 密集操作，并发过高反而互相拖慢。 */
const REMOVE_CONCURRENCY = 6

/**
 * 删除流程可用的宿主能力。
 *
 * 都在调用时惰性解析：宿主服务可能晚于本插件就绪，缓存一次会让后续删除拿不到能力。
 */
export interface DeleteSessionHostServices {
  /** 会话存储：删除前用它把只存在内存里的 pending 会话刷到磁盘。 */
  sessions?: SessionStoreApi
  /** 工作区注册表：清掉会话的归属、归档与置顶记录。 */
  workspaceRegistry?: WorkspaceRegistryApi
  /** 投影缓存清理器：省略时跳过缓存清理，只清工作区注册表。 */
  projectionCache?: ProjectionCacheStore
}

/** 取宿主能力的默认实现：宿主版本不带这些服务时按缺失处理。 */
const NO_HOST_SERVICES: DeleteSessionHostServices = {}

/**
 * 判断会话标识能否用作单段目录名。
 *
 * 宿主把 id 直接当作目录名：主会话是 `session-<uuid>`，子会话只有裸 uuid，
 * 而 `SessionId` 类型本身并未约束形状。因此这里不枚举具体形状——那样子会话
 * 永远删不掉——只挡掉能把路径带到别处的写法：路径分隔符、`.`/`..`、控制字符。
 * @param value 请求带来的原始值
 * @returns 可用作会话目录下的一级目录名时返回 true
 */
export function isValidSessionId(value: unknown): value is string {
  if (typeof value !== 'string') return false
  if (value.length === 0 || value.length > MAX_SESSION_ID_LENGTH) return false
  // `.` 与 `..` 会把 join 的结果指到会话根目录或它的上级
  if (value === '.' || value === '..') return false
  // 分隔符与控制字符意味着请求试图逃出会话目录
  if (/[/\\\u0000-\u001f]/.test(value)) return false

  return true
}

/**
 * 以有限并发执行一组任务。
 * @param items 待处理项
 * @param limit 并发上限
 * @param worker 单项处理函数
 * @returns 与输入顺序一致的结果
 */
async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array<R>(items.length)
  let cursor = 0

  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = cursor
      cursor += 1
      if (index >= items.length) return

      results[index] = await worker(items[index])
    }
  })

  await Promise.all(runners)

  return results
}

/**
 * 找出这些会话在磁盘上的全部目录。
 *
 * 项目 slug 由会话的 cwd 推出，同一会话正常只有一个目录；工作目录改名后可能
 * 留下旧 slug 下的残留，因此每个项目目录都列一次并全量核对，全部命中都算。
 * @param sessionIds 已校验的会话标识集合
 * @returns 会话标识到目录列表的映射
 */
async function listSessionDirs(sessionIds: ReadonlySet<string>): Promise<Map<string, string[]>> {
  const root = join(resolveDshHome(), 'sessions')
  const found = new Map<string, string[]>()
  if (sessionIds.size === 0) return found

  let projects: string[]

  try {
    const entries = await readdir(root, { withFileTypes: true })
    projects = entries.filter((entry) => entry.isDirectory()).map((entry) => join(root, entry.name))
  } catch (error) {
    console.error('[delete-session] 枚举会话根目录失败:', error)
    throw error
  }

  await mapWithConcurrency(projects, REMOVE_CONCURRENCY, async (project) => {
    let entries: Dirent[] = []

    try {
      entries = await readdir(project, { withFileTypes: true })
    } catch (error) {
      // 项目目录可能在 Host 启动后已被移除，ENOENT 属正常情况
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return

      // 其余读取失败只影响这一个项目目录：跳过它，别让整批删除跟着失败
      console.error('[delete-session] 读取项目目录失败，跳过该项目:', project, error)
    }

    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
      if (!sessionIds.has(entry.name)) continue

      const list = found.get(entry.name) ?? []
      list.push(join(project, entry.name))
      found.set(entry.name, list)
    }
  })

  return found
}

/**
 * 让尚未落盘的会话先落盘。
 *
 * 刚创建、还没产生事件的会话只存在宿主内存里（pending），磁盘上没有目录，
 * 直接删目录什么也删不到；flush 之后它才有一条可删的会话目录，否则宿主刷新
 * 列表时还会把它列出来（落在「未分组」里）。
 * @param sessions 宿主会话存储；宿主版本不带该能力时为 undefined
 * @param sessionId 会话标识
 * @returns 是否成功执行了刷盘
 */
async function flushLiveSession(
  sessions: SessionStoreApi | undefined,
  sessionId: string,
): Promise<boolean> {
  if (sessions === undefined) return false

  const session = sessions.get(sessionId)
  if (session === undefined) return false

  const flush = sessions.flush
  if (flush === undefined) return false

  try {
    await flush.call(sessions, session)

    return true
  } catch (error) {
    // 刷盘失败不阻断删除：磁盘上可能已有目录，继续按现状删即可
    console.error('[delete-session] 会话刷盘失败，按磁盘现状继续删除:', sessionId, error)

    return false
  }
}

/**
 * 删除结果：会话正文与派生记录分开计数，用于日志与性能埋点。
 */
interface DeletedSessionReport {
  /** 删掉的会话目录数量。 */
  directories: number
  /** 清掉的索引与缓存记录数量。 */
  records: number
}

/**
 * 删除一个会话的全部本地记录。
 *
 * 先让 pending 会话落盘、再删会话目录（正文在这个目录里），最后清投影缓存与
 * 工作区归属这两份派生记录；派生记录清理失败只记日志，不让已经完成的正文删除
 * 被判定为失败。目录与记录都不存在时仍返回正常结果：删除是幂等的，界面上残留的
 * 会话条目正是靠这条路径清掉。
 * @param sessionId 已校验的会话标识
 * @param resolveServices 取宿主能力；省略时只删磁盘
 * @returns 删除与清理的数量；两者都是 0 表示这条会话此前已不存在
 */
export async function deleteStoredSession(
  sessionId: string,
  resolveServices: () => DeleteSessionHostServices = () => NO_HOST_SERVICES,
): Promise<DeletedSessionReport> {
  const startedAt = performance.now()
  const services = resolveServices()

  // 还没落盘的会话此刻才在磁盘上出现，否则下面列目录会找不到它
  await flushLiveSession(services.sessions, sessionId)

  const dirs = (await listSessionDirs(new Set([sessionId]))).get(sessionId) ?? []

  for (const dir of dirs) {
    try {
      await rm(dir, { recursive: true, force: true })
    } catch (error) {
      console.error('[delete-session] 删除会话目录失败:', dir, error)
      throw error
    }
  }

  let records = 0
  try {
    records = await forgetSessionRecords(
      resolveDshHome(),
      sessionId,
      services.projectionCache,
      services.workspaceRegistry,
    )
  } catch (error) {
    console.error('[delete-session] 清理会话派生记录失败:', sessionId, error)
  }

  logPerf('deleteStoredSession', startedAt, { directories: dirs.length, records })
  if (dirs.length > 0) console.info('[delete-session] 已删除会话:', sessionId, dirs.length, records)

  return { directories: dirs.length, records }
}

/** 批量删除结果：成功与失败的会话分开返回。 */
export interface DeletedSessionsReport {
  /** 已删除的会话标识。 */
  deleted: string[]
  /** 删除失败的会话与原因。 */
  failed: Array<{ sessionId: string; error: string }>
}

/**
 * 批量删除一个工作区里的多个会话。
 *
 * 先把 pending 会话并发落盘，再并发删目录（上限 6），派生记录一次处理；
 * 单条目录删除失败只记入报告，不影响其余会话。工作区注册表整批只处理一次。
 * @param sessionIds 已校验的会话标识列表
 * @param resolveServices 取宿主能力；省略时只删磁盘
 * @returns 成功与失败的会话
 */
export async function deleteStoredSessions(
  sessionIds: string[],
  resolveServices: () => DeleteSessionHostServices = () => NO_HOST_SERVICES,
): Promise<DeletedSessionsReport> {
  const startedAt = performance.now()
  const services = resolveServices()
  // 重复 id 只处理一次：客户端可能把同一会话算进多个入口
  const wanted = [...new Set(sessionIds)]

  // 落盘放在列目录之前：pending 会话这一步之后才有可删的目录
  await mapWithConcurrency(wanted, REMOVE_CONCURRENCY, (sessionId) => flushLiveSession(services.sessions, sessionId))

  const dirsById = await listSessionDirs(new Set(wanted))

  /** 目录删除失败的会话及原因；失败的会话不再清理派生记录。 */
  const failures = new Map<string, string>()

  await mapWithConcurrency(wanted, REMOVE_CONCURRENCY, async (sessionId) => {
    for (const dir of dirsById.get(sessionId) ?? []) {
      try {
        await rm(dir, { recursive: true, force: true })
      } catch (error) {
        console.error('[delete-session] 批量删除会话目录失败:', dir, error)
        failures.set(sessionId, error instanceof Error ? error.message : String(error))

        return
      }
    }
  })

  const removable = wanted.filter((sessionId) => !failures.has(sessionId))
  let records = new Map<string, number>()

  try {
    records = await forgetSessionRecordsBatch(
      resolveDshHome(),
      new Set(removable),
      services.projectionCache,
      services.workspaceRegistry,
    )
  } catch (error) {
    // 派生记录清理失败不影响正文已删除的事实，只记录以便排查
    console.error('[delete-session] 批量清理会话派生记录失败:', error)
  }

  // 目录删除成功的会话一律算删除成功：目录本就不存在时删除同样幂等
  const deleted = [...removable]
  const failed = wanted
    .filter((sessionId) => failures.has(sessionId))
    .map((sessionId) => ({ sessionId, error: failures.get(sessionId) ?? '删除失败' }))

  logPerf('deleteStoredSessions', startedAt, {
    requested: wanted.length,
    deleted: deleted.length,
    failed: failed.length,
    records: records.size,
  })
  console.info('[delete-session] 批量删除完成:', deleted.length, '条，失败', failed.length, '条')

  return { deleted, failed }
}
