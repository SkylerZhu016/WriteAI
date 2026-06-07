import { useState, useRef, useCallback, useEffect } from 'react'
import { Crepe } from '@milkdown/crepe'
import { Milkdown, MilkdownProvider, useEditor } from '@milkdown/react'
import '@milkdown/crepe/theme/common/style.css'
import '@milkdown/crepe/theme/frame.css'
import { apiPost } from '../../api'
import { useToast } from '../Toast'

function unwrapOuterMarkdownFence(text) {
  const value = String(text || '').trim()
  const match = value.match(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i)
  return match ? match[1].trim() : value
}

function MilkdownEditorInner({ content, onChange, readOnly }) {
  const crepeRef = useRef(null)
  const contentRef = useRef(content)
  const isInternalUpdate = useRef(false)

  contentRef.current = content

  const { get } = useEditor((root) => {
    const crepe = new Crepe({
      root,
      defaultValue: contentRef.current || '',
      features: {
        [Crepe.Feature.Toolbar]: !readOnly,
        [Crepe.Feature.LinkTooltip]: true,
        [Crepe.Feature.ListItem]: true,
        [Crepe.Feature.BlockEdit]: !readOnly,
        [Crepe.Feature.Placeholder]: !readOnly,
        [Crepe.Feature.CodeBlock]: true,
        [Crepe.Feature.Table]: true,
        [Crepe.Feature.ImageBlock]: true,
      },
      featureConfigs: {
        [Crepe.Feature.Placeholder]: {
          text: readOnly ? '' : '在此输入 Markdown 内容...',
          mode: 'doc',
        },
      },
    })

    crepe.on((listener) => {
      listener.markdownUpdated((_ctx, markdown, prevMarkdown) => {
        if (markdown !== prevMarkdown) {
          isInternalUpdate.current = true
          onChange(markdown)
        }
      })
    })

    crepeRef.current = crepe
    return crepe
  }, [readOnly])

  // Sync external content changes into the editor
  useEffect(() => {
    if (isInternalUpdate.current) {
      isInternalUpdate.current = false
      return
    }
    const crepe = crepeRef.current
    if (crepe && content !== undefined) {
      try {
        const currentMd = crepe.getMarkdown()
        if (currentMd !== content) {
          crepe.setMarkdown(content || '')
        }
      } catch {
        // Editor might not be ready yet
      }
    }
  }, [content])

  // Sync readonly state
  useEffect(() => {
    const crepe = crepeRef.current
    if (crepe) {
      try {
        crepe.setReadonly(!!readOnly)
      } catch {
        // Editor might not be ready yet
      }
    }
  }, [readOnly])

  return <Milkdown />
}

export default function MarkdownEditor({ content, onChange, readOnly }) {
  const { addToast } = useToast()
  const [loading, setLoading] = useState(false)
  const [diffData, setDiffData] = useState(null)
  const [showGenerateInput, setShowGenerateInput] = useState(false)
  const [generatePrompt, setGeneratePrompt] = useState('')

  const handleAcceptOptimize = useCallback(() => {
    if (!diffData) return
    // For WYSIWYG editor, we replace the full content with the optimized version
    // Since we can't easily track selection ranges in ProseMirror from outside,
    // we apply the optimization by replacing the original text in the full content
    const currentContent = content || ''
    const newContent = currentContent.replace(diffData.original, diffData.optimized)
    onChange(newContent)
    setDiffData(null)
  }, [diffData, content, onChange])

  const handleCancelOptimize = useCallback(() => {
    setDiffData(null)
  }, [])

  const handleSubmitGenerate = useCallback(async () => {
    if (!generatePrompt.trim()) return
    setLoading(true)
    try {
      const result = await apiPost('/ai/generate', {
        prompt: generatePrompt,
        context: content || ''
      })
      const generated = unwrapOuterMarkdownFence(result.generated)
      const separator = content?.trim() ? '\n\n' : ''
      const newContent = (content || '') + separator + generated
      onChange(newContent)
      setShowGenerateInput(false)
      setGeneratePrompt('')
    } catch (err) {
      addToast('AI 生成失败: ' + err.message, 'error')
    } finally {
      setLoading(false)
    }
  }, [generatePrompt, content, onChange, addToast])

  const handleCancelGenerate = useCallback(() => {
    setShowGenerateInput(false)
    setGeneratePrompt('')
  }, [])

  return (
    <div className="markdown-editor">
      <div className="editor-content milkdown-wrap">
        <MilkdownProvider>
          <MilkdownEditorInner
            content={content}
            onChange={onChange}
            readOnly={readOnly}
          />
        </MilkdownProvider>
      </div>

      {!readOnly && (
        <div className="editor-ai-bar">
          <button
            className="toolbar-btn"
            onClick={() => setShowGenerateInput(true)}
            title="AI 帮写"
          >
            ✍️ AI 帮写
          </button>
        </div>
      )}

      {loading && (
        <div className="ai-loading-overlay">
          <div className="ai-loading-spinner" />
          <span className="ai-loading-text">AI 处理中...</span>
        </div>
      )}

      {diffData && (
        <div className="diff-overlay">
          <div className="diff-panel">
            <h3 className="diff-title">AI 优化建议</h3>
            <div className="diff-body">
              <div className="diff-section">
                <div className="diff-section-label">原文</div>
                <div className="diff-original">{diffData.original}</div>
              </div>
              <div className="diff-section">
                <div className="diff-section-label">优化后</div>
                <div className="diff-optimized">{diffData.optimized}</div>
              </div>
            </div>
            <div className="diff-actions">
              <button className="toolbar-btn toolbar-btn-primary" onClick={handleAcceptOptimize}>
                接受
              </button>
              <button className="toolbar-btn" onClick={handleCancelOptimize}>
                取消
              </button>
            </div>
          </div>
        </div>
      )}

      {showGenerateInput && (
        <div className="diff-overlay">
          <div className="diff-panel generate-panel">
            <h3 className="diff-title">AI 帮写</h3>
            <div className="generate-body">
              <label className="generate-label">请输入指令：</label>
              <textarea
                className="generate-input"
                value={generatePrompt}
                onChange={(e) => setGeneratePrompt(e.target.value)}
                placeholder="例如：帮我写一段关于主角出场的描写..."
                rows={4}
              />
            </div>
            <div className="diff-actions">
              <button className="toolbar-btn toolbar-btn-primary" onClick={handleSubmitGenerate} disabled={!generatePrompt.trim()}>
                生成
              </button>
              <button className="toolbar-btn" onClick={handleCancelGenerate}>
                取消
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
