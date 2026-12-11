import { BrowserRouter, Routes, Route } from 'react-router'

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={
          <div className="min-h-screen flex items-center justify-center bg-blue-50">
            <div className="text-center p-8">
              <h1 className="text-2xl font-bold text-blue-800 mb-2">AMA Metal</h1>
              <p className="text-gray-600">হিসাব ও উৎপাদন সিস্টেম</p>
              <p className="text-xs text-gray-400 mt-4">Phase 1 শুরু হয়নি</p>
            </div>
          </div>
        } />
      </Routes>
    </BrowserRouter>
  )
}

export default App
