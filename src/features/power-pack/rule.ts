/**
 * 技能包资源规则的三态判断。
 *
 * 宿主侧的隔离计划与客户端侧的插件界面隔离都按同一套规则判断哪些能力被
 * 排除，抽成纯函数避免两边各写一份，规则一旦不一致会出现「工具已摘掉、
 * 界面还在」或相反的情况。
 */
import type { ResourceRule } from './types'

/**
 * 判断一个能力标识是否被规则排除。
 * @param rule 技能包规则
 * @param id 能力组标识
 * @returns 需要排除时返回 true
 */
export function isDenied(rule: ResourceRule, id: string): boolean {
  const selected = rule.items.includes(id)

  switch (rule.mode) {
    case 'include':
      // 「仅应用」：没有勾选的组都要排除
      return !selected
    case 'exclude':
      return selected
    default:
      return false
  }
}
