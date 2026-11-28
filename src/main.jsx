import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'leaflet/dist/leaflet.css'
import App from './App'
import { LazyMotion, MotionConfig } from 'motion/react'
import ErrorBoundary from './components/ErrorBoundary'

const loadMotionFeatures = () => import('./lib/motionFeatures').then((mod) => mod.default)
import './index.css'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <LazyMotion features={loadMotionFeatures} strict>
      <MotionConfig reducedMotion="user">
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
      </MotionConfig>
    </LazyMotion>
  </StrictMode>,
)
