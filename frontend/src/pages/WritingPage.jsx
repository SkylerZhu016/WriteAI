import { useState, useEffect, useRef, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { apiGet, apiPost, apiPut, apiDelete, apiUpload } from '../api'
import { useToast } from '../components/Toast'
import ApiKeyBanner from '../components/ApiKeyBanner'
import './WritingPage.css'

const MIN_EDITOR_HEIGHT = 320
const MAX_EDITOR_HEIGHT = 900
const DEFAULT_EDITOR_HEIGHT = 560

function getStoredEditorHeight() {
  const stored = Number(window.localStorage.getItem('writingEditorHeight'))
  if (!Number.isFinite(stored)) return DEFAULT_EDITOR_HEIGHT
  return Math.min(MAX_EDITOR_HEIGHT, Math.max(MIN_EDITOR_HEIGHT, stored))
}

export default function WritingPage() {
  const navigate = useNavigate()
  const { addToast } = useToast()
  const [searchParams] = useSearchParams()
  const nodeId = searchParams.get('node')

  const [nodes, setNodes] = useState([])        // all outline nodes
  const [currentNodeIndex, setCurrentNodeIndex] = useState(-1)
  const [chapter, setChapter] = useState(null)   // chapter content
  const [content, setContent] = useState('')      // textarea content
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [wordCount, setWordCount] = useState(0)
  const [styleProfile, setStyleProfile] = useState(null)
  const [showContext, setShowContext] = useState(false)
  const [contextChapters, setContextChapters] = useState([])
  const [referenceTexts, setReferenceTexts] = useState([])
  const [importingReference, setImportingReference] = useState(false)
  const [outlineId, setOutlineId] = useState(null)
  const [dirty, setDirty] = useState(false)
  const [editorHeight, setEditorHeight] = useState(getStoredEditorHeight)
  const resizeStartRef = useRef(null)

  // Load outline nodes and find current node
  useEffect(() => {
    loadData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeId])

  const loadData = async () => {
    try {
      // Get all outlines, find the one containing this node
      const outlines = await apiGet('/outline/outlines')
      let foundOutlineId = null
      let foundNodes = []
      let foundIndex = -1

      for (const outline of outlines) {
        const detail = await apiGet(`/outline/outlines/${outline.id}`)
        const idx = detail.nodes.findIndex(n => n.id === nodeId)
        if (idx !== -1) {
          foundNodes = detail.nodes
          foundIndex = idx
          foundOutlineId = outline.id
          break
        }
      }

      setNodes(foundNodes)
      setCurrentNodeIndex(foundIndex)
      setOutlineId(foundOutlineId)

      // Load chapter if exists
      if (nodeId) {
        try {
          const ch = await apiGet(`/writing/chapters/${nodeId}`)
          setChapter(ch)
          setContent(ch.content || '')
          setWordCount(ch.word_count || 0)
        } catch (e) {
          setChapter(null)
          setContent('')
          setWordCount(0)
        }
      } else {
        setChapter(null)
        setContent('')
        setWordCount(0)
      }

      // Load style profile
      try {
        const profiles = await apiGet('/style/profile')
        if (profiles.length > 0) setStyleProfile(profiles[0])
        else setStyleProfile(null)
      } catch (e) {
        setStyleProfile(null)
      }

      // Load context chapters (previous chapters in same outline)
      if (foundOutlineId) {
        try {
          const allChapters = await apiGet('/writing/chapters')
          const filtered = allChapters.filter(c => c.outline_id === foundOutlineId)
          setContextChapters(filtered)
        } catch (e) {
          setContextChapters([])
        }
      } else {
        setContextChapters([])
      }
      try {
        const refs = await apiGet('/writing/references')
        setReferenceTexts(refs.references || [])
      } catch (e) {
        setReferenceTexts([])
      }
    } catch (e) {
      addToast('加载数据失败: ' + (e.message || '未知错误'), 'error')
    }
    setDirty(false)
  }

  // Word count
  useEffect(() => {
    const chinese = (content.match(/[\u4e00-\u9fff]/g) || []).length
    const english = (content.match(/[a-zA-Z]+/g) || []).length
    setWordCount(chinese + english)
  }, [content])

  const currentNode = nodes[currentNodeIndex] || null

  const generateChapter = async () => {
    if (!currentNode) return
    setLoading(true)
    try {
      const result = await apiPost('/writing/generate', { outline_node_id: currentNode.id })
      setContent(result.content)
      setChapter(result)
      setDirty(false)
    } catch (e) {
      addToast('生成失败: ' + (e.message || '未知错误'), 'error')
    }
    setLoading(false)
  }

  const saveChapter = async () => {
    if (!currentNode) return
    setSaving(true)
    try {
      await apiPut(`/writing/chapters/${currentNode.id}`, { content })
      setDirty(false)
    } catch (e) {
      addToast('保存失败: ' + (e.message || '未知错误'), 'error')
    }
    setSaving(false)
  }

  const loadReferenceTexts = async () => {
    try {
      const refs = await apiGet('/writing/references')
      setReferenceTexts(refs.references || [])
    } catch (e) {
      setReferenceTexts([])
    }
  }

  const handleReferenceImport = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.name.endsWith('.txt') && !file.name.endsWith('.md')) {
      addToast('只支持导入 .txt 或 .md 正文文件', 'error')
      return
    }
    setImportingReference(true)
    try {
      const formData = new FormData()
      formData.append('file', file)
      await apiUpload('/writing/references', formData)
      await loadReferenceTexts()
      addToast('参考正文已导入', 'success')
    } catch (e) {
      addToast('导入参考正文失败: ' + (e.message || '未知错误'), 'error')
    } finally {
      setImportingReference(false)
    }
  }

  const handleDeleteReference = async (filename) => {
    if (!window.confirm(`确定删除参考正文 "${filename}" 吗？`)) return
    try {
      await apiDelete(`/writing/references/${encodeURIComponent(filename)}`)
      await loadReferenceTexts()
      addToast('参考正文已删除', 'success')
    } catch (e) {
      addToast('删除参考正文失败: ' + (e.message || '未知错误'), 'error')
    }
  }

  const switchChapter = async (newIndex) => {
    if (dirty) await saveChapter()
    const newNode = nodes[newIndex]
    if (newNode) navigate(`/writing?node=${newNode.id}`)
  }

  const handleEditorResizeStart = useCallback((event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    resizeStartRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: editorHeight,
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Some synthetic/test pointer events do not create an active pointer.
    }
    event.currentTarget.classList.add('dragging')
    document.body.classList.add('editor-resizing')
  }, [editorHeight])

  const handleEditorResizeMove = useCallback((event) => {
    const drag = resizeStartRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const viewportMax = Math.max(MIN_EDITOR_HEIGHT, Math.min(MAX_EDITOR_HEIGHT, window.innerHeight - 260))
    const nextHeight = Math.min(viewportMax, Math.max(MIN_EDITOR_HEIGHT, drag.startHeight + event.clientY - drag.startY))
    setEditorHeight(nextHeight)
  }, [])

  const finishEditorResize = useCallback((event) => {
    const drag = resizeStartRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    resizeStartRef.current = null
    event.currentTarget.classList.remove('dragging')
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    document.body.classList.remove('editor-resizing')
    window.localStorage.setItem('writingEditorHeight', String(Math.round(editorHeight)))
  }, [editorHeight])

  return (
    <div className="writing-page">
      <ApiKeyBanner />
      <h1 className="writing-page-title">正文创作</h1>

      {/* Navigation bar */}
      <div className="chapter-nav">
        <button
          className="nav-btn"
          onClick={() => switchChapter(currentNodeIndex - 1)}
          disabled={currentNodeIndex <= 0}
        >
          ← 上一章
        </button>
        <select
          className="chapter-select"
          value={nodeId || ''}
          onChange={e => {
            if (e.target.value) {
              if (dirty) {
                saveChapter().then(() => {
                  navigate(`/writing?node=${e.target.value}`)
                })
              } else {
                navigate(`/writing?node=${e.target.value}`)
              }
            }
          }}
        >
          <option value="">选择章节...</option>
          {nodes.map((n, i) => (
            <option key={n.id} value={n.id}>
              第{i + 1}章: {n.title}
            </option>
          ))}
        </select>
        <button
          className="nav-btn"
          onClick={() => switchChapter(currentNodeIndex + 1)}
          disabled={currentNodeIndex >= nodes.length - 1}
        >
          下一章 →
        </button>
      </div>

      {/* Chapter info */}
      {currentNode && (
        <div className="chapter-info">
          <h2 className="chapter-title">第{currentNodeIndex + 1}章: {currentNode.title}</h2>
          <p className="chapter-summary">{currentNode.summary}</p>
          {styleProfile ? (
            <div className="style-badge">当前文风: {styleProfile.name}</div>
          ) : (
            <div className="style-badge muted">未设置文风，可在文风学习模块中创建</div>
          )}
        </div>
      )}

      {/* Context panel (collapsible) */}
      <div className="context-panel">
        <button className="context-toggle" onClick={() => setShowContext(!showContext)}>
          {showContext ? '▼' : '▶'} 参考前文
        </button>
        {showContext && (
          <div className="context-content">
            {contextChapters.length === 0 && (
              <p className="muted">暂无前文章节</p>
            )}
            {contextChapters.map(c => (
              <div key={c.id} className="context-item">
                <strong className="context-item-title">{c.node_title || c.title || '无标题'}</strong>
                <p className="context-item-preview">{(c.content || '').substring(0, 200)}...</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Imported reference prose */}
      <div className="reference-panel">
        <div className="reference-header">
          <div>
            <strong>导入参考正文</strong>
            <p className="reference-hint">复制 .txt/.md 到当前项目，用作 AI 生成时的语气、连续性和事实参考。</p>
          </div>
          <label className={`btn-secondary reference-import ${importingReference ? 'disabled' : ''}`}>
            {importingReference ? '导入中...' : '导入正文'}
            <input
              type="file"
              accept=".txt,.md,text/plain,text/markdown"
              onChange={handleReferenceImport}
              disabled={importingReference}
            />
          </label>
        </div>
        {referenceTexts.length === 0 ? (
          <p className="muted reference-empty">暂无导入参考正文</p>
        ) : (
          <div className="reference-list">
            {referenceTexts.map(ref => (
              <div key={ref.filename} className="reference-item">
                <div className="reference-meta">
                  <strong>{ref.filename}</strong>
                  <span>{ref.word_count} 字 · {Math.round(ref.size / 1024)} KB</span>
                  <p>{ref.preview}</p>
                </div>
                <button className="btn-secondary reference-delete" onClick={() => handleDeleteReference(ref.filename)}>
                  删除
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Empty state when no node selected */}
      {!currentNode && (
        <div className="empty-state">
          <p>从大纲页面选择一个章节开始写作</p>
        </div>
      )}

      {/* Editor */}
      <div className="writing-editor-shell" style={{ '--writing-editor-height': `${editorHeight}px` }}>
        <textarea
          className="writing-textarea"
          value={content}
          onChange={e => { setContent(e.target.value); setDirty(true) }}
          placeholder={currentNode ? "点击 'AI 生成' 或直接开始写作..." : "请从大纲页面选择一个章节"}
          disabled={!currentNode}
        />
        <div
          className="writing-resize-handle"
          role="separator"
          aria-orientation="horizontal"
          aria-label="调整正文编辑区高度"
          aria-valuemin={MIN_EDITOR_HEIGHT}
          aria-valuemax={MAX_EDITOR_HEIGHT}
          aria-valuenow={Math.round(editorHeight)}
          tabIndex={0}
          onPointerDown={handleEditorResizeStart}
          onPointerMove={handleEditorResizeMove}
          onPointerUp={finishEditorResize}
          onPointerCancel={finishEditorResize}
          onDoubleClick={() => {
            setEditorHeight(DEFAULT_EDITOR_HEIGHT)
            window.localStorage.setItem('writingEditorHeight', String(DEFAULT_EDITOR_HEIGHT))
          }}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown' && event.key !== 'Home' && event.key !== 'End') return
            event.preventDefault()
            const step = event.shiftKey ? 60 : 24
            let nextHeight = editorHeight
            if (event.key === 'ArrowUp') nextHeight = Math.max(MIN_EDITOR_HEIGHT, editorHeight - step)
            if (event.key === 'ArrowDown') nextHeight = Math.min(MAX_EDITOR_HEIGHT, editorHeight + step)
            if (event.key === 'Home') nextHeight = MIN_EDITOR_HEIGHT
            if (event.key === 'End') nextHeight = MAX_EDITOR_HEIGHT
            setEditorHeight(nextHeight)
            window.localStorage.setItem('writingEditorHeight', String(Math.round(nextHeight)))
          }}
        />
      </div>

      {/* Bottom bar */}
      <div className="writing-footer">
        <span className="word-count">字数: {wordCount}</span>
        <div className="writing-actions">
          <button onClick={() => navigate('/outline')} className="btn-secondary">
            返回大纲
          </button>
          <button
            onClick={generateChapter}
            disabled={loading || !currentNode}
            className="btn-primary"
          >
            {loading ? 'AI 生成中...' : 'AI 生成'}
          </button>
          <button
            onClick={saveChapter}
            disabled={saving || !dirty}
            className="btn-primary"
          >
            {saving ? '保存中...' : '保存'}
          </button>
        </div>
      </div>
    </div>
  )
}
