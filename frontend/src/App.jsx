import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Layout from './components/Layout'
import SettingsPage from './pages/SettingsPage'
import StylePage from './pages/StylePage'
import OutlinePage from './pages/OutlinePage'
import WritingPage from './pages/WritingPage'
import ReviewPage from './pages/ReviewPage'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/style" element={<StylePage />} />
          <Route path="/outline" element={<OutlinePage />} />
          <Route path="/writing" element={<WritingPage />} />
          <Route path="/review" element={<ReviewPage />} />
          <Route path="/" element={<SettingsPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
