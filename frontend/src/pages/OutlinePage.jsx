import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { apiGet, apiPost, apiPut, apiDelete } from '../api'
import { useToast } from '../components/Toast'
import ApiKeyBanner from '../components/ApiKeyBanner'
import './OutlinePage.css'

const NODES_PER_PAGE = 10

export default function OutlinePage() {
  const navigate = useNavigate()
  const { addToast } = useToast()
  const [idea, setIdea] = useState('')
  const [loading, setLoading] = useState(false)
  const [outlines, setOutlines] = useState([])
  const [selectedOutline, setSelectedOutline] = useState(null)
  const [nodes, setNodes] = useState([])
  const [error, setError] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const [isEditingTitle, setIsEditingTitle] = useState(false)
  const [editTitle, setEditTitle] = useState('')

  useEffect(() => { loadOutlines() }, [])

  useEffect(() => {
    setCurrentPage(1)
  }, [selectedOutline?.id])

  const loadOutlines = async () => {
    try {
      const data = await apiGet('/outline/outlines')
      setOutlines(data)
      if (data.length > 0 && !selectedOutline) {
        selectOutline(data[0].id)
      }
    } catch (e) {
      addToast('加载大纲失败: ' + (e.message || '未知错误'), 'error')
    }
  }

  const selectOutline = async (id) => {
    try {
      const data = await apiGet(`/outline/outlines/${id}`)
      setSelectedOutline(data)
      setNodes(data.nodes || [])
      setError('')
    } catch (e) {
      setError(e.message)
      addToast('加载大纲失败: ' + (e.message || '未知错误'), 'error')
    }
  }

  const generateOutline = async () => {
    if (!idea.trim()) return
    setLoading(true)
    setError('')
    try {
      const result = await apiPost('/outline/generate', { idea: idea.trim() })
      setSelectedOutline(result)
      setNodes(result.nodes || [])
      setIdea('')
      loadOutlines()
    } catch (e) {
      setError(e.message || 'Generation failed')
      addToast('生成大纲失败: ' + (e.message || '未知错误'), 'error')
    }
    setLoading(false)
  }

  const regenerateOutline = async () => {
    if (!selectedOutline) return
    if (!window.confirm('重新生成大纲将归档已写的章节。确定继续？')) return
    setLoading(true)
    try {
      const result = await apiPost(`/outline/outlines/${selectedOutline.id}/regenerate`, {})
      if (result.new_outline) {
        setSelectedOutline(result.new_outline)
        setNodes(result.new_outline.nodes || [])
      }
      loadOutlines()
    } catch (e) {
      setError(e.message)
      addToast('重新生成失败: ' + (e.message || '未知错误'), 'error')
    }
    setLoading(false)
  }

  const deleteOutline = async () => {
    if (!selectedOutline) return
    if (!window.confirm(`确定删除大纲"${selectedOutline.title}"？`)) return
    try {
      await apiDelete(`/outline/outlines/${selectedOutline.id}`)
      setSelectedOutline(null)
      setNodes([])
      loadOutlines()
    } catch (e) {
      setError(e.message)
      addToast('删除失败: ' + (e.message || '未知错误'), 'error')
    }
  }

  const startRename = () => {
    if (!selectedOutline) return
    setEditTitle(selectedOutline.title)
    setIsEditingTitle(true)
  }

  const saveRename = async () => {
    if (!selectedOutline || !editTitle.trim()) return
    try {
      await apiPut(`/outline/outlines/${selectedOutline.id}`, { title: editTitle.trim() })
      setSelectedOutline(prev => ({ ...prev, title: editTitle.trim() }))
      setOutlines(prev => prev.map(o => o.id === selectedOutline.id ? { ...o, title: editTitle.trim() } : o))
      setIsEditingTitle(false)
    } catch (e) {
      setError(e.message)
      addToast('重命名失败: ' + (e.message || '未知错误'), 'error')
    }
  }

  const cancelRename = () => {
    setIsEditingTitle(false)
    setEditTitle('')
  }

  const statusLabel = (status) => {
    const map = { pending: '待写', writing: '撰写中', done: '已完成' }
    return map[status] || status
  }
  const statusClass = (status) => `node-status status-${status}`

  const totalPages = Math.ceil(nodes.length / NODES_PER_PAGE) || 1
  const paginatedNodes = nodes.slice((currentPage - 1) * NODES_PER_PAGE, currentPage * NODES_PER_PAGE)

  const goToPage = (page) => {
    if (page >= 1 && page <= totalPages) {
      setCurrentPage(page)
    }
  }

  return (
    <div className="outline-page">
      <ApiKeyBanner />
      <h1 className="outline-page-title">大纲规划</h1>

      {/* Generation area */}
      <div className="outline-input-section">
        <textarea
          className="idea-input"
          value={idea}
          onChange={e => setIdea(e.target.value)}
          placeholder="描述你想接下来写的一章，或写下这一章要解决的问题..."
          rows={5}
        />
        {!idea.trim() && (
          <div className="input-hint">请输入这一章的想法后点击生成</div>
        )}
        <button
          className="btn-generate"
          onClick={generateOutline}
          disabled={!idea.trim() || loading}
        >
          {loading ? '生成中...' : '生成一章大纲'}
        </button>
      </div>

      {error && <div className="error-msg">{error}</div>}

      {/* Empty state when no outlines */}
      {outlines.length === 0 && !loading && (
        <div className="empty-state">
          <p>输入你的故事想法，AI 将帮你生成大纲</p>
        </div>
      )}

      {/* Outline selector (if multiple) */}
      {outlines.length > 1 && (
        <div className="outline-selector">
          <label>选择大纲：</label>
          <select value={selectedOutline?.id || ''} onChange={e => selectOutline(e.target.value)}>
            {outlines.map(o => <option key={o.id} value={o.id}>{o.title}</option>)}
          </select>
        </div>
      )}

      {/* Node list */}
      {selectedOutline && (
        <div className="outline-detail">
          <div className="outline-header">
            {isEditingTitle ? (
              <div className="outline-title-edit">
                <input
                  type="text"
                  className="title-input"
                  value={editTitle}
                  onChange={e => setEditTitle(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') saveRename()
                    if (e.key === 'Escape') cancelRename()
                  }}
                  autoFocus
                />
                <button className="btn-save" onClick={saveRename}>保存</button>
                <button className="btn-cancel" onClick={cancelRename}>取消</button>
              </div>
            ) : (
              <h2 className="outline-title" onClick={startRename} title="点击重命名">
                {selectedOutline.title}
              </h2>
            )}
            <div className="outline-actions">
              <button className="toolbar-btn" onClick={startRename} disabled={isEditingTitle}>重命名</button>
              <button className="toolbar-btn" onClick={regenerateOutline} disabled={loading}>重新生成</button>
              <button className="toolbar-btn toolbar-btn-danger" onClick={deleteOutline}>删除</button>
            </div>
          </div>

          {nodes.length === 0 ? (
            <div className="empty-nodes">暂无章节节点</div>
          ) : (
            <>
              <div className="node-list">
                {paginatedNodes.map((node, i) => {
                  const globalIndex = (currentPage - 1) * NODES_PER_PAGE + i
                  return (
                    <div
                      key={node.id || globalIndex}
                      className="node-item"
                      onClick={() => navigate(`/writing?node=${node.id}`)}
                    >
                      <span className="node-index">{globalIndex + 1}</span>
                      <div className="node-content">
                        <div className="node-title">{node.title}</div>
                        <div className="node-summary">{node.summary}</div>
                      </div>
                      <span className={statusClass(node.status || 'pending')}>
                        {statusLabel(node.status || 'pending')}
                      </span>
                    </div>
                  )
                })}
              </div>

              {totalPages > 1 && (
                <div className="pagination">
                  <button
                    className="btn-page"
                    onClick={() => goToPage(currentPage - 1)}
                    disabled={currentPage === 1}
                  >
                    上一页
                  </button>
                  <span className="page-info">{currentPage} / {totalPages}</span>
                  <button
                    className="btn-page"
                    onClick={() => goToPage(currentPage + 1)}
                    disabled={currentPage === totalPages}
                  >
                    下一页
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
