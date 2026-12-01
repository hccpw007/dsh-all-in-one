import React, { useEffect, useState } from 'react'

import { cn } from '../../common/cn'
import { CardChevron } from '../../components/CardChevron'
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

/** 残留清理的交互阶段：空闲 → 等待确认 → 正在执行。 */
type CleanupPhase = 'idle' | 'confirming' | 'running'

/** 清理提示的停留时间：确认文案与结果都自动收起，不长期挂在卡片上。 */
const NOTICE_TIMEOUT_MS = 5000

/**
 * 「删除会话」开关入口。
 *
 * 切换后写入本地状态并刷新页面：删除按钮由会话行在渲染时读取该状态决定
 * 是否出现，刷新一次才能让已经打开的列表也按新状态展示。
 *
 * 卡片右下角的「清理残留」用于清掉历史残留（会话已删、缓存或工作区 id 还在的记录），
 * 位置与其它页面型卡片的「设置」入口一致；需要点两次：第一次进入确认态，
 * 第二次才真正请求宿主清理。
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

  // 提示到点自动消失：确认态与结果都不该一直留在卡片上
  useEffect(() => {
    // 执行中的提示要留到请求返回，不参与自动消失
    if (cleanupPhase === 'running' || cleanupNote === null) return

    const timer = window.setTimeout(() => {
      setCleanupNote(null)
      setCleanupPhase('idle')
    }, NOTICE_TIMEOUT_MS)

    return () => window.clearTimeout(timer)
  }, [cleanupNote, cleanupPhase])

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
      {/* 卡片容器：左侧是说明，右侧一列放开关与清理入口，避免点说明时误触发 */}
      <div className="flex w-full flex-1 items-start gap-2 rounded-lg border border-line4 bg-layer1 px-2.5 py-1">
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
        {/* 右侧一列：开关在上、清理入口在下，与页面型卡片的「设置」位置对齐 */}
        <div className="flex shrink-0 flex-col items-end gap-2 self-start">
          {/* 开关轨道与滑块：整卡唯一的开关，语义由 role 与 aria-checked 表达 */}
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
          {/* 残留清理入口：点两次才执行，避免误触清掉派生记录 */}
          <button
            type="button"
            aria-label={t('cleanupAction')}
            title={t('cleanupAction')}
            disabled={cleanupPhase === 'running'}
            onClick={() => void handleCleanup()}
            className={cn(
              'flex items-center justify-center gap-0.5 rounded-md border-0 bg-transparent p-0 text-[11px] leading-[16px] text-secondary transition',
              'hover:text-primary',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand',
              cleanupPhase === 'running' ? 'opacity-50' : '',
            )}
          >
            {cleanupPhase === 'running' ? t('cleanupRunning') : t('cleanupAction')}
            <CardChevron />
          </button>
        </div>
      </div>
      {/* 存储失败提示：说明开关状态没有保存 */}
      {saveFailed ? (
        <p className="mt-0.5 text-[12px] leading-[16px] text-danger">{t('saveFailed')}</p>
      ) : null}
      {/* 清理提示：确认文案与清理结果都显示在这里，5 秒后自动消失 */}
      {cleanupNote !== null ? (
        <p className="mt-0.5 text-[12px] leading-[16px] text-secondary">{cleanupNote}</p>
      ) : null}
    </div>
  )
}
