import { useState, useEffect } from 'react'
import { apiGet } from '../api'

export default function ApiKeyBanner() {
  const [hasKey, setHasKey] = useState(true)

  useEffect(() => {
    apiGet('/config/apikey')
      .then(r => setHasKey(!!r.key))
      .catch(() => setHasKey(false))
  }, [])

  if (hasKey) return null

  return (
    <div className="api-key-banner">
      <span className="api-key-banner-icon">⚠️</span>
      <span>请先在设置中配置 API Key</span>
    </div>
  )
}
