import { useEffect, useState } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { CheckCircle, Loader, BookMarked, AlertCircle } from 'lucide-react'
import './PaymentSuccessPage.css'

export default function EpubPaymentSuccessPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const sessionId = searchParams.get('session_id')
  const orderId = searchParams.get('order_id')
  const [status, setStatus] = useState<'verifying' | 'processing' | 'done' | 'error'>('verifying')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!sessionId || !orderId) {
      setStatus('error')
      setError('Missing payment information. Please contact support.')
      return
    }
    confirmAndProcess()
  }, [sessionId, orderId])

  async function confirmAndProcess() {
    try {
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string
      const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string

      const response = await fetch(`${supabaseUrl}/functions/v1/confirm-epub-payment`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${supabaseKey}`,
          'apikey': supabaseKey,
        },
        body: JSON.stringify({ session_id: sessionId, order_id: orderId }),
      })

      const result = await response.json()
      if (result.error) throw new Error(result.error)

      setStatus('processing')
      pollForCompletion()
    } catch (err) {
      console.error(err)
      setStatus('error')
      setError('There was an issue confirming your payment. Please contact support with your order ID: ' + orderId)
    }
  }

  async function pollForCompletion() {
    let attempts = 0
    const maxAttempts = 60
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string
    const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string

    const interval = setInterval(async () => {
      attempts++
      try {
        const res = await fetch(`${supabaseUrl}/functions/v1/get-epub-status`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${supabaseKey}`,
            'apikey': supabaseKey,
          },
          body: JSON.stringify({ order_id: orderId }),
        })
        const data = await res.json()

        if (data?.status === 'completed') {
          clearInterval(interval)
          setStatus('done')
          setTimeout(() => navigate(`/epub-status/${orderId}`), 1500)
        } else if (data?.status === 'failed') {
          clearInterval(interval)
          setStatus('error')
          setError('Conversion failed. Please contact support with your order ID: ' + orderId)
        } else if (attempts >= maxAttempts) {
          clearInterval(interval)
          navigate(`/epub-status/${orderId}`)
        }
      } catch {
        // Keep polling
      }
    }, 5000)
  }

  return (
    <div className="success-page">
      <header className="success-header">
        <div className="container">
          <div className="logo">
            <BookMarked size={24} strokeWidth={1.8} />
            <span>KDP Now App</span>
          </div>
        </div>
      </header>

      <div className="success-content">
        <div className="success-card">
          {status === 'verifying' && (
            <div className="status-block animate-fade-in">
              <div className="status-icon loading">
                <Loader size={36} className="animate-spin" />
              </div>
              <h1>Confirming Your Payment</h1>
              <p>Please wait a moment while we verify your payment...</p>
            </div>
          )}

          {status === 'processing' && (
            <div className="status-block animate-fade-in">
              <div className="status-icon loading">
                <Loader size={36} className="animate-spin" />
              </div>
              <h1>Payment confirmed!</h1>
              <p className="status-primary">We're converting your manuscript to EPUB right now.</p>
              <div className="processing-steps">
                <div className="processing-step active">
                  <span className="step-dot animate-pulse" />
                  <span>Reading your manuscript</span>
                </div>
                <div className="processing-step">
                  <span className="step-dot" />
                  <span>Building chapter structure</span>
                </div>
                <div className="processing-step">
                  <span className="step-dot" />
                  <span>Generating table of contents</span>
                </div>
                <div className="processing-step">
                  <span className="step-dot" />
                  <span>Packaging your .epub file</span>
                </div>
              </div>
              <p className="status-note">This usually takes 1–3 minutes. It's safe to leave this page — your download link will be waiting when you come back.</p>
            </div>
          )}

          {status === 'done' && (
            <div className="status-block animate-fade-in">
              <div className="status-icon success">
                <CheckCircle size={36} strokeWidth={1.5} />
              </div>
              <h1>Your EPUB is ready!</h1>
              <p>Taking you to your download now...</p>
            </div>
          )}

          {status === 'error' && (
            <div className="status-block animate-fade-in">
              <div className="status-icon error-icon">
                <AlertCircle size={36} strokeWidth={1.5} />
              </div>
              <h1>Something Went Wrong</h1>
              <p>{error}</p>
              {orderId && (
                <button
                  className="btn-primary"
                  style={{ marginTop: 24 }}
                  onClick={() => navigate(`/epub-status/${orderId}`)}
                >
                  Check Status Page
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
