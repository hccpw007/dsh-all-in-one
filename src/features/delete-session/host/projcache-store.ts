/**
 * 会话投影缓存记录的删除。
 *
 * `storages/session_projcache` 是 per-record 布局的存储域：磁盘上一会话一个文档，
 * 但域层同时持有内存表。直接删文件会让内存与磁盘分叉——宿主之后任意一次
 * checkpoint 写都会把文档重建，这正是「缓存删了又回来」的成因。
 * 因此优先通过宿主已打开的域删除（内存与磁盘一起消失）；取不到域时退回文件删除，
 * 失败只记日志，不阻断会话正文的删除。
 */
import { unlink } from 'node:fs/promises'
import { join } from 'node:path'

import type { StorageDomainHandle } from '../../../types/host'

/** 投影缓存域在 `storages` 下的目录名，同时也是域名。 */
const CACHE_DOMAIN = 'session_projcache'

/** 域内的表名：一条会话一份记录。 */
const CACHE_TABLE = 'sessions'

/** 投影缓存文档相对 DSH 主目录的位置；域不可用时按它直接删文件。 */
const CACHE_DIRECTORY = ['storages', CACHE_DOMAIN, CACHE_TABLE]

/**
 * 投影缓存文档所在目录。
 * @param dshHome DSH 主目录
 * @returns 存放每条会话缓存文档的目录
 */
export function projectionCacheDir(dshHome: string): string {
  return join(dshHome, ...CACHE_DIRECTORY)
}

/**
 * 判断错误是否为「文件不存在」。
 * @param error 捕获到的错误
 * @returns 只有 ENOENT 返回 true
 */
function isEnoent(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT'
}

/**
 * 一条会话可能对应的缓存记录键。
 *
 * 记录文件名有两种历史写法：`session-<uuid>` 与只留 `<uuid>`，两种都要删。
 * @param sessionId 会话标识
 * @returns 去重后的候选键
 */
function candidateKeys(sessionId: string): string[] {
  const plainId = sessionId.replace(/^session-/, '')

  return plainId === sessionId ? [sessionId] : [sessionId, plainId]
}

/**
 * 通过宿主存储域删除一条会话的缓存记录。
 * @param domain 宿主已打开的投影缓存域
 * @param sessionId 会话标识
 * @returns 删掉的记录数；域不可用时返回 -1，由调用方退回文件删除
 */
async function deleteThroughDomain(domain: StorageDomainHandle, sessionId: string): Promise<number> {
  let removed = 0

  for (const key of candidateKeys(sessionId)) {
    try {
      // 域与表都由宿主打开：这里的删除同时落在内存表与磁盘文档上
      if (await domain.table(CACHE_TABLE).delete(key)) removed += 1
    } catch (error) {
      console.error('[delete-session] 通过存储域删除投影缓存失败:', key, error)

      return -1
    }
  }

  return removed
}

/**
 * 直接删缓存文档（域不可用时的回退路径）。
 * @param dshHome DSH 主目录
 * @param sessionId 会话标识
 * @returns 删掉的文档数
 */
async function deleteThroughFiles(dshHome: string, sessionId: string): Promise<number> {
  const dir = projectionCacheDir(dshHome)
  let removed = 0

  for (const key of candidateKeys(sessionId)) {
    try {
      await unlink(join(dir, `${key}.json`))
      removed += 1
    } catch (error) {
      // 没有这条缓存属正常情况（例如会话刚创建、尚未写入检查点）
      if (isEnoent(error)) continue

      // 单条缓存删不掉不应中断整批删除：正文已经处理过，留下日志即可
      console.error('[delete-session] 删除投影缓存文件失败:', key, error)
    }
  }

  return removed
}

/** 投影缓存记录清理器：一次处理一批会话，返回每条会话删掉的记录数。 */
export interface ProjectionCacheStore {
  /**
   * 清掉这些会话的投影缓存记录。
   * @param sessionIds 会话标识集合
   * @returns 每条会话实际删掉的记录数（没有记录的不出现在结果里）
   */
  forget(sessionIds: ReadonlySet<string>): Promise<Map<string, number>>
  /**
   * 按记录键直接删除，供历史残留清理使用（键名来自磁盘，可能没有 `session-` 前缀）。
   * @param keys 记录键集合
   * @returns 实际删掉的记录数
   */
  forgetKeys(keys: ReadonlySet<string>): Promise<number>
}

/**
 * 创建投影缓存清理器。
 * @param dshHome DSH 主目录
 * @param resolveDomain 取宿主已打开的投影缓存域；宿主版本不同或尚未打开时返回 undefined
 * @returns 清理器
 */
export function createProjectionCacheStore(
  dshHome: string,
  resolveDomain: () => StorageDomainHandle | undefined,
): ProjectionCacheStore {
  return {
    async forget(sessionIds: ReadonlySet<string>): Promise<Map<string, number>> {
      const counts = new Map<string, number>()

      await Promise.all(
        [...sessionIds].map(async (sessionId) => {
          const domain = resolveDomain()
          // -1 表示域路径不可用，退回文件删除只求尽力而为
          let removed = domain === undefined ? -1 : await deleteThroughDomain(domain, sessionId)
          if (removed < 0) removed = await deleteThroughFiles(dshHome, sessionId)

          if (removed > 0) counts.set(sessionId, removed)
        }),
      )

      return counts
    },

    async forgetKeys(keys: ReadonlySet<string>): Promise<number> {
      if (keys.size === 0) return 0

      const wanted = [...keys]
      const domain = resolveDomain()
      if (domain !== undefined) {
        try {
          return await domain.table(CACHE_TABLE).deleteMany(wanted)
        } catch (error) {
          // 域不可用（表名或版本不匹配）时退回文件删除，整批都按文件方式处理
          console.error('[delete-session] 通过存储域批量删除投影缓存失败，改用文件删除:', error)
        }
      }

      const dir = projectionCacheDir(dshHome)
      let removed = 0

      await Promise.all(
        wanted.map(async (key) => {
          try {
            await unlink(join(dir, `${key}.json`))
            removed += 1
          } catch (error) {
            // 记录可能在扫描与删除之间被宿主自己清掉
            if (isEnoent(error)) return

            console.error('[delete-session] 删除投影缓存文件失败:', key, error)
          }
        }),
      )

      return removed
    },
  }
}
