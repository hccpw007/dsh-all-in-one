/**
 * 删除后的缓存补清。
 *
 * 宿主在 `session/disposed`（live → cold）时必定为会话写一次投影缓存 checkpoint，
 * 因此删除请求刚清掉的缓存记录会被这一步写回来，磁盘上就出现「会话已删、缓存还在」
 * 的残留。这里记住刚删过的会话 id，在它被宿主释放时再清一次。
 *
 * 集合只存在宿主进程内存里：条目在 dispose 触发后立即移除，另有 TTL 与条数上限兜底
 * （覆盖宿主迟迟不释放的情况）。规模只与「正在删除中的会话数」有关，不随历史删除
 * 总量增长，也不需要落盘或跨重启保留。
 */
import type { HostPluginContext, SessionLike } from '../../../types/host'

import type { ProjectionCacheStore } from './projcache-store'

/** 补清条目的存活时间：宿主在该时间内没有释放会话就不再等待。 */
const SWEEP_TTL_MS = 60_000

/** 补清集合的条数上限；正常使用远达不到，只用于挡掉异常堆积。 */
const SWEEP_LIMIT = 200

/** 一次待补清记录：只剩过期时间，清了哪个会话由集合的键表达。 */
interface SweepEntry {
  /** 条目过期时间（毫秒时间戳）。 */
  expiresAt: number
}

/** 删除后的补清器。 */
export interface DisposeSweep {
  /**
   * 记住刚删掉的会话，等它们被宿主释放时补清投影缓存。
   * @param sessionIds 刚删掉的会话标识
   */
  arm(sessionIds: readonly string[]): void
  /** 注销监听并清空待补清集合。 */
  dispose(): void
}

/**
 * 安装删除后的补清监听。
 * @param ctx 宿主插件上下文
 * @param resolveProjectionCache 取投影缓存清理器；宿主版本不带时为 undefined
 * @returns 补清器
 */
export function installDisposeSweep(
  ctx: HostPluginContext,
  resolveProjectionCache: () => ProjectionCacheStore | undefined,
): DisposeSweep {
  const pending = new Map<string, SweepEntry>()

  /**
   * 丢掉已过期的条目。
   * @param now 当前时间（毫秒时间戳）
   */
  const dropExpired = (now: number): void => {
    for (const [sessionId, entry] of pending) {
      if (entry.expiresAt > now) continue

      pending.delete(sessionId)
    }
  }

  /**
   * 补清一条会话的投影缓存。
   * @param sessionId 会话标识
   */
  const sweep = async (sessionId: string): Promise<void> => {
    const cache = resolveProjectionCache()
    if (cache === undefined) return

    try {
      await cache.forget(new Set([sessionId]))
    } catch (error) {
      // 补清失败只影响派生缓存，会话正文已经删除，不再向上抛
      console.error('[delete-session] 会话释放后补清投影缓存失败:', sessionId, error)
    }
  }

  const off = ctx.on('session/disposed', (session: SessionLike) => {
    const sessionId = session.id
    if (typeof sessionId !== 'string' || !pending.has(sessionId)) return

    // 先摘条目再补清：同一条会话只会被清理一次，集合不会因为重复通知增长
    pending.delete(sessionId)
    void sweep(sessionId)
  })

  return {
    arm(sessionIds: readonly string[]): void {
      const now = Date.now()
      dropExpired(now)

      for (const sessionId of sessionIds) {
        pending.delete(sessionId)
        pending.set(sessionId, { expiresAt: now + SWEEP_TTL_MS })
      }

      // Map 保持插入顺序：超出上限时丢掉最早的一条
      while (pending.size > SWEEP_LIMIT) {
        const oldest = pending.keys().next()
        if (oldest.done === true) break

        pending.delete(oldest.value)
      }
    },

    dispose(): void {
      off()
      pending.clear()
    },
  }
}
