import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import './index.css'
import App from './App.tsx'
import SubmitPage from './pages/SubmitPage.tsx'
import PaymentSuccessPage from './pages/PaymentSuccessPage.tsx'
import StatusPage from './pages/StatusPage.tsx'
import CoverApp from './CoverApp.tsx'
import CoverWizard from './pages/CoverWizard.tsx'
import CoverDesigner from './pages/CoverDesigner.tsx'
import CoverSuccessPage from './pages/CoverSuccessPage.tsx'
import EpubSubmitPage from './pages/EpubSubmitPage.tsx'
import EpubPaymentSuccessPage from './pages/EpubPaymentSuccessPage.tsx'
import EpubStatusPage from './pages/EpubStatusPage.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        {/* KDP Now — manuscript formatting */}
        <Route path="/" element={<App />} />
        <Route path="/submit" element={<SubmitPage />} />
        <Route path="/payment-success" element={<PaymentSuccessPage />} />
        <Route path="/status/:id" element={<StatusPage />} />

        {/* KDP Now Cover Designer */}
        <Route path="/cover-home" element={<CoverApp />} />
        <Route path="/cover" element={<CoverWizard />} />
        <Route path="/cover-designer/:id" element={<CoverDesigner />} />
        <Route path="/cover-success" element={<CoverSuccessPage />} />

        {/* KDP Now EPUB Converter */}
        <Route path="/epub-convert" element={<EpubSubmitPage />} />
        <Route path="/epub-payment-success" element={<EpubPaymentSuccessPage />} />
        <Route path="/epub-status/:id" element={<EpubStatusPage />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
