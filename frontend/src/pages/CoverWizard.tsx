import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BookMarked, ChevronRight, ChevronLeft, Lightbulb } from 'lucide-react'
import { supabase } from '../lib/supabase'
import './CoverWizard.css'

const TRIM_SIZES = [
  { w: 5,   h: 8,   label: '5 × 8"',     desc: 'Standard novel' },
  { w: 5.5, h: 8.5, label: '5.5 × 8.5"', desc: 'Most popular' },
  { w: 6,   h: 9,   label: '6 × 9"',     desc: 'Trade paperback' },
  { w: 8.5, h: 11,  label: '8.5 × 11"',  desc: 'Workbook / guide' },
]

const GENRES = [
  'Romance', 'Thriller / Mystery', 'Science Fiction', 'Fantasy',
  'Horror', 'Historical Fiction', 'Literary Fiction', 'Biography / Memoir',
  'Self-Help', 'Business', 'Health & Wellness', 'Spirituality',
  "Children's", 'Young Adult', 'Other',
]

const FONT_STYLES = [
  { id: 'classic', label: 'Classic Serif',  family: "'Georgia', 'Times New Roman', serif" },
  { id: 'modern',  label: 'Modern Sans',    family: "'Inter', 'Helvetica Neue', sans-serif" },
  { id: 'elegant', label: 'Elegant Palatino', family: "'Palatino Linotype', 'Book Antiqua', serif" },
  { id: 'bold',    label: 'Bold Impact',    family: "'Impact', 'Arial Black', sans-serif" },
]

const PALETTES: Record<string, { bg: string; title: string; author: string; label: string }[]> = {
  'Romance':              [{ bg: '#5c1a2e', title: '#f7c5d5', author: '#e8a0b4', label: 'Deep Rose' }, { bg: '#1a1a2e', title: '#e91e8c', author: '#ffffff', label: 'Midnight Blush' }],
  'Thriller / Mystery':   [{ bg: '#111111', title: '#d4a853', author: '#aaaaaa', label: 'Dark Gold' }, { bg: '#0d1b2a', title: '#e63946', author: '#ffffff', label: 'Noir Red' }],
  'Science Fiction':      [{ bg: '#0a0a1a', title: '#00d4ff', author: '#7ecfed', label: 'Cyber Blue' }, { bg: '#0d1f0d', title: '#39ff14', author: '#b5ffa0', label: 'Neon Green' }],
  'Fantasy':              [{ bg: '#1a0a2e', title: '#d4a853', author: '#c8b8e8', label: 'Arcane Gold' }, { bg: '#1c2a1c', title: '#c8f0a0', author: '#e0ffe0', label: 'Enchanted Forest' }],
  'Horror':               [{ bg: '#0a0000', title: '#cc0000', author: '#888888', label: 'Blood Red' }, { bg: '#050505', title: '#e0e0e0', author: '#999999', label: 'Stark Ghost' }],
  'Self-Help':            [{ bg: '#fff8f0', title: '#1a2f47', author: '#444444', label: 'Warm Cream' }, { bg: '#e8f4f8', title: '#0e4f6b', author: '#2a6880', label: 'Clear Sky' }],
  'Business':             [{ bg: '#f0f4f8', title: '#1a2f47', author: '#3d6494', label: 'Corporate Blue' }, { bg: '#1a1a1a', title: '#d4a853', author: '#cccccc', label: 'Prestige Dark' }],
  'Biography / Memoir':   [{ bg: '#f5f0e8', title: '#2c1810', author: '#5a3a2a', label: 'Vintage Cream' }, { bg: '#1a2f47', title: '#e8c278', author: '#ffffff', label: 'Navy Gold' }],
}

function getPalettes(genre: string) {
  return PALETTES[genre] ?? [
    { bg: '#1a2f47', title: '#d4a853', author: '#ffffff', label: 'Navy Gold' },
    { bg: '#2d2d2d', title: '#f5f5f5', author: '#cccccc', label: 'Charcoal Classic' },
    { bg: '#f5f0e8', title: '#1a2f47', author: '#444444', label: 'Cream & Navy' },
  ]
}

interface WizardData {
  bookTitle: string
  subtitle: string
  authorName: string
  email: string
  genre: string
  trimW: number
  trimH: number
  pageCount: string
  paperType: string
  coverColor: string
  titleColor: string
  authorColor: string
  fontStyle: string
  tagline: string
  backDescription: string
}

const defaults: WizardData = {
  bookTitle: '', subtitle: '', authorName: '', email: '', genre: '',
  trimW: 5.5, trimH: 8.5, pageCount: '200', paperType: 'white',
  coverColor: '#1a2f47', titleColor: '#d4a853', authorColor: '#ffffff',
  fontStyle: 'classic', tagline: '', backDescription: '',
}

const STEPS = ['About Your Book', 'Dimensions', 'Design & Colors', 'Back Cover Text']

function spineWidth(pages: number, paper: string): number {
  return pages * (paper === 'cream' ? 0.0025 : 0.002252)
}

export default function CoverWizard() {
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const [data, setData] = useState<WizardData>(defaults)
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Partial<Record<keyof WizardData, string>>>({})

  function set<K extends keyof WizardData>(key: K, value: WizardData[K]) {
    setData(prev => ({ ...prev, [key]: value }))
    setErrors(prev => { const e = { ...prev }; delete e[key]; return e })
  }

  function validateStep(): boolean {
    const e: typeof errors = {}
    if (step === 0) {
      if (!data.bookTitle.trim()) e.bookTitle = 'Book title is required.'
      if (!data.authorName.trim()) e.authorName = 'Author name is required.'
      if (!data.email.trim()) e.email = 'Email is required.'
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) e.email = 'Please enter a valid email.'
      if (!data.genre) e.genre = 'Please select a genre.'
    }
    if (step === 1) {
      const pc = parseInt(data.pageCount)
      if (isNaN(pc) || pc < 24 || pc > 828) e.pageCount = 'Page count must be between 24 and 828.'
    }
    setErrors(e)
    return Object.keys(e).length === 0
  }

  function next() { if (validateStep()) setStep(s => Math.min(s + 1, STEPS.length - 1)) }
  function back() { setStep(s => Math.max(s - 1, 0)) }

  async function finish() {
    if (!validateStep()) return
    setSaving(true)
    try {
      const { data: row, error } = await supabase.from('cover_projects').insert({
        book_title: data.bookTitle.trim(),
        subtitle: data.subtitle.trim() || null,
        author_name: data.authorName.trim(),
        genre: data.genre,
        trim_width: data.trimW,
        trim_height: data.trimH,
        page_count: parseInt(data.pageCount),
        paper_type: data.paperType,
        has_bleed: true,
        cover_color: data.coverColor,
        title_color: data.titleColor,
        author_color: data.authorColor,
        font_style: data.fontStyle,
        tagline: data.tagline.trim() || null,
        back_description: data.backDescription.trim() || null,
        status: 'draft',
        owner_email: data.email.trim(),
      }).select('id').single()

      if (error) throw error
      navigate(`/cover-designer/${row.id}`)
    } catch (err) {
      console.error(err)
      setSaving(false)
    }
  }

  const palettes = getPalettes(data.genre)
  const spine = spineWidth(parseInt(data.pageCount) || 200, data.paperType)

  return (
    <div className="wizard-page">
      <header className="wizard-header">
        <div className="container">
          <div className="wizard-header-inner">
            <a href="/" className="logo">
              <BookMarked size={24} strokeWidth={1.8} />
              <span>KDP Now <span className="logo-sub">Cover Designer</span></span>
            </a>
          </div>
        </div>
      </header>

      <div className="wizard-progress">
        <div className="container">
          <div className="progress-steps">
            {STEPS.map((label, i) => (
              <div key={label} className={`progress-step ${i < step ? 'done' : i === step ? 'active' : ''}`}>
                <div className="progress-dot">{i < step ? '✓' : i + 1}</div>
                <span>{label}</span>
              </div>
            ))}
          </div>
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
          </div>
        </div>
      </div>

      <main className="wizard-main">
        <div className="container">
          <div className="wizard-card">

            {step === 0 && (
              <div className="wizard-step animate-fade-in">
                <h2>Tell us about your book</h2>
                <p className="step-desc">We'll use these details to populate your cover automatically.</p>

                <div className="field-group">
                  <label>Book Title <span className="required">*</span></label>
                  <input type="text" placeholder="e.g. The Last Horizon" value={data.bookTitle}
                    onChange={e => set('bookTitle', e.target.value)} className={errors.bookTitle ? 'error' : ''} />
                  {errors.bookTitle && <span className="field-error">{errors.bookTitle}</span>}
                </div>

                <div className="field-group">
                  <label>Subtitle <span className="optional">(optional)</span></label>
                  <input type="text" placeholder="e.g. A Novel of Survival" value={data.subtitle}
                    onChange={e => set('subtitle', e.target.value)} />
                </div>

                <div className="field-group">
                  <label>Author Name <span className="required">*</span></label>
                  <input type="text" placeholder="e.g. Jane Smith" value={data.authorName}
                    onChange={e => set('authorName', e.target.value)} className={errors.authorName ? 'error' : ''} />
                  {errors.authorName && <span className="field-error">{errors.authorName}</span>}
                </div>

                <div className="field-group">
                  <label>Email <span className="required">*</span></label>
                  <input type="email" placeholder="you@example.com" value={data.email}
                    onChange={e => set('email', e.target.value)} className={errors.email ? 'error' : ''} />
                  {errors.email && <span className="field-error">{errors.email}</span>}
                  <span className="field-hint">We'll email you a link to download your cover after purchase.</span>
                </div>

                <div className="field-group">
                  <label>Genre <span className="required">*</span></label>
                  <div className="genre-grid">
                    {GENRES.map(g => (
                      <button key={g} type="button" className={`genre-chip ${data.genre === g ? 'selected' : ''}`}
                        onClick={() => set('genre', g)}>{g}</button>
                    ))}
                  </div>
                  {errors.genre && <span className="field-error">{errors.genre}</span>}
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="wizard-step animate-fade-in">
                <h2>Book dimensions</h2>
                <p className="step-desc">KDP requires specific cover sizes based on your trim size and page count.</p>

                <div className="field-group">
                  <label>Trim Size <span className="required">*</span></label>
                  <div className="trim-selector">
                    {TRIM_SIZES.map(t => (
                      <button key={t.label} type="button"
                        className={`trim-option ${data.trimW === t.w && data.trimH === t.h ? 'selected' : ''}`}
                        onClick={() => { set('trimW', t.w); set('trimH', t.h) }}>
                        <div className="trim-visual" style={{ aspectRatio: `${t.w}/${t.h}` }}>
                          <span className="trim-dims">{t.label}</span>
                        </div>
                        <span className="trim-label">{t.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field-row">
                  <div className="field-group">
                    <label>Page Count <span className="required">*</span></label>
                    <input type="number" min={24} max={828} value={data.pageCount}
                      onChange={e => set('pageCount', e.target.value)} className={errors.pageCount ? 'error' : ''} />
                    {errors.pageCount && <span className="field-error">{errors.pageCount}</span>}
                    <span className="field-hint">KDP allows 24–828 pages for paperbacks.</span>
                  </div>

                  <div className="field-group">
                    <label>Interior Paper</label>
                    <div className="radio-group">
                      <label className={`radio-option ${data.paperType === 'white' ? 'selected' : ''}`}>
                        <input type="radio" name="paper" value="white" checked={data.paperType === 'white'} onChange={() => set('paperType', 'white')} />
                        White paper
                      </label>
                      <label className={`radio-option ${data.paperType === 'cream' ? 'selected' : ''}`}>
                        <input type="radio" name="paper" value="cream" checked={data.paperType === 'cream'} onChange={() => set('paperType', 'cream')} />
                        Cream paper
                      </label>
                    </div>
                    <span className="field-hint">Affects spine width calculation.</span>
                  </div>
                </div>

                <div className="info-box">
                  <Lightbulb size={16} />
                  <div>
                    <strong>Spine width calculated for you.</strong> {data.pageCount} pages on {data.paperType} paper =&nbsp;
                    <strong>{spine.toFixed(4)}"</strong> spine.
                    KDP requires at least 0.0625" for any spine text.
                  </div>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="wizard-step animate-fade-in">
                <h2>Design & colors</h2>
                <p className="step-desc">Pick a genre-matched palette or build your own color scheme.</p>

                <div className="field-group">
                  <label>Suggested palettes for <em>{data.genre || 'your genre'}</em></label>
                  <div className="palette-grid">
                    {palettes.map(p => (
                      <button key={p.label} type="button"
                        className={`palette-swatch ${data.coverColor === p.bg && data.titleColor === p.title ? 'selected' : ''}`}
                        onClick={() => { set('coverColor', p.bg); set('titleColor', p.title); set('authorColor', p.author) }}>
                        <div className="swatch-preview" style={{ background: p.bg }}>
                          <span style={{ color: p.title, fontFamily: 'Georgia, serif', fontWeight: 700 }}>Title</span>
                          <span style={{ color: p.author, fontSize: 11 }}>Author</span>
                        </div>
                        <span className="swatch-label">{p.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field-row three-col">
                  <div className="field-group">
                    <label>Background Color</label>
                    <div className="color-input-row">
                      <input type="color" value={data.coverColor} onChange={e => set('coverColor', e.target.value)} className="color-picker" />
                      <input type="text" value={data.coverColor} onChange={e => set('coverColor', e.target.value)} className="color-text" maxLength={7} />
                    </div>
                  </div>
                  <div className="field-group">
                    <label>Title Color</label>
                    <div className="color-input-row">
                      <input type="color" value={data.titleColor} onChange={e => set('titleColor', e.target.value)} className="color-picker" />
                      <input type="text" value={data.titleColor} onChange={e => set('titleColor', e.target.value)} className="color-text" maxLength={7} />
                    </div>
                  </div>
                  <div className="field-group">
                    <label>Author Color</label>
                    <div className="color-input-row">
                      <input type="color" value={data.authorColor} onChange={e => set('authorColor', e.target.value)} className="color-picker" />
                      <input type="text" value={data.authorColor} onChange={e => set('authorColor', e.target.value)} className="color-text" maxLength={7} />
                    </div>
                  </div>
                </div>

                <div className="field-group">
                  <label>Font Style</label>
                  <div className="font-grid">
                    {FONT_STYLES.map(f => (
                      <button key={f.id} type="button"
                        className={`font-option ${data.fontStyle === f.id ? 'selected' : ''}`}
                        onClick={() => set('fontStyle', f.id)}>
                        <span className="font-sample" style={{ fontFamily: f.family }}>
                          {data.bookTitle || 'Your Title'}
                        </span>
                        <span className="font-label">{f.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="wizard-step animate-fade-in">
                <h2>Back cover text</h2>
                <p className="step-desc">These appear on the back panel of your cover. Both are optional but recommended.</p>

                <div className="field-group">
                  <label>Tagline <span className="optional">(optional)</span></label>
                  <input type="text" placeholder="e.g. Some secrets are worth dying for."
                    value={data.tagline} onChange={e => set('tagline', e.target.value)} maxLength={100} />
                  <span className="field-hint">Short, punchy hook — one sentence max.</span>
                </div>

                <div className="field-group">
                  <label>Back Cover Description <span className="optional">(optional)</span></label>
                  <textarea placeholder="Write a 2–4 sentence description that will appear on the back of your book."
                    value={data.backDescription} onChange={e => set('backDescription', e.target.value)} rows={6} maxLength={800} />
                  <span className="field-hint">{data.backDescription.length}/800 characters</span>
                </div>

                <div className="info-box">
                  <Lightbulb size={16} />
                  <div>
                    <strong>Tip:</strong> You can also edit this text directly inside the Cover Designer after this step. Nothing is locked in.
                  </div>
                </div>
              </div>
            )}

            <div className="wizard-actions">
              {step > 0 && (
                <button className="btn-secondary" type="button" onClick={back}>
                  <ChevronLeft size={18} /> Back
                </button>
              )}
              <div className="spacer" />
              {step < STEPS.length - 1 ? (
                <button className="btn-primary" type="button" onClick={next}>
                  Continue <ChevronRight size={18} />
                </button>
              ) : (
                <button className="btn-gold" type="button" onClick={finish} disabled={saving}>
                  {saving ? 'Creating your cover…' : 'Open Cover Designer'}
                  {!saving && <ChevronRight size={18} />}
                </button>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
