/**
 * 已装插件的会话级客户端隔离。
 *
 * 宿主侧的隔离行只能摘掉工具与提示词，已装插件的 web 客户端 bundle 仍会在
 * 页面里渲染自己的入口（例如 dsh-purge 在新会话页追加的胶囊）。这里按当前
 * 会话绑定的技能包，把被排除插件的客户端条目临时停用，切到允许它的会话时
 * 再恢复——停用只改 loader 的内存树，不写 profile，因此不会影响其它会话。
 *
 * 两处限制必须保留在代码里：
 * - 停用是「尽量」：宿主重新下发客户端插件图时可能把条目重建回启用态，
 *   下次会话切换会按条目实际状态再摘一次，不依赖本地记录的旧状态。
 * - 停用失败只记日志：某个插件重启报错不能连带阻断其它插件的隔离与页面本身。
 */
import type { LoaderApi, LoaderEntryApi, PluginContext } from '../../types/plugin'
import { loadPowerPacks } from './api'
import { deniedPlugins } from './plugin-scope'
import { parsePresetId, type SeatStore } from './seat-store'
import type { PowerPacksPayload } from './types'

/** 本插件自身的包名：停用它等于先卸载隔离逻辑，永远不能进入停用名单。 */
const SELF_PACKAGE = 'dsh-all-in-one'
/** 连续快照通知的合并窗口：切会话会连带触发多次会话列表变化。 */
const DEBOUNCE_MS = 120
/** 技能包列表的缓存时长；设置页改完规则后最迟这么久在客户端生效。 */
const CACHE_TTL_MS = 30_000

/** 按包名启停客户端插件条目，串行执行避免同一插件被并发 update。 */
interface EntryToggler {
  /**
   * 让客户端条目的启停状态对齐目标集合。
   * @param names 当前会话要停用的插件包名
   * @returns 本轮变更完成后 resolve
   */
  apply(names: string[]): Promise<void>
}

/**
 * 创建客户端条目启停器。
 *
 * 只恢复本功能停用过的条目：宿主自己停用的插件不能被这里顺手启用。
 * 停用前按 `fiber` 是否存在判断实际状态，因此宿主重建条目后也能再摘一次。
 * @param loader 宿主客户端 loader 服务
 * @returns 启停器
 */
function createEntryToggler(loader: LoaderApi): EntryToggler {
  /** 本功能停用过的包名。 */
  const ownDisabled = new Set<string>()
  /** 串行队列：同一条目的 update 不能并发。 */
  let queue: Promise<void> = Promise.resolve()

  const findEntry = (name: string): LoaderEntryApi | undefined => {
    for (const entry of loader.entries()) {
      if (entry.options.name === name) return entry
    }

    return undefined
  }

  const runOnce = async (names: string[]): Promise<void> => {
    const wanted = new Set(names)

    // 停用：按条目实际状态判断，宿主把条目重建回启用态时会在这里再摘一次
    for (const name of wanted) {
      // 停用自身会同时卸载本隔离逻辑，导致再也无法恢复
      if (name === SELF_PACKAGE) continue
      const entry = findEntry(name)
      if (entry === undefined) continue
      // fiber 不存在说明已经停用（或从未加载成功），无需重复停用
      if (entry.fiber === undefined) continue

      try {
        await entry.update({ disabled: true })
        ownDisabled.add(name)
        console.info('[power-pack] 会话隔离：已停用客户端插件', name)
      } catch (error) {
        console.error('[power-pack] 会话隔离：停用客户端插件失败:', name, error)
      }
    }

    // 恢复：只处理本功能停用过的条目，不动宿主的启停状态
    for (const name of [...ownDisabled]) {
      if (wanted.has(name)) continue
      const entry = findEntry(name)
      ownDisabled.delete(name)
      if (entry === undefined) continue

      try {
        await entry.update({ disabled: false })
        console.info('[power-pack] 会话隔离：已恢复客户端插件', name)
      } catch (error) {
        console.error('[power-pack] 会话隔离：恢复客户端插件失败:', name, error)
      }
    }
  }

  return {
    apply(names) {
      queue = queue.then(() => runOnce(names)).catch((error: unknown) => {
        console.error('[power-pack] 会话隔离：应用插件启停失败:', error)
      })

      return queue
    },
  }
}

/**
 * 取当前界面应该生效的技能包标识。
 *
 * 已有内容的会话以绑定记录为准：新建会话页的选择保存在 store 里，切到历史
 * 会话后它可能还停留在上一次的选择上，直接采用会误判排除范围。
 * @param ctx 客户端插件上下文（已注入 sessions）
 * @param seat 新会话界面的选择状态
 * @returns 技能包标识；空字符串表示不叠加技能包
 */
function activePackId(ctx: PluginContext, seat: SeatStore): string {
  const state = ctx.sessions?.list.getSnapshot()
  const summary = state?.ids
    .map((id) => state.byId[id])
    .find((item) => (item?.retainedBy?.mainView ?? 0) > 0)

  if (summary !== undefined && summary.blank === false) {
    const preset = summary.projectionValues?.agentPreset
    return typeof preset === 'string' ? parsePresetId(preset).pack : ''
  }

  return seat.getSnapshot().pack
}

/**
 * 安装已装插件的会话级客户端隔离。
 *
 * 会话变化与新会话页的技能包切换都会触发重算，首次安装时立即算一次，避免
 * 页面打开后先闪一下插件的入口再消失。
 * @param ctx 客户端插件上下文（已注入 loader、sessions）
 * @param seat 新会话界面的选择状态
 */
export function installPluginIsolation(ctx: PluginContext, seat: SeatStore): void {
  const loader = ctx.loader
  // 宿主版本不带 loader 服务时只保留宿主侧的工具与提示词隔离
  if (loader === undefined) return

  const toggler = createEntryToggler(loader)
  let payload: PowerPacksPayload | undefined
  let loadedAt = 0
  let timer: number | undefined
  let running = false
  let rerun = false

  const run = async (): Promise<void> => {
    if (running) {
      rerun = true
      return
    }

    running = true
    try {
      // 规则可能刚在设置页改过，隔一段时间重新读取；平时只算规则不发请求
      if (payload === undefined || Date.now() - loadedAt > CACHE_TTL_MS) {
        payload = await loadPowerPacks()
        loadedAt = Date.now()
      }

      const packId = activePackId(ctx, seat)
      const pack = payload.packs.find((item) => item.id === packId)
      await toggler.apply(deniedPlugins(pack, payload.catalog.globalGroups))
    } catch (error) {
      console.error('[power-pack] 会话隔离：读取技能包或应用隔离失败:', error)
    } finally {
      running = false
      if (rerun) {
        rerun = false
        schedule()
      }
    }
  }

  function schedule(): void {
    if (timer !== undefined) window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      timer = undefined
      void run()
    }, DEBOUNCE_MS)
  }

  ctx.effect(() => {
    const offSeat = seat.subscribe(schedule)
    const offSessions = ctx.sessions?.list.subscribe?.(schedule)
    schedule()

    return () => {
      offSeat()
      offSessions?.()
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, 'power-pack: plugin isolation')
}
