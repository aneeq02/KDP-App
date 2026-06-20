import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { BookMarked, CheckCircle, Loader, Download, AlertCircle, FileText } from 'lucide-react'
import { supabase, type Submission } from '../lib/supabase'
import './StatusPage.css'

export default function StatusPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [submission, setSubmission] = useState<Submission | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [downloading, setDownloading] = useState(false)

  useEffect(() => {
    if (!id) {
      setError('No submission ID found.')
      setLoading(false)
      return
    }
    fetchSubmission()
  }, [id])

  useEffect(() => {
    if (!submission) return
    if (submission.status === 'completed' || submission.status === 'failed') return

    const interval = setInterval(fetchSubmission, 5000)
    return () => clearInterval(interval)
  }, [submission?.status])

  async function fetchSubmission() {
    try {
      const { data, error: fetchError } = await supabase
        .from('submissions')
        .select('*')
        .eq('id', id)
        .maybeSingle()

      if (fetchError) throw fetchError
      if (!data) {
        setError('Submission not found. Please check your link.')
        setLoading(false)
        return
      }
      setSubmission(data as Submission)
    } catch {
      setError('Could not load your submission. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  function downloadDocx() {
    if (!submission?.result_docx_base64 || downloading) return
    setDownloading(true)
    try {
      const binary = atob(submission.result_docx_base64)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i)
      }
      const blob = new Blob([bytes], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${submission.book_title.replace(/[^a-z0-9]/gi, '_')}_KDP_Formatted.docx`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } finally {
      setDownloading(false)
    }
  }

  if (loading) {
    return (
      <div className="status-page loading-page">
        <div className="loading-center">
          <Loader size={32} className="animate-spin" />
          <p>Loading your results...</p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="status-page error-page">
        <header className="status-header">
          <div className="container">
            <div className="logo" onClick={() => navigate('/')} style={{ cursor: 'pointer' }}>
              <BookMarked size={24} strokeWidth={1.8} />
              <span>KDP Now App</span>
            </div>
          </div>
        </header>
        <div className="error-center">
          <AlertCircle size={48} strokeWidth={1.5} />
          <h2>Oops!</h2>
          <p>{error}</p>
          <button className="btn-primary" onClick={() => navigate('/')}>Go Home</button>
        </div>
      </div>
    )
  }

  const s = submission!

  return (
    <div className="status-page">
      <header className="status-header">
        <div className="container">
          <div className="status-header-inner">
            <div className="logo" onClick={() => navigate('/')} style={{ cursor: 'pointer' }}>
              <BookMarked size={24} strokeWidth={1.8} />
              <span>KDP Now App</span>
            </div>
          </div>
        </div>
      </header>

      <div className="status-content">
        <div className="container">

          {/* Processing state */}
          {(s.status === 'pending_payment' || s.status === 'processing') && (
            <div className="processing-banner animate-fade-in">
              <div className="processing-icon">
                <Loader size={28} className="animate-spin" />
              </div>
              <div>
                <h2>{s.status === 'pending_payment' ? 'Awaiting Payment' : 'Formatting Your Manuscript'}</h2>
                <p>
                  {s.status === 'pending_payment'
                    ? 'Payment not yet confirmed. If you completed payment, your results will appear here shortly.'
                    : 'We are reading your manuscript and applying all KDP print formatting rules. This takes 5–10 minutes.'}
                </p>
              </div>
            </div>
          )}

          {/* Failed state */}
          {s.status === 'failed' && (
            <div className="failed-banner animate-fade-in">
              <AlertCircle size={24} strokeWidth={1.5} />
              <div>
                <h2>Processing Failed</h2>
                <p>Something went wrong. Please contact support@kdpprep.com with your submission ID: <strong>{s.id}</strong></p>
              </div>
            </div>
          )}

          {/* Completed state */}
          {s.status === 'completed' && (
            <>
              <div className="results-hero animate-fade-in">
                <div className="results-hero-icon">
                  <CheckCircle size={40} strokeWidth={1.5} />
                </div>
                <h1>Your manuscript is ready!</h1>
                <p className="results-hero-sub">
                  <strong>{s.book_title}</strong> by {s.author_name} has been formatted for Amazon KDP.
                  {s.processed_at && ` Completed ${new Date(s.processed_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}.`}
                </p>
                <button
                  className="btn-gold download-hero-btn"
                  onClick={downloadDocx}
                  disabled={downloading}
                >
                  <Download size={22} />
                  {downloading ? 'Preparing your file...' : 'Download Your Formatted Book (.docx)'}
                </button>
                <p className="results-hero-hint">
                  A .docx file will save to your Downloads folder. Open it in Microsoft Word or Google Docs.
                </p>
              </div>

              {/* Word mode tip */}
              <div className="word-tip-card animate-fade-in">
                <div className="word-tip-icon">
                  <FileText size={20} strokeWidth={1.8} />
                </div>
                <div>
                  <strong>If the file opens in Read-Only mode in Word:</strong> Click the yellow <em>"Enable Editing"</em> bar at the top of Word to unlock the file before you upload it to KDP.
                </div>
              </div>

              {/* Stats row */}
              {(s.word_count || s.estimated_pages || s.trim_size) && (
                <div className="stats-row animate-fade-in">
                  {s.word_count && (
                    <div className="stat-pill">
                      <span className="stat-pill-value">{s.word_count.toLocaleString()}</span>
                      <span className="stat-pill-label">words</span>
                    </div>
                  )}
                  {s.estimated_pages && (
                    <div className="stat-pill">
                      <span className="stat-pill-value">~{s.estimated_pages}</span>
                      <span className="stat-pill-label">pages</span>
                    </div>
                  )}
                  {s.trim_size && (
                    <div className="stat-pill">
                      <span className="stat-pill-value">{s.trim_size.replace('x', ' × ')}"</span>
                      <span className="stat-pill-label">trim size</span>
                    </div>
                  )}
                </div>
              )}

              {/* How to upload */}
              <div className="how-to-use animate-fade-in">
                <h3>Next step: Upload to Amazon KDP</h3>
                <p className="how-to-intro">Once you've downloaded the file above, follow these steps to publish your book:</p>
                <ol className="how-to-steps">
                  <li>Go to <strong>kdp.amazon.com</strong> and sign in to your KDP account.</li>
                  <li>Click <strong>Create a new title</strong> (or open an existing one) and choose <strong>Paperback</strong>.</li>
                  <li>On the <strong>Paperback Content</strong> tab, scroll to <strong>Manuscript</strong> and click <strong>Upload paperback manuscript</strong>.</li>
                  <li>Select the <strong>.docx file</strong> you downloaded — it's already formatted and ready to go.</li>
                  <li>Use KDP's built-in previewer to see how your book will look before you publish.</li>
                </ol>
              </div>

              {/* Formatting changes applied */}
              {s.result_changes && s.result_changes.length > 0 && (
                <div className="changes-card animate-fade-in">
                  <h3>What we formatted for you</h3>
                  <ul className="changes-list">
                    {s.result_changes.map((change: string, i: number) => (
                      <li key={i}>
                        <CheckCircle size={16} strokeWidth={2} className="change-check" />
                        <span>{change}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Summary */}
              {s.result_summary && (
                <div className="summary-card animate-fade-in">
                  <h3>Formatting notes</h3>
                  <p>{s.result_summary}</p>
                </div>
              )}

              <div className="results-footer animate-fade-in">
                <p>Save this page link so you can download your file again any time: <code>{window.location.href}</code></p>
                <button className="btn-primary" onClick={downloadDocx} disabled={downloading}>
                  <Download size={16} />
                  {downloading ? 'Preparing...' : 'Download Again'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
