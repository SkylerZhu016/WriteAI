import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { apiGet, apiPost } from '../api'
import { useToast } from './Toast'
import './SettingsModal.css'

const FALLBACK_DIMENSIONS = [
  { id: 'grammar', name: '语法检查' },
  { id: 'pacing', name: '节奏分析' },
  { id: 'consistency', name: '一致性' },
  { id: 'dialogue', name: '对话质量' },
  { id: 'show_dont_tell', name: '叙事手法' },
  { id: 'repetition', name: '重复检测' },
  { id: 'logic', name: '逻辑连贯' },
  { id: 'emotion', name: '情感表达' },
]

export default function SettingsModal({ isOpen, onClose }) {
  const { addToast } = useToast()
  const [activeTab, setActiveTab] = useState('model')
  const [apiKey, setApiKey] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [defaultModel, setDefaultModel] = useState('gpt-4o')
  const [fallbackModel, setFallbackModel] = useState('')
  const [maskedKey, setMaskedKey] = useState('')
  const [dimensions, setDimensions] = useState({})
  const [dimensionList, setDimensionList] = useState(FALLBACK_DIMENSIONS)
  const [saving, setSaving] = useState(false)
  const [models, setModels] = useState([])
  const [fetchingModels, setFetchingModels] = useState(false)
  
  useEffect(() => {
    if (!isOpen) return
    loadConfig()
    loadDimensions()
  }, [isOpen])
  
  const loadConfig = async () => {
    try {
      const keyResp = await apiGet('/config/apikey')
      if (keyResp.key) setMaskedKey(keyResp.key)
      const modelResp = await apiGet('/config/model')
      if (modelResp.default) setDefaultModel(modelResp.default)
      if (modelResp.fallback) setFallbackModel(modelResp.fallback || '')
      setBaseUrl(modelResp.base_url || '')
    } catch (e) { /* ignore */ }
  }
  
  const loadDimensions = async () => {
    try {
      const resp = await apiGet('/review/dimensions')
      if (resp && resp.dimensions) {
        const dimState = {}
        setDimensionList(resp.dimensions)
        resp.dimensions.forEach(d => dimState[d.id] = d.enabled !== false)
        setDimensions(dimState)
      }
    } catch (e) {
      const dimState = {}
      FALLBACK_DIMENSIONS.forEach(d => dimState[d.id] = true)
      setDimensions(dimState)
    }
  }

  const fetchModels = async () => {
    setFetchingModels(true)
    try {
      const data = await apiGet('/config/models')
      const modelList = Array.isArray(data) ? data : (data.models || [])
      setModels(modelList)
    } catch (e) {
      console.warn('Failed to fetch models:', e)
      setModels([])
    } finally {
      setFetchingModels(false)
    }
  }
  
  const saveModelConfig = async () => {
    setSaving(true)
    try {
      if (apiKey.trim()) {
        await apiPost('/config/apikey', { key: apiKey.trim() })
        setApiKey('')
        setMaskedKey('***')
      }
      await apiPost('/config/model', {
        default: defaultModel,
        fallback: fallbackModel,
        base_url: baseUrl
      })
      addToast('设置已保存！', 'success')
    } catch (e) {
      addToast('保存失败: ' + e.message, 'error')
    }
    setSaving(false)
  }
  
  const saveDimensions = async () => {
    setSaving(true)
    try {
      await apiPost('/review/dimensions', { enabled: dimensions })
      addToast('维度设置已保存！', 'success')
    } catch (e) {
      addToast('保存失败: ' + e.message, 'error')
    }
    setSaving(false)
  }

  const renderModelSelect = (value, onChange, placeholder) => {
    const modelOptions = value && !models.includes(value) ? [value, ...models] : models
    if (modelOptions.length > 0) {
      return (
        <select value={value} onChange={e => onChange(e.target.value)} className="model-select">
          <option value="">选择模型...</option>
          {modelOptions.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
      )
    }
    return (
      <input type="text" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} />
    )
  }
  
  if (!isOpen) return null
  
  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2>设置</h2>
          <button className="modal-close" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        
        <div className="modal-tabs">
          <button className={activeTab==='model'?'tab-active':''} onClick={()=>setActiveTab('model')}>模型配置</button>
          <button className={activeTab==='dimensions'?'tab-active':''} onClick={()=>setActiveTab('dimensions')}>审核维度</button>
          <button className={activeTab==='about'?'tab-active':''} onClick={()=>setActiveTab('about')}>关于</button>
        </div>
        
        <div className="modal-body">
          {activeTab === 'model' && (
            <div className="settings-form">
              <label>API Base URL</label>
              <input type="text" value={baseUrl} onChange={e=>setBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1" />
              
              <label>API Key {maskedKey && <span className="masked-hint">(当前: {maskedKey})</span>}</label>
              <input type="password" value={apiKey} onChange={e=>setApiKey(e.target.value)} placeholder="sk-..." />
              
              <div className="model-field-header">
                <label>默认模型</label>
                <button 
                  className="btn-refresh-models" 
                  onClick={fetchModels} 
                  disabled={fetchingModels}
                  title="刷新模型列表"
                >
                  {fetchingModels ? '刷新中...' : '刷新模型列表'}
                </button>
              </div>
              {renderModelSelect(defaultModel, setDefaultModel, 'gpt-4o')}
              
              <label>备用模型 (可选)</label>
              {renderModelSelect(fallbackModel, setFallbackModel, 'gpt-4o-mini')}
              
              <button className="btn-save" onClick={saveModelConfig} disabled={saving}>
                {saving ? '保存中...' : '保存配置'}
              </button>
            </div>
          )}
          
          {activeTab === 'dimensions' && (
            <div className="settings-form">
              <p className="dim-hint">选择在审核中使用的维度：</p>
              {dimensionList.map(dim => (
                <label key={dim.id} className="toggle-row">
                  <span>{dim.name}</span>
                  <input type="checkbox" 
                    checked={dimensions[dim.id] !== false}
                    onChange={e => setDimensions({...dimensions, [dim.id]: e.target.checked})} />
                </label>
              ))}
              <button className="btn-save" onClick={saveDimensions} disabled={saving}>
                {saving ? '保存中...' : '保存维度设置'}
              </button>
            </div>
          )}
          
          {activeTab === 'about' && (
            <div className="about-section">
              <h3>WriteAI</h3>
              <p>版本: 1.0.0</p>
              <p>一个本地 AI 小说写作助手，提供设定管理、文风学习、大纲生成、正文撰写和多维度审核功能。</p>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}
