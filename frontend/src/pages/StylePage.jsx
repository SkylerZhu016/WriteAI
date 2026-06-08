import { useState, useEffect, useCallback } from 'react'
import { apiPost, apiGet } from '../api'
import { useToast } from '../components/Toast'
import ApiKeyBanner from '../components/ApiKeyBanner'
import { Bar } from 'react-chartjs-2'
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend } from 'chart.js'
import './StylePage.css'

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend)

function buildSentenceHistogram(sentenceLengths) {
  const buckets = {}
  sentenceLengths.forEach((len) => {
    const bucket = Math.floor(len / 10) * 10
    const label = `${bucket}-${bucket + 9}`
    buckets[label] = (buckets[label] || 0) + 1
  })
  const labels = Object.keys(buckets).sort((a, b) => {
    const startA = parseInt(a.split('-')[0])
    const startB = parseInt(b.split('-')[0])
    return startA - startB
  })
  const data = labels.map((l) => buckets[l])
  return { labels, data }
}

export default function StylePage() {
  const { addToast } = useToast()
  const [text, setText] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [stats, setStats] = useState(null)
  const [llmAnalysis, setLlmAnalysis] = useState(null)
  const [error, setError] = useState(null)
  const [profiles, setProfiles] = useState([])
  const [selectedProfile, setSelectedProfile] = useState(null)
  const [dragActive, setDragActive] = useState(false)

  const loadProfiles = useCallback(async () => {
    try {
      const data = await apiGet('/style/profile')
      setProfiles(data)
      if (data.length > 0 && !selectedProfile) {
        const latest = data[0]
        setSelectedProfile(latest)
        setStats(latest.stats)
        setLlmAnalysis(latest.llm_analysis)
      }
    } catch (e) {
      // Silently ignore profile loading errors
    }
  }, [selectedProfile])

  useEffect(() => {
    loadProfiles()
  }, [loadProfiles])

  const handleAnalyze = async () => {
    if (!text.trim() || text.trim().length < 100) {
      setError('文本太短，至少需要 100 个字符')
      return
    }
    setIsLoading(true)
    setError(null)
    try {
      const statsRes = await apiPost('/style/analyze', { text })
      setStats(statsRes)
      const learnRes = await apiPost('/style/learn', { text })
      setStats(learnRes.stats)
      setLlmAnalysis(learnRes.llm_analysis)
      await loadProfiles()
    } catch (e) {
      setError(e.message || '分析失败')
      addToast('分析失败: ' + (e.message || '未知错误'), 'error')
    } finally {
      setIsLoading(false)
    }
  }

  const handleFileDrop = useCallback(async (e) => {
    e.preventDefault()
    e.stopPropagation()
    setDragActive(false)
    const file = e.dataTransfer.files?.[0]
    if (!file) return
    const raw = await file.text()
    setText(raw)
  }, [])

  const handleFileSelect = useCallback(async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const raw = await file.text()
    setText(raw)
  }, [])

  const handleDrag = useCallback((e) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true)
    } else if (e.type === 'dragleave') {
      setDragActive(false)
    }
  }, [])

  const selectProfile = (profile) => {
    setSelectedProfile(profile)
    setStats(profile.stats)
    setLlmAnalysis(profile.llm_analysis)
  }

  const wordChartData = stats?.word_frequency
    ? {
        labels: stats.word_frequency.slice(0, 20).map((w) => w.word),
        datasets: [
          {
            label: '词频',
            data: stats.word_frequency.slice(0, 20).map((w) => w.count),
            backgroundColor: 'rgba(25, 118, 210, 0.6)',
            borderColor: 'rgba(25, 118, 210, 1)',
            borderWidth: 1,
          },
        ],
      }
    : null

  const sentenceHistogram = stats?.sentence_lengths
    ? buildSentenceHistogram(stats.sentence_lengths)
    : null

  const sentenceChartData = sentenceHistogram
    ? {
        labels: sentenceHistogram.labels,
        datasets: [
          {
            label: '句子数量',
            data: sentenceHistogram.data,
            backgroundColor: 'rgba(46, 125, 50, 0.6)',
            borderColor: 'rgba(46, 125, 50, 1)',
            borderWidth: 1,
          },
        ],
      }
    : null

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
    },
    scales: {
      y: { beginAtZero: true },
    },
  }

  const hasData = stats || llmAnalysis || profiles.length > 0

  return (
    <div className="style-page">
      <ApiKeyBanner />
      <div className="style-page-inner">
        <h1 className="style-page-title">文风学习</h1>

        {/* Input Section */}
        <div className="style-input-section">
          <div
            className={`style-drop-zone ${dragActive ? 'drag-active' : ''}`}
            onDragEnter={handleDrag}
            onDragOver={handleDrag}
            onDragLeave={handleDrag}
            onDrop={handleFileDrop}
          >
            <textarea
              className="style-textarea"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="粘贴或拖拽文本到这里进行分析（至少 100 字符）..."
              minLength={100}
            />
            <div className="style-drop-overlay">
              <span className="style-drop-icon">📄</span>
              <span className="style-drop-text">拖拽文件到此处</span>
            </div>
          </div>
          <div className="style-input-actions">
            <label className="toolbar-btn">
              <input type="file" accept=".txt,.md" onChange={handleFileSelect} style={{ display: 'none' }} />
              选择文件
            </label>
            <button
              className="toolbar-btn toolbar-btn-primary"
              onClick={handleAnalyze}
              disabled={isLoading || text.trim().length < 100}
            >
              {isLoading ? '分析中...' : '开始分析'}
            </button>
          </div>
          {error && <div className="style-error">{error}</div>}
        </div>

        {/* Loading */}
        {isLoading && (
          <div className="style-loading">
            <div className="ai-loading-spinner" />
            <div className="style-loading-text">正在分析文本风格...</div>
          </div>
        )}

        {/* Empty state */}
        {!hasData && !isLoading && (
          <div className="empty-state">
            <p>粘贴或上传文本样本，开始学习文风</p>
          </div>
        )}

        {/* Results */}
        {hasData && (
          <div className="style-results">
            {/* Profile Selector */}
            {profiles.length > 0 && (
              <div className="style-profile-selector">
                <span className="style-profile-label">历史分析:</span>
                <div className="style-profile-list">
                  {profiles.map((p) => (
                    <button
                      key={p.id}
                      className={`style-profile-chip ${selectedProfile?.id === p.id ? 'active' : ''}`}
                      onClick={() => selectProfile(p)}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Stats Summary */}
            {stats && (
              <div className="style-stats-section">
                <h2 className="style-section-title">统计概览</h2>
                <div className="style-stats-cards">
                  <div className="style-stat-card">
                    <div className="style-stat-value">{stats.total_chars}</div>
                    <div className="style-stat-label">总字符数</div>
                  </div>
                  <div className="style-stat-card">
                    <div className="style-stat-value">{stats.chinese_chars}</div>
                    <div className="style-stat-label">中文字符</div>
                  </div>
                  <div className="style-stat-card">
                    <div className="style-stat-value">{stats.avg_sentence_length}</div>
                    <div className="style-stat-label">平均句长</div>
                  </div>
                  <div className="style-stat-card">
                    <div className="style-stat-value">{stats.paragraph_count}</div>
                    <div className="style-stat-label">段落数</div>
                  </div>
                  <div className="style-stat-card">
                    <div className="style-stat-value">{stats.sentence_count}</div>
                    <div className="style-stat-label">句子数</div>
                  </div>
                  <div className="style-stat-card">
                    <div className="style-stat-value">{stats.total_words_analyzed}</div>
                    <div className="style-stat-label">分析词数</div>
                  </div>
                </div>

                <div className="style-charts">
                  <div className="style-chart-card">
                    <h3 className="style-chart-title">词频分布 (Top 20)</h3>
                    <div className="style-chart-wrap">
                      {wordChartData && (
                        <Bar
                          data={wordChartData}
                          options={{
                            ...chartOptions,
                            indexAxis: 'y',
                            plugins: {
                              legend: { display: false },
                              tooltip: {
                                callbacks: {
                                  label: (ctx) => `${ctx.raw} 次`,
                                },
                              },
                            },
                            scales: {
                              x: { beginAtZero: true },
                              y: {},
                            },
                          }}
                        />
                      )}
                    </div>
                  </div>

                  <div className="style-chart-card">
                    <h3 className="style-chart-title">句长分布</h3>
                    <div className="style-chart-wrap">
                      {sentenceChartData ? (
                        <Bar data={sentenceChartData} options={chartOptions} />
                      ) : (
                        <div className="style-chart-placeholder">暂无句长分布数据</div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* LLM Analysis */}
            {llmAnalysis && (
              <div className="style-llm-section">
                <h2 className="style-section-title">LLM 风格分析</h2>

                {llmAnalysis.parse_error && (
                  <div className="style-llm-raw">
                    <div className="style-llm-warning">⚠️ 未能解析结构化结果，以下为原始分析：</div>
                    <pre className="style-llm-pre">{llmAnalysis.raw_analysis}</pre>
                  </div>
                )}

                {llmAnalysis.voice_traits && (
                  <div className="style-llm-block">
                    <h3 className="style-llm-subtitle">声音特征</h3>
                    <div className="style-tag-list">
                      {llmAnalysis.voice_traits.map((trait, i) => (
                        <span key={i} className="style-tag">{trait}</span>
                      ))}
                    </div>
                  </div>
                )}

                {llmAnalysis.sentence_patterns && (
                  <div className="style-llm-block">
                    <h3 className="style-llm-subtitle">句式模式</h3>
                    <ul className="style-llm-list">
                      {llmAnalysis.sentence_patterns.map((p, i) => (
                        <li key={i}>{p}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {llmAnalysis.vocabulary_profile && (
                  <div className="style-llm-block">
                    <h3 className="style-llm-subtitle">词汇画像</h3>
                    <div className="style-vocab-card">
                      <div className="style-vocab-row">
                        <span className="style-vocab-key">正式程度</span>
                        <span className="style-vocab-value">{llmAnalysis.vocabulary_profile.formality_level}</span>
                      </div>
                      <div className="style-vocab-row">
                        <span className="style-vocab-key">复杂度</span>
                        <span className="style-vocab-value">{llmAnalysis.vocabulary_profile.word_complexity}</span>
                      </div>
                      <div className="style-vocab-row">
                        <span className="style-vocab-key">特色词汇</span>
                        <div className="style-tag-list">
                          {(llmAnalysis.vocabulary_profile.notable_words || []).map((w, i) => (
                            <span key={i} className="style-tag style-tag-alt">{w}</span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {llmAnalysis.narrative_techniques && (
                  <div className="style-llm-block">
                    <h3 className="style-llm-subtitle">叙事技巧</h3>
                    <ul className="style-llm-list">
                      {llmAnalysis.narrative_techniques.map((t, i) => (
                        <li key={i}>{t}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {llmAnalysis.pacing_notes && (
                  <div className="style-llm-block">
                    <h3 className="style-llm-subtitle">节奏与韵律</h3>
                    <p className="style-llm-paragraph">{llmAnalysis.pacing_notes}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
