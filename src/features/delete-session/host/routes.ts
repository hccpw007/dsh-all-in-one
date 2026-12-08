/**
 * 「删除会话」的宿主路由。
 *
 * 会话文件在宿主进程的磁盘上，浏览器删不掉，只能由插件注册本地路由代删。
 * 删除不可撤销，因此与技能包写入一样只接受本机回环请求。
 *
 * 删除按幂等处理：会话目录或派生记录已经不存在时仍返回成功，重复删除不会报错，
 * 界面上残留的会话条目（目录已消失、工作区记录还在）靠这条路径清掉。
 *
 * 三条接口共用同一前缀：
 *   - `POST /dsh-all-in-one/sessions`：删除单条会话；
 *   - `POST /dsh-all-in-one/sessions/batch`：删除一个工作区里的多条会话；
 *   - `POST /dsh-all-in-one/sessions/cleanup`：清理已删会话留下的派生记录。
 */
import type {
  HostPluginContext,
  SessionStoreApi,
  StorageDomainApi,
  WebServerApi,
  WorkspaceRegistryApi,
} from '../../../types/host'

import { resolveDshHome } from '../../../common/dsh-home'
import { isLocalRequest, readJsonBody, sendJson, sendJsonBodyError } from '../../../common/http-route'
import { cleanupResiduals } from './cleanup'
import { deleteStoredSession, deleteStoredSessions, isValidSessionId } from './delete-session'
import type { DeleteSessionHostServices } from './delete-session'
import type { DisposeSweep } from './dispose-sweep'
import { createProjectionCacheStore } from './projcache-store'
import type { ProjectionCacheStore } from './projcache-store'

/** 路由前缀，同时作为客户端请求路径。 */
const ROUTE_PATH = '/dsh-all-in-one/sessions'

/** 批量删除路由：由前缀路由统一接收后按路径分发。 */
const BATCH_PATH = '/dsh-all-in-one/sessions/batch'

/** 残留清理路由：同样由前缀路由分发。 */
const CLEANUP_PATH = '/dsh-all-in-one/sessions/cleanup'

/** 单条请求体上限；本接口只收一个会话 id，超出说明请求异常。 */
const MAX_BODY_BYTES = 8 * 1024

/** 批量请求体上限：一条会话 id 约 45 字节，留足工作区全部会话的余量。 */
const MAX_BATCH_BODY_BYTES = 256 * 1024

/** 单次批量删除的会话数上限，避免异常请求一次清空过多数据。 */
const MAX_BATCH_SIZE = 1000

/** 一次删除请求可用的宿主能力。 */
interface DeleteRuntime {
  /** 传给删除流程的宿主能力。 */
  services: DeleteSessionHostServices
  /** 残留清理与删除共用的投影缓存清理器。 */
  projectionCache: ProjectionCacheStore
}

/**
 * 读取宿主会话存储。
 *
 * `get` 返回 unknown，这里按本插件声明的最小接口窄化：宿主版本不带该服务时
 * 结果为 undefined，删除流程会退化为只删磁盘。
 * @param ctx 宿主插件上下文
 * @returns 会话存储服务
 */
function resolveSessionStore(ctx: HostPluginContext): SessionStoreApi | undefined {
  return ctx.get('sessions') as SessionStoreApi | undefined
}

/**
 * 读取工作区注册表服务。
 *
 * 删除会话时用它清掉归属、归档与置顶记录：这些记录由宿主内存持有，
 * 只改文件会被它的下一次写入覆盖。
 * @param ctx 宿主插件上下文
 * @returns 工作区注册表；宿主版本不带该服务时返回 undefined
 */
function resolveWorkspaceRegistry(ctx: HostPluginContext): WorkspaceRegistryApi | undefined {
  return ctx.get('workspaceRegistry') as WorkspaceRegistryApi | undefined
}

/**
 * 读取宿主存储域设施。
 * @param ctx 宿主插件上下文
 * @returns 存储域设施；宿主版本不带该服务时返回 undefined
 */
function resolveStorageDomain(ctx: HostPluginContext): StorageDomainApi | undefined {
  return ctx.get('storageDomain') as StorageDomainApi | undefined
}

/**
 * 解析本次请求可用的宿主能力。
 *
 * 每次请求重新解析：宿主服务可能晚于本插件就绪，缓存一次会让后续删除一直拿不到。
 * @param ctx 宿主插件上下文
 * @returns 删除运行时
 */
function resolveRuntime(ctx: HostPluginContext): DeleteRuntime {
  const domain = resolveStorageDomain(ctx)
  const projectionCache = createProjectionCacheStore(
    resolveDshHome(),
    () => domain?.get('session_projcache'),
  )

  return {
    services: {
      sessions: resolveSessionStore(ctx),
      workspaceRegistry: resolveWorkspaceRegistry(ctx),
      projectionCache,
    },
    projectionCache,
  }
}

/**
 * 从请求体里取出会话标识。
 * @param body 已解析的 JSON
 * @returns 合法的会话标识；形状不对时返回 undefined
 */
function readSessionId(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined

  const candidate = (body as { sessionId?: unknown }).sessionId
  return isValidSessionId(candidate) ? candidate : undefined
}

/**
 * 从请求体里取出批量删除的会话标识列表。
 * @param body 已解析的 JSON
 * @returns 全部合法的会话标识；形状不对、为空或含非法 id 时返回 undefined
 */
function readSessionIds(body: unknown): string[] | undefined {
  if (typeof body !== 'object' || body === null) return undefined

  const candidate = (body as { sessionIds?: unknown }).sessionIds
  if (!Array.isArray(candidate) || candidate.length === 0) return undefined
  if (candidate.length > MAX_BATCH_SIZE) return undefined

  // 非法 id 直接拒绝整次请求：客户端只会提交列表里的真实会话
  return candidate.every(isValidSessionId) ? candidate : undefined
}

/**
 * 注册删除会话的路由。
 * @param ctx 宿主插件上下文
 * @param webServer 宿主 Web 服务器服务
 * @param sweep 删除后的补清器：宿主释放会话时会重写投影缓存，需要在那一刻再清一次
 * @returns 注销函数
 */
export function installDeleteSessionRoutes(
  ctx: HostPluginContext,
  webServer: WebServerApi,
  sweep: DisposeSweep,
): () => void {
  return webServer.register({
    kind: 'prefix',
    path: ROUTE_PATH,
    handler: async (request, response) => {
      if (!isLocalRequest(request)) {
        sendJson(response, 403, { error: '只允许本机访问' })
        return
      }

      try {
        if (request.method !== 'POST') {
          response.writeHead(405, { allow: 'POST' })
          response.end()
          return
        }

        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
        const runtime = resolveRuntime(ctx)

        // 残留清理：无请求体，只清「会话已不存在」的派生记录
        if (pathname === CLEANUP_PATH) {
          sendJson(response, 200, await cleanupResiduals(
            resolveDshHome(),
            runtime.projectionCache,
            runtime.services.workspaceRegistry,
          ))
          return
        }

        // 批量删除：一次请求处理一个工作区里的多条会话
        if (pathname === BATCH_PATH) {
          const body = await readJsonBody(request, MAX_BATCH_BODY_BYTES)
          if (!body.ok) {
            sendJsonBodyError(response, body, '会话标识列表不合法')
            return
          }

          const sessionIds = readSessionIds(body.value)
          if (sessionIds === undefined) {
            sendJson(response, 400, { error: '会话标识列表不合法' })
            return
          }

          // 先登记再删除：会话可能在删除请求处理期间被宿主释放，那一刻的缓存写入也要覆盖
          sweep.arm(sessionIds)
          const report = await deleteStoredSessions(sessionIds, () => runtime.services)
          sendJson(response, 200, report)
          return
        }

        const body = await readJsonBody(request, MAX_BODY_BYTES)
        if (!body.ok) {
          sendJsonBodyError(response, body, '会话标识不合法')
          return
        }

        const sessionId = readSessionId(body.value)
        if (sessionId === undefined) {
          sendJson(response, 400, { error: '会话标识不合法' })
          return
        }

        // 先登记再删除：会话可能在删除请求处理期间被宿主释放，那一刻的缓存写入也要覆盖
        sweep.arm([sessionId])
        // 删除是幂等的：目录与记录都已不存在时同样返回成功，界面上残留的会话条目靠这条路径清掉
        await deleteStoredSession(sessionId, () => runtime.services)

        sendJson(response, 200, { deleted: true })
      } catch (error) {
        console.error('[delete-session] 处理删除请求失败:', error)
        sendJson(response, 500, {
          error: error instanceof Error ? error.message : String(error),
        })
      }
    },
  })
}
