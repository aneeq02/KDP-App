import { useEffect, useState } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { BookMarked, CheckCircle, Download, ArrowRight } from 'lucide-react'
import './CoverSuccessPage.css'

export default function CoverSuccessPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const sessionId  = params.get('session_id')
  const projectId  = params.get('project_id')
  const [status, setStatus] = useState<'confirming' | 'success' | 'error'>('confirming')

  useEffect(() => {
    if (!sessionId || !projectId) { setStatus('error'); return }

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string
    const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string

    fetch(`${supabaseUrl}/functions/v1/confirm-cover-payment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${supabaseKey}`,
        'apikey': supabaseKey,
      },
      body: JSON.stringify({ session_id: sessionId, project_id: projectId }),
    })
      .then(r => r.json())
      .then(d => setStatus(d.success ? 'success' : 'error'))
      .catch(() => setStatus('error'))
  }, [sessionId, projectId])

  return (
    <div className="success-page">
      <header className="success-header">
        <div className="container">
          <a href="/" className="logo">
            <BookMarked size={24} strokeWidth={1.8} />
            <span>KDP Now <span className="logo-sub">Cover Designer</span></span>
          </a>
        </div>
      </header>

      <main className="success-main">
        <div className="container">
          {status === 'confirming' && (
            <div className="success-card">
              <div className="spinner" />
              <h2>Confirming your payment…</h2>
              <p>Just a moment while we verify your purchase.</p>
            </div>
          )}

          {status === 'success' && (
            <div className="success-card animate-fade-in">
              <div className="success-icon">
                <CheckCircle size={52} strokeWidth={1.5} />
              </div>
              <h2>Payment confirmed!</h2>
              <p>Your KDP cover design is unlocked. Return to the designer to download your cover preview and KDP spec sheet.</p>
              <div className="success-actions">
                <button className="btn-gold" onClick={() => navigate(`/cover-designer/${projectId}`)}>
                  <Download size={18} /> Go to Cover Designer
                </button>
                <button className="btn-secondary" onClick={() => navigate('/')}>
                  Back to Home <ArrowRight size={16} />
                </button>
              </div>
              <div className="success-next-steps">
                <h3>Next steps</h3>
                <ol>
                  <li>Open the Cover Designer and click <strong>Download PNG</strong> for a preview layout.</li>
                  <li>Check the <strong>Specs</strong> tab for the exact pixel dimensions at 300 DPI.</li>
                  <li>Use those dimensions in Canva, GIMP, or Photoshop to export your final print-ready file.</li>
                  <li>Upload the final file to KDP in your book's <strong>Cover</strong> section.</li>
                </ol>
              </div>
            </div>
          )}

          {status === 'error' && (
            <div className="success-card error-card animate-fade-in">
              <h2>Something went wrong</h2>
              <p>We couldn't confirm your payment. If you were charged, please email <a href="mailto:support@kdpnow.com">support@kdpnow.com</a> and we'll sort it out right away.</p>
              <div className="success-actions">
                {projectId && (
                  <button className="btn-primary" onClick={() => navigate(`/cover-designer/${projectId}`)}>
                    Return to Designer
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
