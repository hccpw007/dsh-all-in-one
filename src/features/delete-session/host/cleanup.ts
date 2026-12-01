/**
 * 历史残留清理。
 *
 * 只清理「会话已经不存在」的派生记录：
 *   - `storages/session_projcache/sessions/<id>.json` 中没有对应会话目录的记录；
 *   - `storages/workspace.json` 中指向不存在会话的排序、归档与置顶 id。
 *
 * 不碰 legacy 单文件 `storages/session_projcache.json`：per-record 树（本目录）存在时
 * 宿主从不读它，清了没有运行收益；它同时属于宿主「永不更新/删除」的契约文件。
 * 现存会话目录一个都不删，本清理只处理派生记录。
 */
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { logPerf } from '../../../common/perf'
import type { ProjectionCacheStore } from './projcache-store'
import { projectionCacheDir } from './projcache-store'
import {
  WORKSPACE_STORAGE_PATH,
  WORKSPACE_WRITE_ATTEMPTS,
  rewriteWorkspace,
} from './session-records'

/** 会话目录所在根目录名。 */
const SESSIONS_ROOT = 'sessions'

/** 清理报告：只统计真正删掉的数量，便于界面给出可核对的反馈。 */
export interface CleanupReport {
  /** 删掉的投影缓存记录数。 */
  projectionRecords: number
  /** 从工作区注册表里摘掉的 id 项数。 */
  workspaceIds: number
  /** 扫描到的现存会话目录数。 */
  sessions: number
  /** 扫描到的投影缓存记录数。 */
  cacheRecords: number
}

/**
 * 把会话 id 归一化：记录文件名有两种历史写法（`session-<uuid>` 与裸 uuid），
 * 比较前去掉前缀，避免把现存会话的另一种写法当成残留。
 * @param sessionId 会话标识
 * @returns 去掉 `session-` 前缀的标识
 */
function normalizeSessionId(sessionId: string): string {
  return sessionId.replace(/^session-/, '')
}

/**
 * 判断错误是否为「目录不存在」。
 * @param error 捕获到的错误
 * @returns 只有 ENOENT 返回 true
 */
function isEnoent(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT'
}

/**
 * 列出磁盘上全部会话目录名。
 * @param dshHome DSH 主目录
 * @returns 会话标识集合
 */
async function listStoredSessionIds(dshHome: string): Promise<Set<string>> {
  const root = join(dshHome, SESSIONS_ROOT)
  const ids = new Set<string>()
  let projects

  try {
    projects = await readdir(root, { withFileTypes: true })
  } catch (error) {
    if (isEnoent(error)) return ids

    console.error('[delete-session] 枚举会话根目录失败:', error)
    throw error
  }

  for (const project of projects) {
    if (!project.isDirectory()) continue

    try {
      const entries = await readdir(join(root, project.name), { withFileTypes: true })

      for (const entry of entries) {
        // 符号链接的会话目录同样算现存会话，删除时也按目录处理
        if (entry.isDirectory() || entry.isSymbolicLink()) ids.add(entry.name)
      }
    } catch (error) {
      // 项目目录可能在扫描期间被移除，跳过即可
      if (isEnoent(error)) continue

      console.error('[delete-session] 读取会话项目目录失败，跳过该项目:', project.name, error)
    }
  }

  return ids
}

/**
 * 列出磁盘上全部投影缓存记录键。
 * @param dshHome DSH 主目录
 * @returns 记录键列表（不含 `.json` 后缀）
 */
async function listProjectionKeys(dshHome: string): Promise<string[]> {
  try {
    const entries = await readdir(projectionCacheDir(dshHome), { withFileTypes: true })

    return entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => entry.name.slice(0, -'.json'.length))
  } catch (error) {
    if (isEnoent(error)) return []

    console.error('[delete-session] 读取投影缓存目录失败:', error)
    throw error
  }
}

/**
 * 摘掉工作区注册表里指向不存在会话的 id。
 *
 * 与删除流程共用同一套原子写回与竞争重试：宿主可能随时用内存状态整体覆盖文件。
 * @param dshHome DSH 主目录
 * @param knownIds 磁盘上现存会话标识
 * @returns 摘掉的 id 项数
 */
async function pruneWorkspaceGhosts(dshHome: string, knownIds: ReadonlySet<string>): Promise<number> {
  const file = join(dshHome, ...WORKSPACE_STORAGE_PATH)
  const known = new Set([...knownIds].map(normalizeSessionId))
  const shouldDrop = (sessionId: string): boolean => !known.has(normalizeSessionId(sessionId))

  for (let attempt = 0; attempt < WORKSPACE_WRITE_ATTEMPTS; attempt += 1) {
    const counts = await rewriteWorkspace(file, shouldDrop)
    if (counts === undefined) continue

    let removed = 0
    for (const count of counts.values()) removed += count

    return removed
  }

  console.warn('[delete-session] 工作区注册表连续被宿主改写，本次残留清理未生效:', file)

  return 0
}

/**
 * 清理历史残留。
 * @param dshHome DSH 主目录
 * @param projectionCache 投影缓存清理器
 * @returns 清理报告
 */
export async function cleanupResiduals(
  dshHome: string,
  projectionCache: ProjectionCacheStore,
): Promise<CleanupReport> {
  const startedAt = performance.now()
  const knownIds = await listStoredSessionIds(dshHome)
  const known = new Set([...knownIds].map(normalizeSessionId))
  const keys = await listProjectionKeys(dshHome)
  const orphans = keys.filter((key) => !known.has(normalizeSessionId(key)))

  const projectionRecords = await projectionCache.forgetKeys(new Set(orphans))
  const workspaceIds = await pruneWorkspaceGhosts(dshHome, knownIds)

  logPerf('cleanupResiduals', startedAt, {
    sessions: knownIds.size,
    cacheRecords: keys.length,
    projectionRecords,
    workspaceIds,
  })
  console.info(
    '[delete-session] 残留清理完成: 会话', knownIds.size,
    '| 清理缓存', projectionRecords, '/', keys.length,
    '| 清理工作区 id', workspaceIds,
  )

  return { projectionRecords, workspaceIds, sessions: knownIds.size, cacheRecords: keys.length }
}
