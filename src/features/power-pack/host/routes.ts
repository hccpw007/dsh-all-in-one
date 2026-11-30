/**
 * 「技能包」的 HTTP 路由。
 *
 * 客户端设置页通过同源 fetch 读写技能包。所有写入都要求来自本机回环地址：
 * 技能包会改变后续会话的可用工具与技能，属于敏感配置，不能由远程访客修改。
 */
import type { AgentPresetApi, ToolsApi, WebServerApi } from '../../../types/host'
import type { PowerPack, PowerPackComposeResponse, PowerPackWriteRequest, PowerPacksPayload } from '../types'

import { isLocalRequest, readJsonBody, sendJson, sendJsonBodyError } from '../../../common/http-route'
import { logPerf } from '../../../common/perf'
import { listPluginItems } from './catalog'
import { forgetComposedPack, readComposeState, rememberComposed } from './compose-state'
import { collectGlobalToolNames, listGlobalToolGroups } from './global-catalog'
import { planIsolation } from './isolation'
import { ensureComposedPreset, invalidateComposedPreset } from './presets'
import { listSkillEntries, type SkillEntry } from './skill-catalog'
import {
  removePackSkillDir,
  selectSkills,
  syncPackSkillDir,
} from './skill-links'
import { powerPacksFile, isValidPackId, normalizePack, readPacks, writePacks } from './store'
import { withTimeout } from './with-timeout'

/** 路由前缀，同时作为客户端请求路径。 */
const ROUTE_PATH = '/dsh-all-in-one/power-packs'

/** 请求体上限；一份技能包配置远小于该值，超出说明请求异常。 */
const MAX_BODY_BYTES = 1024 * 1024

/** 写入队列长度上限：超过后直接拒绝，避免请求排在一条很长的事务链后面超时。 */
const WRITE_QUEUE_LIMIT = 4

/** 单次写入（含预设注册与等待宿主模式）的预算，与客户端 20 秒超时保持余量。 */
const WRITE_TIMEOUT_MS = 15_000

/**
 * 宿主侧共用的读取上下文：profile 决定插件清单范围，工具注册表用于枚举全局能力。
 */
interface HostContext {
  /** 当前 profile 目录；缺失时扫描全部 profile。 */
  profileDir?: string
  /** 宿主工具注册表。 */
  tools?: ToolsApi
}

/** 组装客户端需要的完整负载。 */
async function buildPayload(host: HostContext): Promise<PowerPacksPayload> {
  const startedAt = performance.now()
  // 五处读取互不依赖：并行发起，把整页的首字节时间从「求和」降到「最慢一项」
  const [document, skills, plugins, globalGroups, recentComposed] = await Promise.all([
    readPacks(),
    listSkillEntries(),
    listPluginItems(host.profileDir),
    listGlobalToolGroups(host.tools, host.profileDir),
    readComposeState(),
  ])

  logPerf('buildPayload', startedAt, {
    packs: document.packs.length,
    skills: skills.length,
    plugins: plugins.length,
    groups: globalGroups.length,
  })

  return {
    packs: document.packs,
    defaultPackId: document.defaultPackId,
    recentComposed,
    catalog: {
      skills: skills.map(({ name, description }) => ({ name, description })),
      plugins,
      globalGroups,
    },
    storagePath: powerPacksFile(),
    enabled: document.enabled,
  }
}

/**
 * 按技能规则同步技能包目录，返回最新技能清单供日志与校验使用。
 * @param pack 技能包定义
 * @param allSkills 当前全部技能
 */
async function syncSkills(pack: PowerPack, allSkills: SkillEntry[]): Promise<void> {
  if (pack.skills.mode === 'all') {
    // 「全部」直接扫描用户根，删除旧链接目录避免残留过期链接
    await removePackSkillDir(pack.id)
    return
  }

  await syncPackSkillDir(pack.id, selectSkills(pack.skills, allSkills))
}

/**
 * 保存一个技能包：落盘、同步技能目录、重建预设。
 * @param pack 待保存技能包
 * @param host 宿主读取上下文
 * @returns 保存后的完整负载
 */
async function savePack(pack: PowerPack, host: HostContext): Promise<PowerPacksPayload> {
  const allSkills = await listSkillEntries()
  await syncSkills(pack, allSkills)

  const document = await readPacks()
  const index = document.packs.findIndex((item) => item.id === pack.id)

  if (index >= 0) document.packs[index] = pack
  else document.packs.push(pack)

  await writePacks(document)

  return buildPayload(host)
}

/**
 * 删除一个技能包：落盘、撤销预设、清理技能目录。
 * @param packId 技能包标识
 * @param host 宿主读取上下文
 * @returns 删除后的完整负载
 */
async function deletePack(packId: string, host: HostContext): Promise<PowerPacksPayload> {
  const document = await readPacks()
  document.packs = document.packs.filter((pack) => pack.id !== packId)
  // 删除的正是默认技能包时一并清空，避免默认指向不存在的包
  if (document.defaultPackId === packId) document.defaultPackId = ''
  // 删掉最后一个技能包后没有可选内容，总开关回到关闭，避免出现「开着却无内容」的状态
  if (document.packs.length === 0) document.enabled = false
  await writePacks(document)

  await removePackSkillDir(packId)

  return buildPayload(host)
}

/**
 * 设置新建会话默认预选的技能包。
 * @param packId 技能包标识
 * @param host 宿主读取上下文
 * @returns 设置后的完整负载
 */
async function setDefaultPack(packId: string, host: HostContext): Promise<PowerPacksPayload> {
  const document = await readPacks()
  if (!document.packs.some((pack) => pack.id === packId)) throw new Error('技能包不存在')

  document.defaultPackId = packId
  await writePacks(document)

  return buildPayload(host)
}

/**
 * 按给定顺序重排技能包列表。
 *
 * 顺序只影响卡片与新会话下拉的排列，不改变任何技能包的启用范围，
 * 因此不必重建组合预设。
 * @param ids 新的技能包 id 顺序
 * @param host 宿主读取上下文
 * @returns 重排后的完整负载
 */
async function reorderPacks(ids: string[], host: HostContext): Promise<PowerPacksPayload> {
  const document = await readPacks()
  const current = document.packs.map((pack) => pack.id)

  // 新顺序必须恰好是现有集合的一个排列：缺项会让技能包从列表里消失，
  // 重复项会挤掉另一张卡片，两种都要在落盘前拒绝
  const isPermutation = ids.length === current.length
    && new Set(ids).size === current.length
    && ids.every((id) => current.includes(id))
  if (!isPermutation) throw new Error('技能包顺序无效')

  const byId = new Map(document.packs.map((pack) => [pack.id, pack]))
  const reordered = ids.map((id) => byId.get(id))
  document.packs = reordered.filter((pack): pack is PowerPack => pack !== undefined)
  await writePacks(document)

  return buildPayload(host)
}

/**
 * 组装隔离诊断：服务端按当前配置算出的屏蔽计划，用于排查「勾了但没生效」。
 * @param host 宿主读取上下文
 * @returns 全局工具名、能力分组与每个技能包的隔离计划
 */
async function buildDiagnostics(host: HostContext): Promise<unknown> {
  const document = await readPacks()
  const groups = await listGlobalToolGroups(host.tools, host.profileDir)

  return {
    globalTools: collectGlobalToolNames(host.tools),
    groups,
    packs: document.packs.map((pack) => ({
      id: pack.id,
      name: pack.name,
      plugins: pack.plugins,
      mcp: pack.mcp,
      isolate: planIsolation(pack, groups) ?? null,
    })),
  }
}

/** 串行化写入，避免并发保存互相覆盖同一份文档。 */
let writeChain: Promise<unknown> = Promise.resolve()

/** 已排队（含执行中）的写入数，用于拒绝过深的队列。 */
let queuedWrites = 0

/**
 * 把一次写入排进串行链。
 * @param task 真正执行写入的函数
 * @returns 本次写入的结果
 */
function enqueueWrite(task: () => Promise<unknown>): Promise<unknown> {
  queuedWrites += 1

  const next = writeChain.then(() => withTimeout(task(), WRITE_TIMEOUT_MS, '写入技能包'))
  // 链本身不能因为单次失败而中断；失败已经由发送方拿到的 Promise 报告
  writeChain = next
    .catch((error: unknown) => {
      console.error('[power-pack] 写入技能包失败:', error)
    })
    .finally(() => {
      queuedWrites -= 1
    })

  return next
}

/**
 * 处理一次写入请求：保存或删除技能包、设置默认技能包，或为「模式 + 技能包」合成组合预设。
 * @param request 写请求体
 * @param api 宿主预设服务
 * @param host 宿主读取上下文
 * @returns 技能包负载，或合成结果的预设 id
 */
async function handleWrite(
  request: PowerPackWriteRequest,
  api: AgentPresetApi,
  host: HostContext,
): Promise<PowerPacksPayload | PowerPackComposeResponse> {
  if (request.action === 'compose') {
    const document = await readPacks()
    // 总开关关闭时拒绝新组合：已注册的组合预设保持原样，绑定了技能包的历史会话不受影响
    if (!document.enabled) throw new Error('技能包功能未开启')
    const pack = document.packs.find((item) => item.id === request.pack)
    if (!pack) throw new Error('技能包不存在')
    if (request.mode.trim() === '') throw new Error('未指定模式')

    const groups = await listGlobalToolGroups(host.tools, host.profileDir)

    // 记录这次选择：宿主重启后要按它重建预设，旧会话才能重新恢复
    const presetId = await ensureComposedPreset(api, request.mode, pack, groups)
    await rememberComposed(pack.id, request.mode)

    return { presetId }
  }

  if (request.action === 'setEnabled') {
    if (typeof request.enabled !== 'boolean') throw new Error('开关状态无效')

    const document = await readPacks()
    // 没有任何技能包时开关不能打开：打开也没有可选内容
    if (request.enabled && document.packs.length === 0) {
      throw new Error('还没有创建技能包，无法开启')
    }

    document.enabled = request.enabled
    await writePacks(document)

    return buildPayload(host)
  }

  if (request.action === 'delete') {
    if (!isValidPackId(request.id)) throw new Error('技能包标识无效')

    const payload = await deletePack(request.id, host)
    await invalidateComposedPreset(api, request.id)
    await forgetComposedPack(request.id)
    return payload
  }

  if (request.action === 'setDefault') {
    if (!isValidPackId(request.id)) throw new Error('技能包标识无效')

    return setDefaultPack(request.id, host)
  }

  if (request.action === 'reorder') {
    // 客户端可能发出任意 JSON，先确认是字符串数组再交给重排逻辑
    if (!Array.isArray(request.ids) || request.ids.some((id) => typeof id !== 'string')) {
      throw new Error('技能包顺序无效')
    }

    return reorderPacks(request.ids, host)
  }

  const pack = normalizePack(request.pack)
  if (!pack) throw new Error('技能包定义无效')

  const payload = await savePack(pack, host)
  await invalidateComposedPreset(api, pack.id)

  return payload
}

/**
 * 注册技能包路由。
 * @param webServer 宿主 Web 服务器
 * @param api 宿主 Agent 预设服务
 * @param host 宿主读取上下文
 * @returns 注销函数
 */
export function installPowerPackRoutes(
  webServer: WebServerApi,
  api: AgentPresetApi,
  host: HostContext,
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
        const pathname = new URL(request.url ?? ROUTE_PATH, 'http://localhost').pathname
        const isRoute = pathname === ROUTE_PATH || pathname === `${ROUTE_PATH}/`

        if (request.method === 'GET') {
          // 子路径 /diagnose 只读回隔离计划，不改任何状态
          if (pathname === `${ROUTE_PATH}/diagnose`) {
            sendJson(response, 200, await buildDiagnostics(host))
            return
          }

          if (!isRoute) {
            sendJson(response, 404, { error: '未知接口' })
            return
          }

          sendJson(response, 200, await buildPayload(host))
          return
        }

        if (request.method === 'POST') {
          // 只接受本路由本身：避免任何子路径都被当成同一次写入
          if (!isRoute) {
            sendJson(response, 404, { error: '未知接口' })
            return
          }

          if (queuedWrites >= WRITE_QUEUE_LIMIT) {
            sendJson(response, 429, { error: '写入请求过多，请稍后重试' })
            return
          }

          const body = await readJsonBody(request, MAX_BODY_BYTES)
          if (!body.ok) {
            sendJsonBodyError(response, body, '请求体不是合法 JSON')
            return
          }

          if (typeof body.value !== 'object' || body.value === null) {
            sendJson(response, 400, { error: '请求体不是对象' })
            return
          }

          // 写入串行执行，读取操作仍可并发
          sendJson(
            response,
            200,
            await enqueueWrite(() =>
              handleWrite(body.value as PowerPackWriteRequest, api, host)),
          )
          return
        }

        response.writeHead(405, { allow: 'GET, POST' })
        response.end()
      } catch (error) {
        console.error('[power-pack] 处理技能包请求失败:', error)
        sendJson(response, 500, {
          error: error instanceof Error ? error.message : String(error),
        })
      }
    },
  })
}
