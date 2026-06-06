import { useState } from 'react'
import { NavLink } from 'react-router-dom'
import SettingsModal from './SettingsModal'
import './Sidebar.css'

const navItems = [
  { to: '/settings', label: '设定管理', icon: '📁' },
  { to: '/style', label: '风格设定', icon: '📊' },
  { to: '/outline', label: '大纲规划', icon: '📋' },
  { to: '/writing', label: '正文创作', icon: '✍️' },
  { to: '/review', label: '审阅润色', icon: '🔍' },
]

export default function Sidebar() {
  const [showSettings, setShowSettings] = useState(false)

  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <div className="sidebar-logo">WriteAI</div>
        <nav className="sidebar-nav">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                isActive ? 'sidebar-link active' : 'sidebar-link'
              }
            >
              <span className="sidebar-icon">{item.icon}</span>
              <span className="sidebar-label">{item.label}</span>
            </NavLink>
          ))}
        </nav>
      </div>
      <div className="sidebar-bottom">
        <button
          className="sidebar-link"
          onClick={() => setShowSettings(true)}
        >
          <span className="sidebar-icon">⚙️</span>
          <span className="sidebar-label">设置</span>
        </button>
      </div>
      <SettingsModal isOpen={showSettings} onClose={() => setShowSettings(false)} />
    </aside>
  )
}
