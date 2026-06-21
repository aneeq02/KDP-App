import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { BookMarked, CheckCircle, Loader, Download, AlertCircle } from 'lucide-react'
import type { EpubOrder } from '../lib/supabase'
import './StatusPage.css'

export default function EpubStatusPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [order, setOrder] = useState<EpubOrder | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [downloading, setDownloading] = useState(false)

  useEffect(() => {
    if (!id) {
      setError('No order ID found.')
      setLoading(false)
      return
    }
    fetchOrder()
  }, [id])

  useEffect(() => {
    if (!order) return
    if (order.status === 'completed' || order.status === 'failed') return
    const interval = setInterval(fetchOrder, 5000)
    return () => clearInterval(interval)
  }, [order?.status])

  async function fetchOrder() {
    try {
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string
      const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string

      const res = await fetch(`${supabaseUrl}/functions/v1/get-epub-status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${supabaseKey}`,
          'apikey': supabaseKey,
        },
        body: JSON.stringify({ order_id: id }),
      })

      const data = await res.json()
      if (!res.ok) {
        setError(res.status === 404 ? 'Order not found. Please check your link.' : 'Could not load your order. Please try again.')
        setLoading(false)
        return
      }
      setOrder(data as EpubOrder)
    } catch {
      setError('Could not load your order. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  function downloadEpub() {
    if (!order?.result_epub_base64 || downloading) return
    setDownloading(true)
    try {
      const binary = atob(order.result_epub_base64)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i)
      }
      const blob = new Blob([bytes], { type: 'application/epub+zip' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${order.book_title.replace(/[^a-z0-9]/gi, '_')}_Kindle.epub`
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

  const o = order!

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

          {(o.status === 'pending_payment' || o.status === 'processing') && (
            <div className="processing-banner animate-fade-in">
              <div className="processing-icon">
                <Loader size={28} className="animate-spin" />
              </div>
              <div>
                <h2>{o.status === 'pending_payment' ? 'Awaiting Payment' : 'Converting Your Manuscript'}</h2>
                <p>
                  {o.status === 'pending_payment'
                    ? 'Payment not yet confirmed. If you completed payment, your results will appear here shortly.'
                    : 'We are converting your DOCX to a Kindle-ready EPUB. This takes 1–3 minutes.'}
                </p>
              </div>
            </div>
          )}

          {o.status === 'failed' && (
            <div className="failed-banner animate-fade-in">
              <AlertCircle size={24} strokeWidth={1.5} />
              <div>
                <h2>Conversion Failed</h2>
                <p>Something went wrong. Please contact support with your order ID: <strong>{o.id}</strong></p>
              </div>
            </div>
          )}

          {o.status === 'completed' && (
            <>
              <div className="results-hero animate-fade-in">
                <div className="results-hero-icon">
                  <CheckCircle size={40} strokeWidth={1.5} />
                </div>
                <h1>Your EPUB is ready!</h1>
                <p className="results-hero-sub">
                  <strong>{o.book_title}</strong> by {o.author_name} has been converted to a Kindle-ready EPUB.
                  {o.processed_at && ` Completed ${new Date(o.processed_at).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}.`}
                </p>
                <button
                  className="btn-gold download-hero-btn"
                  onClick={downloadEpub}
                  disabled={downloading}
                >
                  <Download size={22} />
                  {downloading ? 'Preparing your file...' : 'Download Your EPUB (.epub)'}
                </button>
                <p className="results-hero-hint">
                  A .epub file will save to your Downloads folder. Upload it to KDP or send it to your Kindle.
                </p>
              </div>

              <div className="how-to-use animate-fade-in">
                <h3>Next step: Upload to Amazon KDP</h3>
                <p className="how-to-intro">Follow these steps to publish your Kindle ebook:</p>
                <ol className="how-to-steps">
                  <li>Go to <strong>kdp.amazon.com</strong> and sign in to your KDP account.</li>
                  <li>Click <strong>Create a new title</strong> and choose <strong>eBook</strong>.</li>
                  <li>On the <strong>eBook Content</strong> tab, scroll to <strong>Manuscript</strong> and click <strong>Upload eBook Manuscript</strong>.</li>
                  <li>Select the <strong>.epub file</strong> you downloaded — it's ready to upload.</li>
                  <li>Use KDP's online previewer to see how your ebook looks on Kindle before publishing.</li>
                </ol>
              </div>

              <div className="results-footer animate-fade-in">
                <p>Save this page link to download your file again any time: <code>{window.location.href}</code></p>
                <button className="btn-primary" onClick={downloadEpub} disabled={downloading}>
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
