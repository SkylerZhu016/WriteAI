import { useEffect, useRef } from 'react'

export default function ContextMenu({ x, y, visible, hasSelection, onOptimize, onGenerate, onClose }) {
  const menuRef = useRef(null)

  useEffect(() => {
    if (!visible) return
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        onClose()
      }
    }
    const handleEscape = (e) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [visible, onClose])

  if (!visible) return null

  return (
    <div
      ref={menuRef}
      className="context-menu"
      style={{ left: x, top: y }}
    >
      {hasSelection ? (
        <button className="context-menu-item" onClick={onOptimize}>
          <span className="context-menu-icon">✨</span>
          <span className="context-menu-label">AI 优化</span>
        </button>
      ) : (
        <button className="context-menu-item" onClick={onGenerate}>
          <span className="context-menu-icon">✍️</span>
          <span className="context-menu-label">AI 帮写</span>
        </button>
      )}
    </div>
  )
}
