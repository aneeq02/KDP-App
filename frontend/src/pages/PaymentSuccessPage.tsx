import { useEffect, useState } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { CheckCircle, Loader, BookMarked, AlertCircle } from 'lucide-react'
import { supabase } from '../lib/supabase'
import './PaymentSuccessPage.css'

export default function PaymentSuccessPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const sessionId = searchParams.get('session_id')
  const submissionId = searchParams.get('submission_id')
  const [status, setStatus] = useState<'verifying' | 'processing' | 'done' | 'error'>('verifying')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!sessionId || !submissionId) {
      setStatus('error')
      setError('Missing payment information. Please contact support.')
      return
    }

    confirmPaymentAndProcess()
  }, [sessionId, submissionId])

  async function confirmPaymentAndProcess() {
    try {
      const supabaseUrl   = import.meta.env.VITE_SUPABASE_URL as string
      const supabaseKey   = import.meta.env.VITE_SUPABASE_ANON_KEY as string
      const formatterUrl  = import.meta.env.VITE_FORMATTER_URL as string | undefined

      // In dev mode (VITE_FORMATTER_URL set), the Python backend handles formatting,
      // so we tell the edge function to skip its own process-manuscript call.
      const response = await fetch(`${supabaseUrl}/functions/v1/confirm-payment`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${supabaseKey}`,
          'apikey': supabaseKey,
        },
        body: JSON.stringify({
          session_id:      sessionId,
          submission_id:   submissionId,
          skip_processing: !!formatterUrl,
        }),
      })

      const result = await response.json()
      if (result.error) throw new Error(result.error)

      setStatus('processing')

      // Dev mode: delegate formatting to the local Python backend.
      if (formatterUrl) {
        try {
          const fmtResponse = await fetch(`${formatterUrl}/api/v1/format-submission`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ submission_id: submissionId }),
          })
          if (!fmtResponse.ok) {
            const fmtErr = await fmtResponse.json().catch(() => ({}))
            throw new Error(fmtErr.error ?? `Formatter returned HTTP ${fmtResponse.status}`)
          }
        } catch (fmtErr) {
          console.error('Python formatter error:', fmtErr)
          setStatus('error')
          setError(
            'Payment confirmed but formatting failed. ' +
            'Make sure the Python backend is running on ' + formatterUrl +
            ' and backend/.env has your Supabase service role key.'
          )
          return
        }
      }

      pollForCompletion()
    } catch (err) {
      console.error(err)
      setStatus('error')
      setError('There was an issue confirming your payment. Please contact support with your submission ID: ' + submissionId)
    }
  }

  async function pollForCompletion() {
    let attempts = 0
    const maxAttempts = 60 // 5 minutes

    const interval = setInterval(async () => {
      attempts++
      try {
        const { data } = await supabase
          .from('submissions')
          .select('status')
          .eq('id', submissionId)
          .single()

        if (data?.status === 'completed') {
          clearInterval(interval)
          setStatus('done')
          setTimeout(() => navigate(`/status/${submissionId}`), 1500)
        } else if (data?.status === 'failed') {
          clearInterval(interval)
          setStatus('error')
          setError('Processing failed. Please contact support with your submission ID: ' + submissionId)
        } else if (attempts >= maxAttempts) {
          clearInterval(interval)
          // Redirect to status page anyway — they can check later
          navigate(`/status/${submissionId}`)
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
              <p className="status-primary">We're formatting your manuscript right now.</p>
              <div className="processing-steps">
                <div className="processing-step active">
                  <span className="step-dot animate-pulse" />
                  <span>Reading your manuscript</span>
                </div>
                <div className="processing-step">
                  <span className="step-dot" />
                  <span>Applying KDP fonts, spacing &amp; margins</span>
                </div>
                <div className="processing-step">
                  <span className="step-dot" />
                  <span>Formatting chapters &amp; front matter</span>
                </div>
                <div className="processing-step">
                  <span className="step-dot" />
                  <span>Building your .docx download file</span>
                </div>
              </div>
              <p className="status-note">This usually takes 2–5 minutes. It's safe to leave this page — your download link will be waiting for you when you come back.</p>
            </div>
          )}

          {status === 'done' && (
            <div className="status-block animate-fade-in">
              <div className="status-icon success">
                <CheckCircle size={36} strokeWidth={1.5} />
              </div>
              <h1>Your book is ready!</h1>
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
              {submissionId && (
                <button
                  className="btn-primary"
                  style={{ marginTop: 24 }}
                  onClick={() => navigate(`/status/${submissionId}`)}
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
