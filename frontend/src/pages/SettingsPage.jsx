import { useState, useEffect, useCallback, useRef } from 'react'
import { apiGet, apiPost, apiPut, apiDelete } from '../api'
import { useToast } from '../components/Toast'
import FileTree from '../components/settings/FileTree'
import MarkdownEditor from '../components/settings/MarkdownEditor'
import './SettingsPage.css'

const MIN_TREE_WIDTH = 200
const MAX_TREE_WIDTH = 520
const DEFAULT_TREE_WIDTH = 280

function getStoredTreeWidth() {
  const stored = Number(window.localStorage.getItem('settingsTreeWidth'))
  if (!Number.isFinite(stored)) return DEFAULT_TREE_WIDTH
  return Math.min(MAX_TREE_WIDTH, Math.max(MIN_TREE_WIDTH, stored))
}

export default function SettingsPage() {
  const { addToast } = useToast()
  const [categories, setCategories] = useState([])
  const [selectedCategory, setSelectedCategory] = useState(null)
  const [selectedFile, setSelectedFile] = useState(null)
  const [fileContent, setFileContent] = useState('')
  const [originalMtime, setOriginalMtime] = useState(null)
  const [isEditing, setIsEditing] = useState(false)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [dirty, setDirty] = useState(false)
  const [treeWidth, setTreeWidth] = useState(getStoredTreeWidth)
  const pageRef = useRef(null)
  const dragStartRef = useRef(null)

  const loadCategories = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await apiGet('/settings/categories')
      const catList = Array.isArray(data) ? data : (data.categories || [])
      if (catList.length > 0) {
        const cats = catList.map(cat => ({
          name: cat,
          files: []
        }))
        setCategories(cats)
        for (const cat of cats) {
          try {
            const filesData = await apiGet(`/settings/categories/${encodeURIComponent(cat.name)}/files`)
            const fileList = Array.isArray(filesData) ? filesData : (filesData.files || [])
            if (fileList.length > 0) {
              setCategories(prev => prev.map(c =>
                c.name === cat.name
                  ? { ...c, files: fileList }
                  : c
              ))
            }
          } catch (e) {
            console.warn(`Failed to load files for ${cat.name}:`, e)
          }
        }
      }
    } catch (e) {
      setError('加载分类失败: ' + e.message)
      addToast('加载分类失败: ' + (e.message || '未知错误'), 'error')
    } finally {
      setLoading(false)
    }
  }, [addToast])

  useEffect(() => {
    loadCategories()
  }, [loadCategories])

  const handleSave = useCallback(async () => {
    if (!selectedCategory || !selectedFile) return false
    setSaving(true)
    setError(null)
    try {
      if (originalMtime) {
        const currentData = await apiGet(`/settings/categories/${encodeURIComponent(selectedCategory)}/files/${encodeURIComponent(selectedFile.filename)}`)
        if (currentData && currentData.modified && currentData.modified !== originalMtime) {
          const proceed = window.confirm('文件已被外部修改，是否覆盖保存？')
          if (!proceed) {
            setSaving(false)
            return false
          }
        }
      }
      const saved = await apiPut(`/settings/categories/${encodeURIComponent(selectedCategory)}/files/${encodeURIComponent(selectedFile.filename)}`, {
        content: fileContent
      })
      setOriginalMtime(saved.modified || null)
      setDirty(false)
      addToast('保存成功！', 'success')
      return true
    } catch (e) {
      setError('保存失败: ' + e.message)
      addToast('保存失败: ' + (e.message || '未知错误'), 'error')
      return false
    } finally {
      setSaving(false)
    }
  }, [selectedCategory, selectedFile, originalMtime, fileContent, addToast])

  const confirmUnsavedChanges = useCallback(async () => {
    if (!dirty) return true
    const shouldSave = window.confirm('当前设定文件有未保存修改。点击“确定”保存后继续；点击“取消”留在当前文件。')
    if (!shouldSave) return false
    return await handleSave()
  }, [dirty, handleSave])

  const handleContentChange = useCallback((nextContent) => {
    setFileContent(nextContent)
    setDirty(true)
  }, [])

  const handleSelectFile = useCallback(async (category, filename) => {
    const canLeave = await confirmUnsavedChanges()
    if (!canLeave) return
    setSelectedCategory(category)
    setSelectedFile({ category, filename })
    setIsEditing(true)
    setError(null)
    try {
      const data = await apiGet(`/settings/categories/${encodeURIComponent(category)}/files/${encodeURIComponent(filename)}`)
      if (data) {
        setFileContent(data.content || '')
        setOriginalMtime(data.modified || null)
        setDirty(false)
      }
    } catch (e) {
      setError('加载文件失败: ' + e.message)
      setIsEditing(false)
      addToast('加载文件失败: ' + (e.message || '未知错误'), 'error')
    }
  }, [addToast, confirmUnsavedChanges])

  useEffect(() => {
    if (!dirty) return
    const handleBeforeUnload = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [dirty])

  const handleNewCategory = async () => {
    const canLeave = await confirmUnsavedChanges()
    if (!canLeave) return
    const name = window.prompt('请输入新分类名称：')
    if (!name || !name.trim()) return
    setError(null)
    try {
      await apiPost('/settings/categories', { name: name.trim() })
      await loadCategories()
    } catch (e) {
      setError('创建分类失败: ' + e.message)
      addToast('创建分类失败: ' + (e.message || '未知错误'), 'error')
    }
  }

  const handleNewFile = async () => {
    const canLeave = await confirmUnsavedChanges()
    if (!canLeave) return
    const category = selectedCategory || window.prompt('请输入分类名称：')
    if (!category) return
    const rawName = window.prompt('请输入新文件名：')
    if (!rawName || !rawName.trim()) return
    let filename = rawName.trim()
    if (!filename.endsWith('.md')) {
      filename += '.md'
    }
    setError(null)
    try {
      await apiPost(`/settings/categories/${encodeURIComponent(category)}/files`, {
        filename,
        content: ''
      })
      await loadCategories()
      if (selectedCategory === category) {
        handleSelectFile(category, filename)
      }
    } catch (e) {
      setError('创建文件失败: ' + e.message)
      addToast('创建文件失败: ' + (e.message || '未知错误'), 'error')
    }
  }

  const handleDeleteFile = async () => {
    if (!selectedCategory || !selectedFile) {
      addToast('请先选择要删除的文件', 'warning')
      return
    }
    const canLeave = await confirmUnsavedChanges()
    if (!canLeave) return
    const confirm = window.confirm(`确定要删除文件 "${selectedFile.filename}" 吗？此操作不可撤销。`)
    if (!confirm) return
    setError(null)
    try {
      await apiDelete(`/settings/categories/${encodeURIComponent(selectedCategory)}/files/${encodeURIComponent(selectedFile.filename)}`)
      setSelectedFile(null)
      setSelectedCategory(null)
      setFileContent('')
      setIsEditing(false)
      await loadCategories()
    } catch (e) {
      setError('删除文件失败: ' + e.message)
      addToast('删除文件失败: ' + (e.message || '未知错误'), 'error')
    }
  }

  const handleSplitterPointerDown = useCallback((event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    dragStartRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: treeWidth,
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Some synthetic/test pointer events do not create an active pointer.
    }
    event.currentTarget.classList.add('dragging')
    document.body.classList.add('pane-resizing')
  }, [treeWidth])

  const handleSplitterPointerMove = useCallback((event) => {
    const drag = dragStartRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const pageWidth = pageRef.current?.getBoundingClientRect().width || window.innerWidth
    const maxWidth = Math.min(MAX_TREE_WIDTH, Math.max(MIN_TREE_WIDTH, pageWidth - 360))
    const nextWidth = Math.min(maxWidth, Math.max(MIN_TREE_WIDTH, drag.startWidth + event.clientX - drag.startX))
    setTreeWidth(nextWidth)
  }, [])

  const finishSplitterDrag = useCallback((event) => {
    const drag = dragStartRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragStartRef.current = null
    event.currentTarget.classList.remove('dragging')
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    document.body.classList.remove('pane-resizing')
    window.localStorage.setItem('settingsTreeWidth', String(Math.round(treeWidth)))
  }, [treeWidth])

  return (
    <div className="settings-page" ref={pageRef}>
      <div className="file-tree-panel" style={{ '--settings-tree-width': `${treeWidth}px` }}>
        <FileTree
          categories={categories}
          onSelectFile={handleSelectFile}
          selectedFile={selectedFile}
          onRefresh={loadCategories}
        />
      </div>
      <div
        className="settings-splitter"
        role="separator"
        aria-orientation="vertical"
        aria-label="调整文件列表宽度"
        aria-valuemin={MIN_TREE_WIDTH}
        aria-valuemax={MAX_TREE_WIDTH}
        aria-valuenow={Math.round(treeWidth)}
        tabIndex={0}
        onPointerDown={handleSplitterPointerDown}
        onPointerMove={handleSplitterPointerMove}
        onPointerUp={finishSplitterDrag}
        onPointerCancel={finishSplitterDrag}
        onDoubleClick={() => {
          setTreeWidth(DEFAULT_TREE_WIDTH)
          window.localStorage.setItem('settingsTreeWidth', String(DEFAULT_TREE_WIDTH))
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return
          event.preventDefault()
          const step = event.shiftKey ? 40 : 16
          let nextWidth = treeWidth
          if (event.key === 'ArrowLeft') nextWidth = Math.max(MIN_TREE_WIDTH, treeWidth - step)
          if (event.key === 'ArrowRight') nextWidth = Math.min(MAX_TREE_WIDTH, treeWidth + step)
          if (event.key === 'Home') nextWidth = MIN_TREE_WIDTH
          if (event.key === 'End') nextWidth = MAX_TREE_WIDTH
          setTreeWidth(nextWidth)
          window.localStorage.setItem('settingsTreeWidth', String(Math.round(nextWidth)))
        }}
      />
      <div className="editor-panel">
        <div className="editor-toolbar">
          <div className="editor-toolbar-left">
            <button className="toolbar-btn" onClick={handleNewCategory} title="新建分类">
              + 分类
            </button>
            <button className="toolbar-btn" onClick={handleNewFile} title="新建文件">
              + 文件
            </button>
            <button
              className="toolbar-btn toolbar-btn-primary"
              onClick={handleSave}
              disabled={!isEditing || saving || !dirty}
              title={dirty ? '保存' : '没有未保存修改'}
            >
              {saving ? '保存中...' : dirty ? '保存 *' : '已保存'}
            </button>
            <button
              className="toolbar-btn toolbar-btn-danger"
              onClick={handleDeleteFile}
              disabled={!selectedFile}
              title="删除"
            >
              🗑 删除
            </button>
          </div>
          <div className="editor-toolbar-right">
            {selectedFile && (
              <span className="toolbar-filename">
                {selectedFile.category} / {selectedFile.filename}
              </span>
            )}
            {loading && <span className="toolbar-status">加载中...</span>}
          </div>
        </div>
        {error && (
          <div className="editor-error">
            {error}
          </div>
        )}
        <div className="editor-main">
          {categories.length === 0 && !loading && (
            <div className="empty-state">
              <p>还没有设定文件，点击新建分类开始</p>
            </div>
          )}
          <MarkdownEditor
            content={fileContent}
            onChange={handleContentChange}
            readOnly={!isEditing}
          />
        </div>
      </div>
    </div>
  )
}
