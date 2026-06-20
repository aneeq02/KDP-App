import { useState, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, BookMarked, Upload, FileText, X, AlertCircle, ChevronRight, Shield } from 'lucide-react'
import { supabase } from '../lib/supabase'
import './SubmitPage.css'

const FORMATTING_STYLES = [
  {
    value: '1',
    label: 'Style 1 — Traditional',
    description: 'Justified text · first-line indent · standard ebook look',
  },
  {
    value: '2',
    label: 'Style 2 — Modern Indie',
    description: 'Left-aligned text · blank line between paragraphs',
  },
]

interface FormState {
  email: string
  author_name: string
  book_title: string
  description: string
  isbn: string
  dedication: string
  style: string
}

interface Errors {
  email?: string
  author_name?: string
  book_title?: string
  file?: string
}

export default function EpubSubmitPage() {
  const navigate = useNavigate()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [fileContent, setFileContent] = useState('')
  const [form, setForm] = useState<FormState>({
    email: '', author_name: '', book_title: '',
    description: '', isbn: '', dedication: '', style: '1',
  })
  const [errors, setErrors] = useState<Errors>({})
  const [globalError, setGlobalError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const readFile = (f: File) => {
    const reader = new FileReader()
    reader.onload = e => {
      const dataUrl = e.target?.result as string
      setFileContent(dataUrl.split(',')[1] ?? '')
    }
    reader.readAsDataURL(f)
  }

  const handleFile = useCallback((f: File) => {
    const ext = f.name.split('.').pop()?.toLowerCase()
    if (ext !== 'docx') {
      setErrors(prev => ({ ...prev, file: 'Only DOCX files are accepted.' }))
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
    if (!file) e.file = 'Please upload your manuscript DOCX file.'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validate()) return

    setSubmitting(true)
    setGlobalError('')
    try {
      const { data: order, error: insertError } = await supabase
        .from('epub_orders')
        .insert({
          email: form.email.trim(),
          author_name: form.author_name.trim(),
          book_title: form.book_title.trim(),
          description: form.description.trim() || null,
          isbn: form.isbn.trim() || null,
          dedication: form.dedication.trim() || null,
          style: form.style,
          file_name: file!.name,
          file_content: fileContent,
          status: 'pending_payment',
        })
        .select()
        .single()

      if (insertError || !order) throw new Error(insertError?.message ?? 'Failed to save order')

      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string
      const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string

      const response = await fetch(`${supabaseUrl}/functions/v1/create-epub-checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${supabaseKey}`,
          'apikey': supabaseKey,
        },
        body: JSON.stringify({
          order_id: order.id,
          email: form.email.trim(),
          book_title: form.book_title.trim(),
          origin: window.location.origin,
        }),
      })

      const responseData = await response.json()
      if (!response.ok || responseData.error || !responseData.url) {
        throw new Error(responseData.error ?? `Checkout failed (HTTP ${response.status}).`)
      }

      const url = responseData.url as string
      const win = window.open(url, '_blank')
      if (!win) window.location.assign(url)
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
                <h1>Convert to EPUB</h1>
                <p>Upload your DOCX manuscript and we'll convert it to a Kindle-ready EPUB file — properly structured with a table of contents, chapters, and ebook formatting.</p>
              </div>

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
                    placeholder="As it will appear in the ebook"
                  />
                  {errors.author_name && <span className="field-error"><AlertCircle size={13} />{errors.author_name}</span>}
                </div>
              </div>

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
                  <label htmlFor="description">Description <span className="optional">(optional)</span></label>
                  <textarea
                    id="description" name="description"
                    value={form.description} onChange={handleChange}
                    placeholder="A short blurb for the ebook metadata…"
                    rows={3}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="isbn">ISBN <span className="optional">(optional)</span></label>
                  <input
                    id="isbn" name="isbn" type="text"
                    value={form.isbn} onChange={handleChange}
                    placeholder="978-0-000-00000-0"
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="dedication">Dedication <span className="optional">(optional)</span></label>
                  <input
                    id="dedication" name="dedication" type="text"
                    value={form.dedication} onChange={handleChange}
                    placeholder="For everyone who believed…"
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="style">Formatting Style</label>
                  <select id="style" name="style" value={form.style} onChange={handleChange}>
                    {FORMATTING_STYLES.map(s => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </select>
                  <span className="field-hint">
                    {FORMATTING_STYLES.find(s => s.value === form.style)?.description}
                  </span>
                </div>
              </div>

              <div className="form-section">
                <h2 className="form-section-title">Your Manuscript</h2>
                <p className="form-section-desc">Upload a DOCX file. Maximum 20 MB.</p>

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
                    <span className="upload-main-text">Click or drag your DOCX file here</span>
                    <span className="upload-sub-text">DOCX only — up to 20 MB</span>
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".docx"
                  style={{ display: 'none' }}
                  onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f) }}
                />
                {errors.file && <span className="field-error mt-8"><AlertCircle size={13} />{errors.file}</span>}
              </div>

              <div className="submit-footer">
                {globalError && (
                  <div className="global-error">
                    <AlertCircle size={16} />
                    {globalError}
                  </div>
                )}
                <button type="submit" className="btn-gold submit-btn" disabled={submitting}>
                  {submitting ? 'Preparing checkout…' : <>Continue to Payment — $9.99 <ChevronRight size={18} /></>}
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
                    'Kindle-ready .epub file',
                    'Auto-generated table of contents',
                    'Properly structured chapters',
                    'Clean ebook typography',
                    'Front & back matter included',
                    'Metadata embedded (author, title, ISBN)',
                  ].map(item => (
                    <li key={item}><span className="sidebar-check">✓</span><span>{item}</span></li>
                  ))}
                </ul>
                <div className="sidebar-price">
                  <span className="sidebar-price-label">One-time fee</span>
                  <span className="sidebar-price-amount">$9.99</span>
                </div>
              </div>
              <div className="sidebar-reassurance">
                <p>Conversion is fast — most EPUB files are ready within minutes of payment.</p>
                <p>No subscription. No account needed. Pay once, download your EPUB.</p>
              </div>
            </aside>
          </div>
        </div>
      </div>
    </div>
  )
}
