import { useState } from 'react'

export default function FileTree({ categories, onSelectFile, selectedFile, onRefresh }) {
  const [expanded, setExpanded] = useState(() => {
    const init = {}
    if (categories) {
      categories.forEach(cat => { init[cat.name] = true })
    }
    return init
  })

  const toggleCategory = (name) => {
    setExpanded(prev => ({ ...prev, [name]: !prev[name] }))
  }

  return (
    <div className="file-tree">
      <div className="file-tree-header">
        <span className="file-tree-title">文件列表</span>
        <button className="file-tree-refresh" onClick={onRefresh} title="刷新">
          ↻
        </button>
      </div>
      <div className="file-tree-content">
        {categories && categories.map((category) => (
          <div key={category.name} className="file-tree-category">
            <div
              className="file-tree-category-header"
              onClick={() => toggleCategory(category.name)}
            >
              <span className="file-tree-toggle">
                {expanded[category.name] ? '▼' : '▶'}
              </span>
              <span className="file-tree-category-name">{category.name}</span>
            </div>
            {expanded[category.name] && (
              <div className="file-tree-files">
                {category.files && category.files.map((file) => (
                  <div
                    key={file.filename}
                    className={`file-tree-file ${
                      selectedFile &&
                      selectedFile.category === category.name &&
                      selectedFile.filename === file.filename
                        ? 'active'
                        : ''
                    }`}
                    onClick={() => onSelectFile(category.name, file.filename)}
                  >
                    <span className="file-tree-file-icon">📄</span>
                    <span className="file-tree-file-name">{file.filename}</span>
                  </div>
                ))}
                {(!category.files || category.files.length === 0) && (
                  <div className="file-tree-empty">暂无文件</div>
                )}
              </div>
            )}
          </div>
        ))}
        {(!categories || categories.length === 0) && (
          <div className="file-tree-empty">暂无分类</div>
        )}
      </div>
    </div>
  )
}
