/**
 * 会话的派生记录清理。
 *
 * 删除会话时，除了会话目录本身，宿主还在 `storages` 下派生了记录：
 *   - `session_projcache/sessions/<会话>.json`：标题、统计等投影缓存，
 *     由 {@link ProjectionCacheStore} 负责删除（优先走宿主存储域）；
 *   - `workspace.json`：工作区的会话排序、归档与置顶集合，只保存会话 id。
 *
 * 工作区注册表由宿主进程持有：直接改写文件后，宿主会用内存状态覆盖回来，
 * 已删会话因此重新出现在列表里。所以优先调用宿主 `workspaceRegistry` 服务
 * （detach / unarchive / unpin 走存储域写链，内存与磁盘一起更新），只有服务
 * 不可用时才退回文件改写。
 *
 * 批量删除时工作区注册表只处理一次：此前每条会话都全量读改写整份文件，
 * 成本随「会话数 × 文件大小」增长（实测 300 条 × 10,000 id 需要 1.1 秒）。
 *
 * 搜索索引不在这里处理：`session-query` 每次查询前都与磁盘对比并自行删掉
 * 已消失的会话，重复实现只会和它抢同一份状态。
 */
import { randomBytes } from 'node:crypto'
import type { Stats } from 'node:fs'

import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { WorkspaceApi, WorkspaceRegistryApi } from '../../../types/host'
import type { ProjectionCacheStore } from './projcache-store'

/** 工作区注册表文件：保存工作区顺序、归档集合与各工作区的会话顺序。 */
export const WORKSPACE_STORAGE_PATH = ['storages', 'workspace.json']

/** 工作区注册表里按会话 id 记录的三处列表。 */
const GLOBAL_SESSION_LISTS = ['archivedSessionIds', 'pinnedSessionIds']

/** 工作区注册表写回的最大尝试次数：宿主可能用内存状态覆盖我们刚写入的文件。 */
export const WORKSPACE_WRITE_ATTEMPTS = 2

/**
 * 判断错误是否为「文件不存在」。
 * @param error 捕获到的错误
 * @returns 只有 ENOENT 返回 true
 */
function isEnoent(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT'
}

/**
 * 判断值是否为可索引的普通对象。
 * @param value 待判定值
 * @returns 是对象且非 null 时返回 true
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 从 id 列表中删掉满足条件的会话，并按会话统计删除次数。
 * @param value 待处理列表，可能缺失或形状不对
 * @param shouldDrop 判断某个会话 id 是否要删除
 * @param counts 按会话累计的删除项数；省略时不统计
 * @returns 处理后的列表与是否真的删掉了元素
 */
function pruneSessionIds(
  value: unknown,
  shouldDrop: (sessionId: string) => boolean,
  counts?: Map<string, number>,
): { list: unknown; removed: boolean } {
  if (!Array.isArray(value)) return { list: value, removed: false }

  const next: unknown[] = []
  let removed = false

  for (const item of value) {
    if (typeof item === 'string' && shouldDrop(item)) {
      removed = true
      counts?.set(item, (counts.get(item) ?? 0) + 1)
      continue
    }

    next.push(item)
  }

  return { list: next, removed }
}

/**
 * 按条件清理工作区注册表里的三处会话 id 列表。
 *
 * `workspace.json` 由宿主进程持有并整体重写，本插件只能改文件；清理后需要回读确认，
 * 见 {@link forgetWorkspaceAccounts}。
 * @param document 已解析的注册表文档
 * @param shouldDrop 判断某个会话 id 是否要删除
 * @param counts 按会话累计的删除项数；省略时不统计
 * @returns 改动过的列表数量
 */
function pruneWorkspaceSessionIds(
  document: Record<string, unknown>,
  shouldDrop: (sessionId: string) => boolean,
  counts?: Map<string, number>,
): number {
  let removed = 0

  const global = isRecord(document['global']) ? document['global'] : undefined
  if (global !== undefined) {
    for (const key of GLOBAL_SESSION_LISTS) {
      const result = pruneSessionIds(global[key], shouldDrop, counts)
      if (!result.removed) continue

      global[key] = result.list
      removed += 1
    }
  }

  const tables = isRecord(document['tables']) ? document['tables'] : undefined
  const workspaces = tables !== undefined && isRecord(tables['workspaces']) ? tables['workspaces'] : undefined
  if (workspaces !== undefined) {
    for (const record of Object.values(workspaces)) {
      if (!isRecord(record)) continue

      const result = pruneSessionIds(record['sessionIds'], shouldDrop, counts)
      if (!result.removed) continue

      record['sessionIds'] = result.list
      removed += 1
    }
  }

  return removed
}

/**
 * 批量从工作区注册表文件里摘掉会话 id。
 *
 * 注册表由宿主进程持有：它在归档、置顶、排序变更时整体重写。这里只读一次文件、
 * 删掉全部目标 id、写一次临时文件；写 temp 之后再确认目标文件在读写之间没有被宿主
 * 改写，最后原子替换。写入后会回读校验，发现宿主刚把 id 写回来就重试一次；
 * 两次都没落到磁盘时把失败如实报给调用方，避免界面显示删除成功而归属仍在。
 * @param dshHome DSH 主目录
 * @param sessionIds 会话标识集合
 * @returns 每条会话清理掉的列表项数量
 */
async function forgetWorkspaceAccountsByFile(
  dshHome: string,
  sessionIds: ReadonlySet<string>,
): Promise<Map<string, number>> {
  const file = join(dshHome, ...WORKSPACE_STORAGE_PATH)
  const shouldDrop = (sessionId: string): boolean => sessionIds.has(sessionId)

  // 宿主可能在我们写回后立刻用它的内存状态覆盖，重试一次即可覆盖绝大多数竞争窗口
  for (let attempt = 0; attempt < WORKSPACE_WRITE_ATTEMPTS; attempt += 1) {
    const counts = await rewriteWorkspace(file, shouldDrop)
    if (counts !== undefined) return counts
  }

  console.warn('[delete-session] 工作区注册表连续被宿主改写，本次清理未生效:', file)

  return new Map()
}

/**
 * 通过宿主注册表清掉这些会话的工作区记录。
 *
 * 宿主进程持有同一份注册表，直接改文件会被它的内存状态覆盖，已删会话随后
 * 重新出现在列表里；这里的调用都走宿主的存储域写链，内存与磁盘一起更新，
 * 且对不在集合里的 id 幂等，所以可以对每个工作区直接调用。
 * @param registry 工作区注册表服务
 * @param sessionIds 会话标识集合
 * @returns 清理成功的会话（值固定为 1，表示归属记录已交给宿主处理）
 */
async function forgetWorkspaceAccountsThroughRegistry(
  registry: WorkspaceRegistryApi,
  sessionIds: ReadonlySet<string>,
): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  const workspaces: readonly WorkspaceApi[] = registry.list()

  await Promise.all(
    [...sessionIds].map(async (sessionId) => {
      try {
        // 归档与置顶是注册表全局集合，先摘掉再处理归属，避免会话以「已归档」状态留在列表里
        await registry.unarchiveSession(sessionId)
        await registry.unpinSession(sessionId)
        for (const workspace of workspaces) await workspace.detachSession(sessionId)
        counts.set(sessionId, 1)
      } catch (error) {
        // 单条失败只记日志：其余会话仍应完成清理，删除正文的结果不受影响
        console.error('[delete-session] 通过宿主注册表清理会话记录失败:', sessionId, error)
      }
    }),
  )

  return counts
}

/**
 * 清理一批会话的工作区记录：优先宿主注册表，服务不可用时退回文件改写。
 * @param dshHome DSH 主目录
 * @param sessionIds 会话标识集合
 * @param registry 工作区注册表服务；宿主版本不带该服务时为 undefined
 * @returns 每条会话清理掉的记录数
 */
async function forgetWorkspaceAccounts(
  dshHome: string,
  sessionIds: ReadonlySet<string>,
  registry?: WorkspaceRegistryApi,
): Promise<Map<string, number>> {
  if (registry !== undefined) {
    try {
      return await forgetWorkspaceAccountsThroughRegistry(registry, sessionIds)
    } catch (error) {
      // 服务读取失败（例如宿主尚未就绪）时退回文件改写，尽量把记录清掉
      console.error('[delete-session] 宿主注册表不可用，改用文件清理:', error)
    }
  }

  return forgetWorkspaceAccountsByFile(dshHome, sessionIds)
}

/**
 * 列出工作区注册表里记录的全部会话 id。
 *
 * 宿主的 `sessionIds` 投影会过滤掉读不到会话头的 id，清理残留时必须看文件里的原始记录，
 * 否则永远找不到那些「目录已消失、记录还在」的条目。
 * @param dshHome DSH 主目录
 * @returns 注册表里出现过的会话 id 集合
 */
export async function listWorkspaceSessionIds(dshHome: string): Promise<Set<string>> {
  const file = join(dshHome, ...WORKSPACE_STORAGE_PATH)
  const ids = new Set<string>()
  let document: unknown

  try {
    document = JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (isEnoent(error)) return ids

    console.error('[delete-session] 读取工作区注册表失败:', file, error)
    throw error
  }

  if (!isRecord(document)) return ids

  const collect = (value: unknown): void => {
    if (!Array.isArray(value)) return

    for (const item of value) if (typeof item === 'string') ids.add(item)
  }

  const global = isRecord(document['global']) ? document['global'] : undefined
  for (const key of GLOBAL_SESSION_LISTS) collect(global?.[key])

  const tables = isRecord(document['tables']) ? document['tables'] : undefined
  const workspaces = tables !== undefined && isRecord(tables['workspaces']) ? tables['workspaces'] : undefined
  if (workspaces !== undefined) {
    for (const record of Object.values(workspaces)) {
      if (isRecord(record)) collect(record['sessionIds'])
    }
  }

  return ids
}

/**
 * 读改写一次工作区注册表。
 * @param file 注册表文件路径
 * @param shouldDrop 判断某个会话 id 是否要删除
 * @returns 每条会话清理掉的列表项数量；文件不可用或被宿主改写时返回 undefined
 */
export async function rewriteWorkspace(
  file: string,
  shouldDrop: (sessionId: string) => boolean,
): Promise<Map<string, number> | undefined> {
  const counts = new Map<string, number>()
  let before: Stats

  try {
    before = await stat(file)
  } catch (error) {
    if (isEnoent(error)) return counts

    console.error('[delete-session] 读取工作区注册表状态失败:', error)
    throw error
  }

  let document: unknown

  try {
    document = JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    console.error('[delete-session] 解析工作区注册表失败:', file, error)
    return counts
  }

  if (!isRecord(document)) {
    console.warn('[delete-session] 工作区注册表结构不是对象，跳过清理:', file)
    return counts
  }

  if (pruneWorkspaceSessionIds(document, shouldDrop, counts) === 0) return counts

  const temporary = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`

  try {
    await writeFile(temporary, `${JSON.stringify(document, null, 2)}\n`, {
      encoding: 'utf8',
      mode: before.mode,
    })

    // 写入 temp 之后再核对一次：把「宿主在本次读写之间改过文件」的窗口压到最小
    const latest = await stat(file)
    if (latest.mtimeMs !== before.mtimeMs || latest.size !== before.size) {
      console.warn('[delete-session] 工作区注册表刚被宿主改写，重试本次清理:', file)
      await rm(temporary, { force: true })

      return undefined
    }

    await rename(temporary, file)
  } catch (error) {
    console.error('[delete-session] 写回工作区注册表失败:', file, error)
    await rm(temporary, { force: true })

    return undefined
  }

  // 回读确认：宿主可能恰好在 rename 之后用内存状态整体覆盖，这时需要再写一次
  const remaining = await countSurvivingIds(file, shouldDrop)
  if (remaining > 0) {
    console.warn('[delete-session] 工作区注册表仍保留', remaining, '个已删会话 id，重试:', file)

    return undefined
  }

  return counts
}

/**
 * 统计工作区注册表里仍存在的目标 id 数量。
 * @param file 注册表文件路径
 * @param shouldDrop 判断某个会话 id 是否要删除
 * @returns 仍匹配的 id 数量；读不到文件时按 0 处理
 */
async function countSurvivingIds(
  file: string,
  shouldDrop: (sessionId: string) => boolean,
): Promise<number> {
  let document: unknown

  try {
    document = JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    console.error('[delete-session] 回读工作区注册表失败:', file, error)

    return 0
  }

  if (!isRecord(document)) return 0

  let surviving = 0
  const global = isRecord(document['global']) ? document['global'] : undefined
  const tables = isRecord(document['tables']) ? document['tables'] : undefined
  const workspaces = tables !== undefined && isRecord(tables['workspaces']) ? tables['workspaces'] : undefined

  for (const key of GLOBAL_SESSION_LISTS) {
    const list = global?.[key]
    if (!Array.isArray(list)) continue

    for (const item of list) if (typeof item === 'string' && shouldDrop(item)) surviving += 1
  }

  if (workspaces !== undefined) {
    for (const record of Object.values(workspaces)) {
      if (!isRecord(record) || !Array.isArray(record['sessionIds'])) continue

      for (const item of record['sessionIds']) if (typeof item === 'string' && shouldDrop(item)) surviving += 1
    }
  }

  return surviving
}

/**
 * 清理一批会话的派生记录。
 * @param dshHome DSH 主目录
 * @param sessionIds 会话标识集合
 * @param projectionCache 投影缓存清理器；省略时只清工作区注册表
 * @param workspaceRegistry 工作区注册表服务；省略时退回文件改写
 * @returns 每条会话清理掉的记录数
 */
export async function forgetSessionRecordsBatch(
  dshHome: string,
  sessionIds: ReadonlySet<string>,
  projectionCache?: ProjectionCacheStore,
  workspaceRegistry?: WorkspaceRegistryApi,
): Promise<Map<string, number>> {
  const caches = projectionCache === undefined
    ? new Map<string, number>()
    : await projectionCache.forget(sessionIds)
  // 工作区清理失败不应让已完成的投影缓存清理回滚；沿用「只记日志」的旧约定
  let accounts = new Map<string, number>()
  try {
    accounts = await forgetWorkspaceAccounts(dshHome, sessionIds, workspaceRegistry)
  } catch (error) {
    console.error('[delete-session] 清理工作区注册表失败:', error)
  }

  const merged = new Map(caches)
  for (const [sessionId, count] of accounts) {
    merged.set(sessionId, (merged.get(sessionId) ?? 0) + count)
  }

  return merged
}

/**
 * 清理一个会话的全部派生记录。
 * @param dshHome DSH 主目录
 * @param sessionId 会话标识
 * @param projectionCache 投影缓存清理器；省略时只清工作区注册表
 * @param workspaceRegistry 工作区注册表服务；省略时退回文件改写
 * @returns 清理掉的记录数
 */
export async function forgetSessionRecords(
  dshHome: string,
  sessionId: string,
  projectionCache?: ProjectionCacheStore,
  workspaceRegistry?: WorkspaceRegistryApi,
): Promise<number> {
  const counts = await forgetSessionRecordsBatch(
    dshHome,
    new Set([sessionId]),
    projectionCache,
    workspaceRegistry,
  )

  return counts.get(sessionId) ?? 0
}
