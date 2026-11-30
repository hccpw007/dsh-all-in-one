/**
 * 技能包对已装插件的排除范围。
 *
 * 宿主侧用它算工具掩码，客户端侧用它算「当前会话要把哪些插件从页面里摘掉」，
 * 两边必须得出同一份包名集合，否则会出现工具已屏蔽、插件界面仍在的情况。
 */
import { isDenied } from './rule'
import type { GlobalToolGroup, PowerPack } from './types'

/**
 * 算出技能包排除掉的已装插件包名。
 *
 * 只有 `kind === 'installed'` 的组有对应的客户端插件条目；全局 MCP 服务器与
 * 标准工具行没有客户端界面，不在这里处理。「仅应用」模式下未勾选的插件同样
 * 算作排除，因此必须依赖宿主枚举出的完整能力组才能算准。
 * @param pack 技能包定义；没有技能包时视为不排除
 * @param groups 宿主枚举出的全局能力组
 * @returns 被排除的插件包名，已去重并排序
 */
export function deniedPlugins(pack: PowerPack | undefined, groups: GlobalToolGroup[]): string[] {
  if (pack === undefined) return []

  const rule = pack.plugins
  // 「仅排除」的包名直接写在规则里，不依赖宿主枚举；枚举失败时仍能摘掉插件
  const names =
    rule.mode === 'exclude'
      ? rule.items.filter((id) => id.startsWith('pkg:')).map((id) => id.slice('pkg:'.length))
      : groups
          .filter((group) => group.kind === 'installed' && isDenied(rule, group.id))
          .map((group) => group.id.slice('pkg:'.length))

  return [...new Set(names)].sort((left, right) => left.localeCompare(right))
}
