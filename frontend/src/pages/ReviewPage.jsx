import { useState, useEffect } from 'react'
import { apiGet, apiPost } from '../api'
import { useToast } from '../components/Toast'
import ApiKeyBanner from '../components/ApiKeyBanner'
import './ReviewPage.css'

function extractSuggestions(sessionData) {
  if (Array.isArray(sessionData)) return sessionData
  if (Array.isArray(sessionData?.suggestions)) return sessionData.suggestions
  if (Array.isArray(sessionData?.sessions)) {
    return sessionData.sessions.flatMap(session => session.suggestions || [])
  }
  return []
}

function DiffView({ diffSpans }) {
  if (!diffSpans || diffSpans.length === 0) return null
  return (
    <div className="diff-view">
      {diffSpans.map((span, i) => (
        <span key={i} className={`diff-span diff-${span.type}`}>
          {span.text}
        </span>
      ))}
    </div>
  )
}

function SuggestionCard({ suggestion, onAccept, onReject, processing }) {
  const [showReasoning, setShowReasoning] = useState(false)
  const isResolved = suggestion.status === 'accepted' || suggestion.status === 'rejected'
  const isAccepted = suggestion.status === 'accepted'
  const isRejected = suggestion.status === 'rejected'

  const dimensionColors = {
    grammar: { bg: '#e3f2fd', color: '#1565c0' },
    pacing: { bg: '#fff3e0', color: '#e65100' },
    consistency: { bg: '#f3e5f5', color: '#6a1b9a' },
    dialogue: { bg: '#e8f5e9', color: '#2e7d32' },
    show_dont_tell: { bg: '#fce4ec', color: '#c62828' },
    repetition: { bg: '#fffde7', color: '#f57f17' },
    logic: { bg: '#e0f7fa', color: '#00838f' },
    emotion: { bg: '#ede7f6', color: '#4527a0' },
  }

  const dc = dimensionColors[suggestion.dimension] || dimensionColors.grammar

  return (
    <div className={`suggestion-card ${isResolved ? 'resolved' : ''}`}>
      <div className="suggestion-header">
        <span
          className="dimension-tag"
          style={{ backgroundColor: dc.bg, color: dc.color }}
        >
          {suggestion.dimension}
        </span>
        {isAccepted && <span className="status-badge status-accepted">已接受</span>}
        {isRejected && <span className="status-badge status-rejected">已拒绝</span>}
      </div>

      <DiffView diffSpans={suggestion.diff_spans} />

      {suggestion.reasoning && (
        <div className="reasoning-section">
          <button
            className="reasoning-toggle"
            onClick={() => setShowReasoning(!showReasoning)}
          >
            {showReasoning ? '▼' : '▶'} AI 思考
          </button>
          {showReasoning && (
            <div className="reasoning-content">
              {suggestion.reasoning}
            </div>
          )}
        </div>
      )}

      <div className="suggestion-actions">
        <button
          className="btn-accept"
          onClick={() => onAccept(suggestion.id)}
          disabled={isResolved || processing}
        >
          接受
        </button>
        <button
          className="btn-reject"
          onClick={() => onReject(suggestion.id)}
          disabled={isResolved || processing}
        >
          拒绝
        </button>
      </div>
    </div>
  )
}

export default function ReviewPage() {
  const { addToast } = useToast()
  const [chapters, setChapters] = useState([])
  const [selectedChapter, setSelectedChapter] = useState('')
  const [dimensions, setDimensions] = useState([])
  const [selectedDimensions, setSelectedDimensions] = useState([])
  const [suggestions, setSuggestions] = useState([])
  const [loading, setLoading] = useState(false)
  const [processingIds, setProcessingIds] = useState(new Set())
  const [error, setError] = useState(null)

  // Load chapters and dimensions on mount
  useEffect(() => {
    loadChapters()
    loadDimensions()
  }, [])

  useEffect(() => {
    if (!selectedChapter) {
      setSuggestions([])
      return
    }
    loadSuggestions(selectedChapter)
  }, [selectedChapter])

  const loadChapters = async () => {
    try {
      const data = await apiGet('/writing/chapters')
      setChapters(data || [])
    } catch (e) {
      setError('加载章节失败: ' + e.message)
      addToast('加载章节失败: ' + (e.message || '未知错误'), 'error')
    }
  }

  const loadSuggestions = async (chapterId) => {
    try {
      const sessionData = await apiGet(`/review/sessions/${chapterId}`)
      setSuggestions(extractSuggestions(sessionData))
    } catch (e) {
      setError('加载历史审核失败: ' + e.message)
      addToast('加载历史审核失败: ' + (e.message || '未知错误'), 'error')
      setSuggestions([])
    }
  }

  const loadDimensions = async () => {
    try {
      const data = await apiGet('/review/dimensions')
      const dimList = Array.isArray(data) ? data : (data.dimensions || [])
      setDimensions(dimList)
      if (dimList.length > 0) {
        setSelectedDimensions(dimList.filter(d => d.enabled !== false).map(d => d.id))
      }
    } catch (e) {
      setError('加载审核维度失败: ' + e.message)
      addToast('加载审核维度失败: ' + (e.message || '未知错误'), 'error')
    }
  }

  const toggleDimension = (dimId) => {
    setSelectedDimensions(prev =>
      prev.includes(dimId)
        ? prev.filter(id => id !== dimId)
        : [...prev, dimId]
    )
  }

  const startReview = async () => {
    if (!selectedChapter) {
      setError('请选择一个章节')
      return
    }
    if (selectedDimensions.length === 0) {
      setError('请至少选择一个审核维度')
      return
    }
    setError(null)
    setLoading(true)
    try {
      const result = await apiPost('/review/analyze', {
        chapter_id: selectedChapter,
        dimensions: selectedDimensions,
      })
      setSuggestions(result.suggestions || [])
      await loadSuggestions(selectedChapter)
    } catch (e) {
      setError('审核失败: ' + e.message)
      addToast('审核失败: ' + (e.message || '未知错误'), 'error')
    }
    setLoading(false)
  }

  const handleAccept = async (id) => {
    setProcessingIds(prev => new Set(prev).add(id))
    try {
      await apiPost(`/review/suggestions/${id}/accept`, {})
      setSuggestions(prev =>
        prev.map(s => s.id === id ? { ...s, status: 'accepted' } : s)
      )
    } catch (e) {
      setError('接受失败: ' + e.message)
      addToast('接受失败: ' + (e.message || '未知错误'), 'error')
    }
    setProcessingIds(prev => {
      const next = new Set(prev)
      next.delete(id)
      return next
    })
  }

  const handleReject = async (id) => {
    setProcessingIds(prev => new Set(prev).add(id))
    try {
      await apiPost(`/review/suggestions/${id}/reject`, {})
      setSuggestions(prev =>
        prev.map(s => s.id === id ? { ...s, status: 'rejected' } : s)
      )
    } catch (e) {
      setError('拒绝失败: ' + e.message)
      addToast('拒绝失败: ' + (e.message || '未知错误'), 'error')
    }
    setProcessingIds(prev => {
      const next = new Set(prev)
      next.delete(id)
      return next
    })
  }

  const handleAcceptAll = async () => {
    const pending = suggestions.filter(s => s.status === 'pending' || !s.status)
    if (pending.length === 0) return
    setLoading(true)
    try {
      for (const suggestion of pending) {
        await apiPost(`/review/suggestions/${suggestion.id}/accept`, {})
      }
      await loadSuggestions(selectedChapter)
    } catch (e) {
      setError('批量接受失败: ' + e.message)
      addToast('批量接受失败: ' + (e.message || '未知错误'), 'error')
    }
    setLoading(false)
  }

  const stats = {
    total: suggestions.length,
    accepted: suggestions.filter(s => s.status === 'accepted').length,
    rejected: suggestions.filter(s => s.status === 'rejected').length,
    pending: suggestions.filter(s => s.status === 'pending' || !s.status).length,
  }

  const hasPending = stats.pending > 0

  return (
    <div className="review-page">
      <ApiKeyBanner />
      <h1 className="review-page-title">审核润色</h1>

      {error && (
        <div className="error-banner">
          {error}
          <button className="error-close" onClick={() => setError(null)}>×</button>
        </div>
      )}

      {/* Control panel */}
      <div className="review-controls">
        <div className="control-group">
          <label className="control-label">选择章节</label>
          <select
            className="chapter-select"
            value={selectedChapter}
            onChange={e => setSelectedChapter(e.target.value)}
          >
            <option value="">请选择章节...</option>
            {chapters.map(ch => (
              <option key={ch.id} value={ch.id}>
                {ch.node_title || ch.title || `章节 ${ch.id}`}
              </option>
            ))}
          </select>
        </div>

        <div className="control-group">
          <label className="control-label">审核维度</label>
          <div className="dimensions-list">
            {dimensions.map(dim => {
              const dimId = dim.id || dim.key || dim
              const dimLabel = dim.name || dim.label || dimId
              return (
                <label key={dimId} className="dimension-checkbox">
                  <input
                    type="checkbox"
                    checked={selectedDimensions.includes(dimId)}
                    onChange={() => toggleDimension(dimId)}
                  />
                  <span className="checkbox-label">{dimLabel}</span>
                </label>
              )
            })}
          </div>
        </div>

        <div className="control-actions">
          <button
            className="btn-primary"
            onClick={startReview}
            disabled={loading || !selectedChapter || selectedDimensions.length === 0}
          >
            {loading ? '审核中...' : '开始审核'}
          </button>
        </div>
      </div>

      {/* Empty state when no chapters */}
      {chapters.length === 0 && !loading && (
        <div className="empty-state">
          <p>选择一个已完成的章节进行审核</p>
        </div>
      )}

      {/* Statistics */}
      {suggestions.length > 0 && (
        <div className="stats-bar">
          <span className="stat-item">总计 {stats.total}</span>
          <span className="stat-item stat-accepted">已接受 {stats.accepted}</span>
          <span className="stat-item stat-rejected">已拒绝 {stats.rejected}</span>
          <span className="stat-item stat-pending">待处理 {stats.pending}</span>
          {hasPending && (
            <button
              className="btn-apply-all"
              onClick={handleAcceptAll}
              disabled={loading}
            >
              应用所有修改
            </button>
          )}
        </div>
      )}

      {/* Suggestions list */}
      <div className="suggestions-list">
        {suggestions.length === 0 && !loading && (
          <div className="empty-state">
            <p className="muted">选择章节并点击"开始审核"以查看建议</p>
          </div>
        )}
        {suggestions.map(suggestion => (
          <SuggestionCard
            key={suggestion.id}
            suggestion={suggestion}
            onAccept={handleAccept}
            onReject={handleReject}
            processing={processingIds.has(suggestion.id)}
          />
        ))}
      </div>
    </div>
  )
}
