import React, { useState } from 'react'

import { cn } from '../../common/cn'
import type { FeatureSwitchProps } from '../../shell/registry'
import { requestCleanupResiduals } from './api'
import { readDeleteSessionEnabled, writeDeleteSessionEnabled } from './delete-session'

/**
 * 开关入口图标：垃圾桶，表达删除会话。
 */
function TrashIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 7h16" />
      <path d="M10 4h4" />
      <path d="M9 7v11" />
      <path d="M15 7v11" />
      <path d="M6 7h12l-1 13H7L6 7Z" />
    </svg>
  )
}

/** 残留清理图标：扫帚，表达清理已删会话留下的派生记录。 */
function BroomIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M14 4l6 6" />
      <path d="M9 9l6 6" />
      <path d="M12 12c-1 4-4 7-8 8 1-4 4-7 8-8Z" />
    </svg>
  )
}

/** 残留清理的交互阶段：空闲 → 等待确认 → 正在执行。 */
type CleanupPhase = 'idle' | 'confirming' | 'running'

/**
 * 「删除会话」开关入口。
 *
 * 切换后写入本地状态并刷新页面：删除按钮由会话行在渲染时读取该状态决定
 * 是否出现，刷新一次才能让已经打开的列表也按新状态展示。
 *
 * 卡片里的扫帚按钮用于清理历史残留（会话已删、缓存或工作区 id 还在的记录），
 * 需要点两次：第一次进入确认态，第二次才真正请求宿主清理。
 * @param props t 已绑定本 feature 的 key 前缀
 */
export function DeleteSessionToggle({ t }: FeatureSwitchProps) {
  // 惰性读取一次本地状态，作为开关的初始位置
  const [enabled, setEnabled] = useState(readDeleteSessionEnabled)
  // 存储失败时不刷新页面，并在行内提示，避免用户误以为已经保存
  const [saveFailed, setSaveFailed] = useState(false)
  // 残留清理的交互阶段与结果提示；提示同时承担确认文案
  const [cleanupPhase, setCleanupPhase] = useState<CleanupPhase>('idle')
  const [cleanupNote, setCleanupNote] = useState<string | null>(null)

  const handleToggle = () => {
    const next = !enabled

    if (!writeDeleteSessionEnabled(next)) {
      setSaveFailed(true)
      return
    }

    setSaveFailed(false)
    setEnabled(next)
    window.location.reload()
  }

  /**
   * 点一次进入确认态，再点一次请求宿主清理残留。
   */
  const handleCleanup = async (): Promise<void> => {
    if (cleanupPhase === 'running') return

    if (cleanupPhase === 'idle') {
      setCleanupPhase('confirming')
      setCleanupNote(t('cleanupConfirm'))

      return
    }

    setCleanupPhase('running')
    setCleanupNote(t('cleanupRunning'))

    try {
      const report = await requestCleanupResiduals()
      const count = report.projectionRecords + report.workspaceIds

      setCleanupNote(t('cleanupDone').replace('{count}', String(count)))
    } catch (error) {
      console.error('[delete-session] 清理残留失败:', error)
      setCleanupNote(`${t('cleanupFailed')}：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setCleanupPhase('idle')
    }
  }

  return (
    <div className="flex h-full flex-col">
      {/* 卡片容器：只有右侧开关参与交互，点标题与说明不切换，避免浏览设置时误触 */}
      <div className="flex w-full flex-1 items-center gap-2 rounded-lg border border-line4 bg-layer1 px-2.5 py-1">
        {/* 入口图标 */}
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-base text-brand">
          <TrashIcon />
        </span>
        {/* 入口标题与说明 */}
        <span className="min-w-0 flex-1">
          {/* 开关标题 */}
          <span className="block text-[13px] font-medium leading-[16px] text-primary">{t('title')}</span>
          {/* 开关用途说明 */}
          <span className="line-clamp-2 block text-[11px] leading-[14px] text-secondary">
            {t('description')}
          </span>
        </span>
        {/* 残留清理按钮：点两次才执行，避免误触清掉派生记录 */}
        <button
          type="button"
          aria-label={t('cleanupAction')}
          title={t('cleanupAction')}
          disabled={cleanupPhase === 'running'}
          onClick={() => void handleCleanup()}
          className={cn(
            'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-0 bg-transparent p-0 text-secondary transition',
            'hover:bg-base hover:text-brand',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2',
            cleanupPhase === 'running' ? 'opacity-50' : '',
          )}
        >
          <BroomIcon />
        </button>
        {/* 开关轨道与滑块：整卡唯一的交互区，开关语义由 role 与 aria-checked 表达 */}
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label={t('title')}
          onClick={handleToggle}
          className={cn(
            'flex h-5 w-9 shrink-0 items-center aio-switch border-0 p-0 transition',
            enabled ? 'bg-brand' : 'bg-line2',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2',
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'h-4 w-4 aio-switch bg-base shadow transition-transform',
              enabled ? 'translate-x-[18px]' : 'translate-x-0.5',
            )}
          />
        </button>
      </div>
      {/* 存储失败提示：说明开关状态没有保存 */}
      {saveFailed ? (
        <p className="mt-0.5 text-[12px] leading-[16px] text-danger">{t('saveFailed')}</p>
      ) : null}
      {/* 清理提示：确认文案与清理结果都显示在这里 */}
      {cleanupNote !== null ? (
        <p className="mt-0.5 text-[12px] leading-[16px] text-secondary">{cleanupNote}</p>
      ) : null}
    </div>
  )
}
