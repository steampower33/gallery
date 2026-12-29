import { HashRouter, Navigate, Route, Routes } from 'react-router'
import Gallery from './pages/Gallery'
import { written } from './works'

// HashRouter: GitHub Pages 는 SPA 폴백이 없으므로 경로를 # 뒤에 둔다.
//   https://steampower33.github.io/gallery/#/works/<id>
// 화면 틀은 Gallery 하나뿐이고, 장이나 책 전체를 다루는 쪽(용어, 읽는 길, 복습)이 그 안에 들어간다.
// 그 밖의 주소는 처음 쓴 장으로 보낸다.
export default function App() {
  const first = written[0]
  return (
    <HashRouter>
      <Routes>
        <Route path="/works/:id" element={<Gallery />} />
        <Route path="/terms" element={<Gallery page="terms" />} />
        <Route path="/paths" element={<Gallery page="paths" />} />
        <Route path="/review" element={<Gallery page="review" />} />
        {first && <Route path="*" element={<Navigate to={`/works/${first.id}`} replace />} />}
      </Routes>
    </HashRouter>
  )
}
