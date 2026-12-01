/**
 * 「删除会话」的宿主侧扩展。
 *
 * 浏览器无法删除宿主磁盘上的会话目录，这里注册一条本地路由代为删除；
 * 是否显示删除按钮由客户端开关决定，宿主侧不持有该状态。
 *
 * 删除请求只能改磁盘，宿主进程里的会话与它的派生缓存要靠两处配合：
 *   - 删除前由会话存储 flush 尚未落盘的会话（否则磁盘上无目录可删）；
 *   - 删除后登记补清，等宿主释放该会话时再清一次投影缓存。
 */
import type { HostPluginContext, StorageDomainApi } from '../../types/host'

import { resolveDshHome } from '../../common/dsh-home'
import { installDisposeSweep } from './host/dispose-sweep'
import { createProjectionCacheStore } from './host/projcache-store'
import { installDeleteSessionRoutes } from './host/routes'

/** 功能标识，与 feature 目录名一致；装配失败时用于定位。 */
export const id = 'delete-session'

/** 删除接口挂在 Web 服务器上；服务缺失时本扩展不生效。 */
export const inject = ['webServer']

/**
 * 注册删除会话的路由与删除后的补清监听。
 * @param ctx 宿主插件上下文
 */
export function apply(ctx: HostPluginContext): void {
  const webServer = ctx.webServer
  if (webServer === undefined) {
    console.error('[delete-session] 未取得 webServer 服务，删除会话接口不会注册')
    return
  }

  // 补清用的是本次删除后新解析出的缓存清理器：宿主服务可能晚于本插件就绪
  const sweep = installDisposeSweep(ctx, () => {
    const domain = ctx.get('storageDomain') as StorageDomainApi | undefined

    return createProjectionCacheStore(resolveDshHome(), () => domain?.get('session_projcache'))
  })
  ctx.effect(() => () => sweep.dispose(), 'delete-session: dispose sweep')

  ctx.effect(
    () => installDeleteSessionRoutes(ctx, webServer, sweep),
    'delete-session: routes',
  )
}
