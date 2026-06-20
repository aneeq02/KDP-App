import { useState, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, BookMarked, Upload, FileText, X, AlertCircle, ChevronRight, Shield } from 'lucide-react'
import { supabase } from '../lib/supabase'
import './SubmitPage.css'

const GENRES = [
  'Fiction', 'Non-Fiction', 'Mystery / Thriller', 'Romance', 'Science Fiction',
  'Fantasy', 'Biography / Memoir', 'Self-Help', 'Business', 'History',
  'Children\'s', 'Young Adult', 'Horror', 'Poetry', 'Other',
]

const TRIM_SIZES = [
  { value: '5x8',       label: '5" × 8"' },
  { value: '5.5x8.5',   label: '5.5" × 8.5"' },
  { value: '6x9',       label: '6" × 9" (most popular)' },
  { value: '6.14x9.21', label: '6.14" × 9.21"' },
]

const FORMATTING_STYLES = [
  {
    value: '1',
    label: 'Style 1 — Traditional Novel',
    description: 'Justified text · 0.5″ first-line indent · no blank lines between paragraphs',
  },
  {
    value: '2',
    label: 'Style 2 — Modern Indie',
    description: 'Left-aligned text · no indent · blank line between every paragraph',
  },
]

interface FormState {
  email: string
  author_name: string
  book_title: string
  genre: string
  description: string
  target_audience: string
  trim_size: string
  style: string
}

interface Errors {
  email?: string
  author_name?: string
  book_title?: string
  genre?: string
  file?: string
  trim_size?: string
}

export default function SubmitPage() {
  const navigate = useNavigate()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [fileContent, setFileContent] = useState('')
  const [form, setForm] = useState<FormState>({
    email: '', author_name: '', book_title: '',
    genre: '', description: '', target_audience: '', trim_size: '6x9', style: '1',
  })
  const [errors, setErrors] = useState<Errors>({})
  const [globalError, setGlobalError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const readFile = (f: File) => {
    const ext = f.name.split('.').pop()?.toLowerCase()
    const reader = new FileReader()
    if (ext === 'docx') {
      // DOCX is binary — encode as base64 so Postgres never receives raw binary bytes
      reader.onload = e => {
        const dataUrl = e.target?.result as string
        setFileContent(dataUrl.split(',')[1] ?? '')
      }
      reader.readAsDataURL(f)
    } else {
      reader.onload = e => setFileContent((e.target?.result as string) ?? '')
      reader.readAsText(f)
    }
  }

  const handleFile = useCallback((f: File) => {
    const ext = f.name.split('.').pop()?.toLowerCase()
    if (ext !== 'docx' && ext !== 'txt') {
      setErrors(prev => ({ ...prev, file: 'Only DOCX and TXT files are accepted.' }))
      return
    }
    setFile(f)
    setErrors(prev => ({ ...prev, file: undefined }))
    readFile(f)
  }, [])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const f = e.dataTransfer.files[0]
    if (f) handleFile(f)
  }, [handleFile])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target
    setForm(prev => ({ ...prev, [name]: value }))
    if (errors[name as keyof Errors]) setErrors(prev => ({ ...prev, [name]: undefined }))
  }

  const validate = (): boolean => {
    const e: Errors = {}
    if (!form.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) e.email = 'A valid email is required.'
    if (!form.author_name.trim()) e.author_name = 'Author name is required.'
    if (!form.book_title.trim()) e.book_title = 'Book title is required.'
    if (!form.genre) e.genre = 'Please select a genre.'
    if (!form.trim_size) e.trim_size = 'Please select a trim size.'
    if (!file) e.file = 'Please upload your manuscript file.'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validate()) return

    setSubmitting(true)
    setGlobalError('')
    try {
      const { data: submission, error: insertError } = await supabase
        .from('submissions')
        .insert({
          email: form.email.trim(),
          author_name: form.author_name.trim(),
          book_title: form.book_title.trim(),
          genre: form.genre,
          description: form.description.trim(),
          target_audience: form.target_audience.trim(),
          trim_size: form.trim_size,
          style: form.style,
          file_name: file!.name,
          file_content: fileContent,
          status: 'pending_payment',
        })
        .select()
        .single()

      if (insertError || !submission) throw new Error(insertError?.message ?? 'Failed to save submission')

      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string
      const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string

      const response = await fetch(`${supabaseUrl}/functions/v1/create-checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${supabaseKey}`,
          'apikey': supabaseKey,
        },
        body: JSON.stringify({
          submission_id: submission.id,
          email: form.email.trim(),
          book_title: form.book_title.trim(),
          origin: window.location.origin,
        }),
      })

      const responseData = await response.json()
      if (!response.ok || responseData.error || !responseData.url) {
        throw new Error(responseData.error ?? `Checkout failed (HTTP ${response.status}). No URL returned.`)
      }
      const url = responseData.url as string

      if (!url.startsWith('http')) {
        throw new Error(`Invalid checkout URL received: ${url}`)
      }

      // Open Stripe checkout — new tab works in sandboxed preview environments
      const win = window.open(url, '_blank')
      if (!win) {
        // Fallback if popup was blocked
        window.location.assign(url)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Something went wrong. Please try again.'
      console.error('Submit error:', err)
      setGlobalError(msg)
      setSubmitting(false)
    }
  }

  return (
    <div className="submit-page">
      <header className="submit-header">
        <div className="container">
          <div className="submit-header-inner">
            <button className="back-btn" onClick={() => navigate('/')}>
              <ArrowLeft size={18} />
              Back
            </button>
            <div className="logo">
              <BookMarked size={24} strokeWidth={1.8} />
              <span>KDP Now App</span>
            </div>
          </div>
        </div>
      </header>

      <div className="submit-content">
        <div className="container">
          <div className="submit-layout">
            <form className="submit-main" onSubmit={handleSubmit} noValidate>
              <div className="submit-heading">
                <h1>Format Your Manuscript</h1>
                <p>Fill in your details, upload your file, and we'll format it to KDP spec — ready to upload to Amazon.</p>
              </div>

              {/* Contact info */}
              <div className="form-section">
                <h2 className="form-section-title">Your Details</h2>
                <div className="form-group">
                  <label htmlFor="email">Email Address <span className="required">*</span></label>
                  <input
                    id="email" name="email" type="email"
                    value={form.email} onChange={handleChange}
                    className={errors.email ? 'error' : ''}
                    placeholder="you@example.com"
                  />
                  {errors.email && <span className="field-error"><AlertCircle size={13} />{errors.email}</span>}
                  <span className="field-hint">We'll send your download link here.</span>
                </div>
                <div className="form-group">
                  <label htmlFor="author_name">Author Name <span className="required">*</span></label>
                  <input
                    id="author_name" name="author_name" type="text"
                    value={form.author_name} onChange={handleChange}
                    className={errors.author_name ? 'error' : ''}
                    placeholder="As it will appear on the book"
                  />
                  {errors.author_name && <span className="field-error"><AlertCircle size={13} />{errors.author_name}</span>}
                </div>
              </div>

              {/* Book info */}
              <div className="form-section">
                <h2 className="form-section-title">Book Details</h2>
                <div className="form-group">
                  <label htmlFor="book_title">Book Title <span className="required">*</span></label>
                  <input
                    id="book_title" name="book_title" type="text"
                    value={form.book_title} onChange={handleChange}
                    className={errors.book_title ? 'error' : ''}
                    placeholder="Your book's full title"
                  />
                  {errors.book_title && <span className="field-error"><AlertCircle size={13} />{errors.book_title}</span>}
                </div>
                <div className="form-group">
                  <label htmlFor="genre">Genre / Category <span className="required">*</span></label>
                  <select
                    id="genre" name="genre"
                    value={form.genre} onChange={handleChange}
                    className={errors.genre ? 'error' : ''}
                  >
                    <option value="">Select a genre…</option>
                    {GENRES.map(g => <option key={g} value={g}>{g}</option>)}
                  </select>
                  {errors.genre && <span className="field-error"><AlertCircle size={13} />{errors.genre}</span>}
                </div>
                <div className="form-group">
                  <label htmlFor="trim_size">Trim Size <span className="required">*</span></label>
                  <select
                    id="trim_size" name="trim_size"
                    value={form.trim_size} onChange={handleChange}
                    className={errors.trim_size ? 'error' : ''}
                  >
                    {TRIM_SIZES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                  {errors.trim_size && <span className="field-error"><AlertCircle size={13} />{errors.trim_size}</span>}
                  <span className="field-hint">Not sure? 6" × 9" is the most common paperback size.</span>
                </div>
                <div className="form-group">
                  <label htmlFor="style">Formatting Style <span className="required">*</span></label>
                  <select
                    id="style" name="style"
                    value={form.style} onChange={handleChange}
                  >
                    {FORMATTING_STYLES.map(s => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </select>
                  <span className="field-hint">
                    {FORMATTING_STYLES.find(s => s.value === form.style)?.description}
                  </span>
                </div>
                <div className="form-group">
                  <label htmlFor="description">Brief Description <span className="optional">(optional)</span></label>
                  <textarea
                    id="description" name="description"
                    value={form.description} onChange={handleChange}
                    placeholder="A short summary of what your book is about…"
                    rows={3}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="target_audience">Target Audience <span className="optional">(optional)</span></label>
                  <input
                    id="target_audience" name="target_audience" type="text"
                    value={form.target_audience} onChange={handleChange}
                    placeholder="e.g. Adults 30–55 interested in personal finance"
                  />
                </div>
              </div>

              {/* File upload */}
              <div className="form-section">
                <h2 className="form-section-title">Your Manuscript</h2>
                <p className="form-section-desc">Upload a DOCX or TXT file. Maximum 10 MB.</p>

                {file ? (
                  <div className="file-selected">
                    <FileText size={22} strokeWidth={1.5} />
                    <div className="file-info">
                      <span className="file-name">{file.name}</span>
                      <span className="file-size">{(file.size / 1024).toFixed(0)} KB</span>
                    </div>
                    <button type="button" className="file-remove" onClick={() => { setFile(null); setFileContent('') }}>
                      <X size={18} />
                    </button>
                  </div>
                ) : (
                  <div
                    className={`upload-zone${dragOver ? ' drag-over' : ''}${errors.file ? ' error' : ''}`}
                    onClick={() => fileInputRef.current?.click()}
                    onDragOver={e => { e.preventDefault(); setDragOver(true) }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={handleDrop}
                  >
                    <Upload size={32} strokeWidth={1.5} />
                    <span className="upload-main-text">Click or drag your file here</span>
                    <span className="upload-sub-text">DOCX or TXT — up to 10 MB</span>
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".docx,.txt"
                  style={{ display: 'none' }}
                  onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f) }}
                />
                {errors.file && <span className="field-error mt-8"><AlertCircle size={13} />{errors.file}</span>}
              </div>

              {/* Submit */}
              <div className="submit-footer">
                {globalError && (
                  <div className="global-error">
                    <AlertCircle size={16} />
                    {globalError}
                  </div>
                )}
                <button type="submit" className="btn-gold submit-btn" disabled={submitting}>
                  {submitting ? 'Preparing checkout…' : <>Continue to Payment — $59 <ChevronRight size={18} /></>}
                </button>
                <p className="submit-note">
                  <Shield size={13} /> Secure Stripe checkout. Your manuscript is never shared.
                </p>
              </div>
            </form>

            <aside className="submit-sidebar">
              <div className="sidebar-card">
                <h3>What You'll Receive</h3>
                <ul className="sidebar-list">
                  {[
                    'KDP-correct margins for your trim size',
                    'Approved font & line spacing',
                    'Consistent chapter heading styles',
                    'Proper page breaks throughout',
                    'Front & back matter formatting',
                    'Delivered as a ready-to-upload DOCX',
                  ].map(item => (
                    <li key={item}><span className="sidebar-check">✓</span><span>{item}</span></li>
                  ))}
                </ul>
                <div className="sidebar-price">
                  <span className="sidebar-price-label">One-time fee</span>
                  <span className="sidebar-price-amount">$59</span>
                </div>
              </div>
              <div className="sidebar-reassurance">
                <p>Most manuscripts are formatted and ready to download within minutes of payment.</p>
                <p>No subscription. No account needed. Pay once, download your file.</p>
              </div>
            </aside>
          </div>
        </div>
      </div>
    </div>
  )
}
