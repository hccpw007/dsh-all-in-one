import type { FeatureLocales } from '../../shell/registry'

/**
 * 「删除会话」卡片的中英文文案；key 由外壳统一加 `delete-session.` 前缀。
 *
 * 卡片标题、条目动作与确认弹窗统一用「删除会话」的说法：本功能做的就是删除
 * 会话，并在开关打开后收起宿主的归档入口（归档只把会话藏起来，记录仍在磁盘上）。
 */
export const deleteSessionLocales: FeatureLocales = {
  zh: {
    // 开关标题
    title: '删除会话',
    // 开关用途说明：说明两个删除入口、运行中的会话会被跳过、归档与右键菜单里的删除工作区同时收起
    description: '会话行加删除按钮，工作区菜单可一键删全部；运行中的会话跳过。',
    // 开关状态写入失败时的提示
    saveFailed: '保存开关状态失败，请检查浏览器存储权限。',
    // 卡片右下角清理入口的文字（与其它卡片的「设置」同位）
    cleanupAction: '清理',
    // 第一次点击后的确认提示：说明只清已删会话的派生记录
    cleanupConfirm: '再点一次清理：只删除已删会话留下的缓存与工作区记录，现存会话不受影响。',
    // 清理执行中替换入口文字的状态提示
    cleanupRunning: '清理中…',
    // 清理完成提示，{count} 为清理掉的记录条数
    cleanupDone: '已清理 {count} 条残留记录',
    // 清理失败时的提示前缀，后面拼接宿主返回的原因
    cleanupFailed: '清理残留记录失败',
    // 会话行删除按钮的可访问名称与悬停提示
    action: '删除会话',
    // 工作区「更多」菜单里的批量删除入口
    deleteAllAction: '删除所有会话',
    // 确认弹窗标题
    confirmTitle: '删除会话',
    // 确认弹窗的说明文字，指出弹窗里给出的是哪一条会话
    confirmTarget: '即将删除以下会话：',
    // 确认弹窗的删除范围说明
    confirmMessage:
      '将删除该会话的本地记录：对话正文、标题缓存与列表记录，删除后无法恢复。',
    // 批量删除确认弹窗标题
    confirmAllTitle: '删除所有会话',
    // 批量删除确认弹窗的说明文字，指出弹窗里给出的是哪个工作区
    confirmAllTarget: '即将删除以下工作区中的会话：',
    // 批量删除确认弹窗的会话数量说明，{count} 为条数
    confirmAllCount: '共 {count} 条会话',
    // 批量删除的删除范围说明：说明跳过运行中的会话、包含归档会话且无法恢复
    confirmAllMessage:
      '将删除该工作区中所有不在运行中的会话（含已归档会话）的本地记录，删除后无法恢复；正在执行任务的会话会保留。',
    // 确认弹窗的取消按钮
    confirmCancel: '取消',
    // 确认弹窗的确认按钮
    confirmDelete: '删除',
    // 删除进行中的按钮与状态文字
    deleting: '正在删除',
    // 删除失败时的提示前缀，后面拼接宿主返回的原因
    deleteFailed: '删除会话失败',
    // 批量删除部分失败时的提示，{count} 为失败条数
    deleteAllPartial: '有 {count} 条会话删除失败，可关闭后重新操作。',
  },
  en: {
    // Switch title
    title: 'Delete session',
    // Switch description covering both delete entries, the running-session skip, hidden archive entries and the right-click workspace delete
    description: 'Row delete buttons and workspace delete-all; running sessions are skipped.',
    // Shown when the switch state cannot be persisted
    saveFailed: 'Could not save the switch state. Check browser storage permissions.',
    // Label of the cleanup entry at the card's bottom right, aligned with other cards' Settings
    cleanupAction: 'Clean up',
    // Shown after the first click: explains that only records of deleted sessions are removed
    cleanupConfirm:
      'Click again to clean up: only caches and workspace entries of deleted sessions are removed; existing sessions are untouched.',
    // Replaces the entry label while the cleanup request is running
    cleanupRunning: 'Cleaning…',
    // Shown when cleanup succeeds; {count} is the number of removed records
    cleanupDone: 'Cleaned up {count} leftover records',
    // Prefix for a failed cleanup, followed by the host's reason
    cleanupFailed: 'Could not clean up leftover records',
    // Accessible name and hover hint of the row delete button
    action: 'Delete session',
    // Bulk delete entry in the workspace More menu
    deleteAllAction: 'Delete all sessions',
    // Confirmation dialog title
    confirmTitle: 'Delete session',
    // Dialog line introducing the session being deleted
    confirmTarget: 'About to delete:',
    // Dialog text describing what is removed
    confirmMessage:
      'This removes the session’s local records: the conversation log, its title cache, and its list entry. It cannot be undone.',
    // Bulk confirmation dialog title
    confirmAllTitle: 'Delete all sessions',
    // Dialog line introducing the workspace whose sessions are deleted
    confirmAllTarget: 'About to delete sessions in:',
    // Session count line of the bulk dialog; {count} is the number of sessions
    confirmAllCount: '{count} sessions in total',
    // Bulk dialog text: running sessions are kept, archived ones included, irreversible
    confirmAllMessage:
      'This removes every non-running session in this workspace, including archived ones: conversation logs, title caches, and list entries. It cannot be undone; sessions with running work are kept.',
    // Cancel button of the confirmation dialog
    confirmCancel: 'Cancel',
    // Confirming delete button
    confirmDelete: 'Delete',
    // Button label and status text while deleting
    deleting: 'Deleting',
    // Prefix for a failed delete, followed by the host's reason
    deleteFailed: 'Could not delete the session',
    // Shown when part of a bulk delete failed; {count} is the number of failed sessions
    deleteAllPartial: '{count} sessions could not be deleted. Close and try again.',
  },
}
