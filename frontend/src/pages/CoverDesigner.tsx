import { useEffect, useRef, useState, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  BookMarked, Save, ChevronLeft, Download, Lightbulb,
  AlignLeft, AlignCenter, AlignRight, Type, Palette, FileText, Info, CreditCard,
  Bookmark, X, Mail, CheckCircle, Lock
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import './CoverDesigner.css'

interface CoverProject {
  id: string
  book_title: string
  subtitle: string | null
  author_name: string
  genre: string
  trim_width: number
  trim_height: number
  page_count: number
  paper_type: string
  has_bleed: boolean
  cover_color: string
  title_color: string
  author_color: string
  font_style: string
  tagline: string | null
  back_description: string | null
  status: string
}

const FONT_MAP: Record<string, string> = {
  classic: "'Georgia', 'Times New Roman', serif",
  modern:  "'Inter', 'Helvetica Neue', sans-serif",
  elegant: "'Palatino Linotype', 'Book Antiqua', serif",
  bold:    "'Impact', 'Arial Black', sans-serif",
}

function spineWidth(pages: number, paper: string): number {
  return pages * (paper === 'cream' ? 0.0025 : 0.002252)
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number): number {
  const words = text.split(' ')
  let line = ''
  let currentY = y
  for (let i = 0; i < words.length; i++) {
    const testLine = line + words[i] + ' '
    if (ctx.measureText(testLine).width > maxWidth && i > 0) {
      ctx.fillText(line.trim(), x, currentY)
      line = words[i] + ' '
      currentY += lineHeight
    } else {
      line = testLine
    }
  }
  if (line.trim()) ctx.fillText(line.trim(), x, currentY)
  return currentY
}

type Panel = 'design' | 'text' | 'specs'

export default function CoverDesigner() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const [project, setProject] = useState<CoverProject | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [panel, setPanel] = useState<Panel>('design')
  const [titleAlign, setTitleAlign] = useState<'left' | 'center' | 'right'>('center')
  const [checkingOut, setCheckingOut] = useState(false)

  // Save for later modal
  const [showSaveModal, setShowSaveModal] = useState(false)
  const [saveEmail, setSaveEmail] = useState('')
  const [saveState, setSaveState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle')

  useEffect(() => {
    if (!id) return
    supabase.from('cover_projects').select('*').eq('id', id).maybeSingle().then(({ data }) => {
      if (data) setProject(data as CoverProject)
      setLoading(false)
    })
  }, [id])

  const drawCover = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || !project) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const bleed = project.has_bleed ? 0.125 : 0
    const spine = spineWidth(project.page_count, project.paper_type)
    const totalW = project.trim_width * 2 + spine + bleed * 2
    const totalH = project.trim_height + bleed * 2

    const SCALE = 88
    const cw = totalW * SCALE
    const ch = totalH * SCALE
    canvas.width  = Math.round(cw)
    canvas.height = Math.round(ch)

    const bleedPx = bleed * SCALE
    const spinePx = spine * SCALE
    const trimWPx = project.trim_width * SCALE
    const trimHPx = project.trim_height * SCALE
    const backX   = bleedPx
    const spineX  = backX + trimWPx
    const frontX  = spineX + spinePx
    const top     = bleedPx

    const font = FONT_MAP[project.font_style] ?? FONT_MAP.classic

    ctx.fillStyle = project.cover_color
    ctx.fillRect(0, 0, cw, ch)

    const grad = ctx.createLinearGradient(frontX, top, frontX + trimWPx, top + trimHPx)
    grad.addColorStop(0, 'rgba(255,255,255,0.04)')
    grad.addColorStop(1, 'rgba(0,0,0,0.15)')
    ctx.fillStyle = grad
    ctx.fillRect(frontX, top, trimWPx, trimHPx)

    ctx.fillStyle = 'rgba(0,0,0,0.18)'
    ctx.fillRect(spineX, 0, spinePx, ch)

    ctx.strokeStyle = 'rgba(255,255,255,0.18)'
    ctx.lineWidth = 1
    ctx.setLineDash([])
    ctx.beginPath(); ctx.moveTo(spineX, 0); ctx.lineTo(spineX, ch); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(frontX, 0); ctx.lineTo(frontX, ch); ctx.stroke()

    ctx.strokeStyle = 'rgba(255,255,255,0.2)'
    ctx.lineWidth = 0.5
    ctx.setLineDash([3, 3])
    ctx.strokeRect(bleedPx, bleedPx, cw - bleedPx * 2, ch - bleedPx * 2)
    ctx.setLineDash([])

    const frontCx = frontX + trimWPx / 2
    const titleY  = top + trimHPx * 0.28
    const authorY = top + trimHPx * 0.85
    const lineW   = trimWPx * 0.52

    ctx.strokeStyle = project.title_color
    ctx.lineWidth = 1.5
    ctx.globalAlpha = 0.45
    ctx.beginPath()
    ctx.moveTo(frontCx - lineW / 2, top + trimHPx * 0.14)
    ctx.lineTo(frontCx + lineW / 2, top + trimHPx * 0.14)
    ctx.stroke()
    ctx.globalAlpha = 1

    const titleSize = Math.max(14, Math.min(44, trimWPx * 0.13))
    ctx.font = `900 ${titleSize}px ${font}`
    ctx.fillStyle = project.title_color
    const tx = titleAlign === 'left' ? frontX + 24 : titleAlign === 'right' ? frontX + trimWPx - 24 : frontCx
    ctx.textAlign = titleAlign === 'left' ? 'left' : titleAlign === 'right' ? 'right' : 'center'
    const lineH = titleSize * 1.28
    const lastTitleY = wrapText(ctx, project.book_title.toUpperCase(), tx, titleY, trimWPx - 48, lineH)

    if (project.subtitle) {
      const subSize = titleSize * 0.4
      ctx.font = `400 italic ${subSize}px ${font}`
      ctx.fillStyle = project.author_color
      ctx.globalAlpha = 0.8
      ctx.fillText(project.subtitle, tx, lastTitleY + subSize * 1.6)
      ctx.globalAlpha = 1
    }

    ctx.strokeStyle = project.title_color
    ctx.lineWidth = 1.5
    ctx.globalAlpha = 0.3
    ctx.beginPath()
    ctx.moveTo(frontCx - lineW / 2, authorY - 20)
    ctx.lineTo(frontCx + lineW / 2, authorY - 20)
    ctx.stroke()
    ctx.globalAlpha = 1

    const authorSize = Math.max(10, titleSize * 0.36)
    ctx.font = `600 ${authorSize}px ${font}`
    ctx.fillStyle = project.author_color
    ctx.textAlign = 'center'
    ctx.fillText(project.author_name, frontCx, authorY)

    if (spinePx > 18) {
      ctx.save()
      const spineCx = spineX + spinePx / 2
      ctx.translate(spineCx, ch / 2)
      ctx.rotate(-Math.PI / 2)
      const spineFS = Math.min(spinePx * 0.52, 13)
      ctx.font = `700 ${spineFS}px ${font}`
      ctx.fillStyle = project.title_color
      ctx.textAlign = 'center'
      ctx.fillText(project.book_title, 0, spineFS * 0.38)
      if (spinePx > 30) {
        ctx.font = `400 ${spineFS * 0.68}px ${font}`
        ctx.fillStyle = project.author_color
        ctx.globalAlpha = 0.75
        ctx.fillText(project.author_name, 0, spineFS * 1.55)
        ctx.globalAlpha = 1
      }
      ctx.restore()
    }

    const backCx  = backX + trimWPx / 2
    const backPad = 28

    if (project.tagline) {
      const tagSize = Math.max(9, trimWPx * 0.052)
      ctx.font = `italic ${tagSize}px ${font}`
      ctx.fillStyle = project.title_color
      ctx.textAlign = 'center'
      wrapText(ctx, `"${project.tagline}"`, backCx, top + trimHPx * 0.10, trimWPx - backPad * 2, tagSize * 1.45)

      ctx.strokeStyle = project.title_color
      ctx.globalAlpha = 0.25
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(backX + backPad, top + trimHPx * 0.2)
      ctx.lineTo(backX + trimWPx - backPad, top + trimHPx * 0.2)
      ctx.stroke()
      ctx.globalAlpha = 1
    }

    if (project.back_description) {
      const descSize = Math.max(7, trimWPx * 0.036)
      ctx.font = `400 ${descSize}px ${font}`
      ctx.fillStyle = project.author_color
      ctx.globalAlpha = 0.88
      ctx.textAlign = 'left'
      wrapText(ctx, project.back_description, backX + backPad, top + trimHPx * 0.24, trimWPx - backPad * 2, descSize * 1.6)
      ctx.globalAlpha = 1
    }

    const bcW = trimWPx * 0.26
    const bcH = bcW * 0.58
    const bcX = backX + trimWPx - bcW - backPad
    const bcY = top + trimHPx - bcH - backPad
    ctx.fillStyle = '#fff'
    ctx.globalAlpha = 0.92
    ctx.fillRect(bcX, bcY, bcW, bcH)
    ctx.globalAlpha = 1
    ctx.fillStyle = 'rgba(0,0,0,0.4)'
    ctx.font = `bold ${bcH * 0.16}px sans-serif`
    ctx.textAlign = 'center'
    ctx.fillText('ISBN BARCODE', bcX + bcW / 2, bcY + bcH * 0.62)

    ctx.font = 'bold 8px sans-serif'
    ctx.fillStyle = 'rgba(255,255,255,0.28)'
    ctx.textAlign = 'center'
    ctx.fillText('BACK', backCx, top + 10)
    if (spinePx > 12) ctx.fillText('SPINE', spineX + spinePx / 2, top + 10)
    ctx.fillText('FRONT', frontX + trimWPx / 2, top + 10)
  }, [project, titleAlign])

  useEffect(() => { drawCover() }, [drawCover])

  // Only allow edits when not yet paid
  function update<K extends keyof CoverProject>(key: K, value: CoverProject[K]) {
    if (isPaid) return
    setProject(prev => prev ? { ...prev, [key]: value } : prev)
    setSaved(false)
  }

  async function save() {
    if (!project || isPaid) return
    setSaving(true)
    await supabase.from('cover_projects').update({
      book_title: project.book_title,
      subtitle: project.subtitle,
      author_name: project.author_name,
      cover_color: project.cover_color,
      title_color: project.title_color,
      author_color: project.author_color,
      font_style: project.font_style,
      tagline: project.tagline,
      back_description: project.back_description,
    }).eq('id', project.id)
    setSaving(false)
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
  }

  async function checkout() {
    if (!project) return
    await save()
    setCheckingOut(true)
    try {
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string
      const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string
      const res = await fetch(`${supabaseUrl}/functions/v1/create-cover-checkout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${supabaseKey}`,
          'apikey': supabaseKey,
        },
        body: JSON.stringify({ project_id: project.id, book_title: project.book_title, origin: window.location.origin }),
      })
      const { url, error } = await res.json()
      if (error) throw new Error(error)
      const win = window.open(url, '_blank')
      if (!win) window.location.assign(url)
    } catch (err) {
      console.error(err)
      setCheckingOut(false)
    }
  }

  async function saveForLater() {
    if (!project || !saveEmail.trim()) return
    setSaveState('sending')
    await save()
    try {
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string
      const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string
      const res = await fetch(`${supabaseUrl}/functions/v1/send-cover-link`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${supabaseKey}`,
          'apikey': supabaseKey,
        },
        body: JSON.stringify({ project_id: project.id, email: saveEmail.trim(), book_title: project.book_title }),
      })
      const data = await res.json()
      setSaveState(data.success ? 'done' : 'error')
    } catch {
      setSaveState('error')
    }
  }

  function downloadPNG() {
    const canvas = canvasRef.current
    if (!canvas) return
    const a = document.createElement('a')
    a.download = `${project?.book_title ?? 'cover'}-kdp-cover-preview.png`
    a.href = canvas.toDataURL('image/png')
    a.click()
  }

  if (loading) return <div className="designer-loading">Loading your cover…</div>
  if (!project) return <div className="designer-loading">Project not found.</div>

  const spine = spineWidth(project.page_count, project.paper_type)
  const bleed = project.has_bleed ? 0.125 : 0
  const fullW = (project.trim_width * 2 + spine + bleed * 2).toFixed(3)
  const fullH = (project.trim_height + bleed * 2).toFixed(3)
  const isPaid = project.status === 'paid' || project.status === 'complete'

  return (
    <div className="designer-page">
      <header className="designer-header">
        <div className="designer-header-inner">
          <button className="btn-back" onClick={() => navigate(-1)}>
            <ChevronLeft size={16} /> Back
          </button>
          <a href="/cover-home" className="designer-logo">
            <BookMarked size={20} strokeWidth={1.8} />
            <span>KDP Now <span className="designer-logo-sub">Cover Designer</span></span>
          </a>
          <div className="designer-title-info">
            <span className="designer-book-name">{project.book_title}</span>
            {isPaid && <span className="designer-locked-badge"><Lock size={11} /> Design locked</span>}
          </div>
          <div className="designer-header-actions">
            {!isPaid && (
              <button className="btn-save-later" onClick={() => { setSaveState('idle'); setSaveEmail(''); setShowSaveModal(true) }}>
                <Bookmark size={14} /> Save for Later
              </button>
            )}
            {!isPaid && (
              <button className={`btn-save-hdr ${saved ? 'saved' : ''}`} onClick={save} disabled={saving}>
                <Save size={14} /> {saving ? 'Saving…' : saved ? 'Saved!' : 'Save'}
              </button>
            )}
            {isPaid ? (
              <button className="btn-dl" onClick={downloadPNG}>
                <Download size={14} /> Download PNG
              </button>
            ) : (
              <button className="btn-pay" onClick={checkout} disabled={checkingOut}>
                <CreditCard size={14} />
                {checkingOut ? 'Redirecting…' : 'Purchase — $49'}
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="designer-body">
        <aside className="designer-sidebar">
          {isPaid ? (
            /* ── Locked sidebar ── */
            <div className="sidebar-locked">
              <div className="locked-icon"><Lock size={28} strokeWidth={1.4} /></div>
              <h3>Design locked</h3>
              <p>Your cover design is finalized and locked in. Download your PNG preview and KDP spec sheet below.</p>
              <button className="btn-dl-full" onClick={downloadPNG}>
                <Download size={16} /> Download PNG Preview
              </button>
              <div className="specs-table locked-specs">
                <div className="spec-row"><span>Trim size</span><strong>{project.trim_width}" × {project.trim_height}"</strong></div>
                <div className="spec-row"><span>Spine width</span><strong>{spine.toFixed(4)}"</strong></div>
                <div className="spec-row highlight"><span>Full width</span><strong>{fullW}"</strong></div>
                <div className="spec-row highlight"><span>Full height</span><strong>{fullH}"</strong></div>
                <div className="spec-row highlight"><span>At 300 DPI</span><strong>{Math.round(parseFloat(fullW)*300)} × {Math.round(parseFloat(fullH)*300)} px</strong></div>
              </div>
              <div className="specs-note">
                <Lightbulb size={13} />
                <p>Use the pixel dimensions above to recreate this layout at 300 DPI in Canva, GIMP, or Photoshop, then upload to KDP.</p>
              </div>
            </div>
          ) : (
            /* ── Editable sidebar ── */
            <>
              <div className="sidebar-tabs">
                <button className={panel === 'design' ? 'active' : ''} onClick={() => setPanel('design')}>
                  <Palette size={14} /> Design
                </button>
                <button className={panel === 'text' ? 'active' : ''} onClick={() => setPanel('text')}>
                  <Type size={14} /> Text
                </button>
                <button className={panel === 'specs' ? 'active' : ''} onClick={() => setPanel('specs')}>
                  <Info size={14} /> Specs
                </button>
              </div>

              <div className="sidebar-content">
                {panel === 'design' && (
                  <div className="sidebar-panel">
                    <div className="sidebar-field">
                      <label>Background</label>
                      <div className="color-row">
                        <input type="color" value={project.cover_color} onChange={e => update('cover_color', e.target.value)} />
                        <input type="text" value={project.cover_color} onChange={e => update('cover_color', e.target.value)} maxLength={7} />
                      </div>
                    </div>
                    <div className="sidebar-field">
                      <label>Title Color</label>
                      <div className="color-row">
                        <input type="color" value={project.title_color} onChange={e => update('title_color', e.target.value)} />
                        <input type="text" value={project.title_color} onChange={e => update('title_color', e.target.value)} maxLength={7} />
                      </div>
                    </div>
                    <div className="sidebar-field">
                      <label>Author / Body Color</label>
                      <div className="color-row">
                        <input type="color" value={project.author_color} onChange={e => update('author_color', e.target.value)} />
                        <input type="text" value={project.author_color} onChange={e => update('author_color', e.target.value)} maxLength={7} />
                      </div>
                    </div>
                    <div className="sidebar-field">
                      <label>Font Style</label>
                      <select value={project.font_style} onChange={e => update('font_style', e.target.value)}>
                        <option value="classic">Classic Serif</option>
                        <option value="modern">Modern Sans</option>
                        <option value="elegant">Elegant Palatino</option>
                        <option value="bold">Bold Impact</option>
                      </select>
                    </div>
                    <div className="sidebar-field">
                      <label>Title Alignment</label>
                      <div className="align-btns">
                        <button className={titleAlign === 'left' ? 'active' : ''} onClick={() => setTitleAlign('left')}><AlignLeft size={15} /></button>
                        <button className={titleAlign === 'center' ? 'active' : ''} onClick={() => setTitleAlign('center')}><AlignCenter size={15} /></button>
                        <button className={titleAlign === 'right' ? 'active' : ''} onClick={() => setTitleAlign('right')}><AlignRight size={15} /></button>
                      </div>
                    </div>
                  </div>
                )}

                {panel === 'text' && (
                  <div className="sidebar-panel">
                    <div className="sidebar-field">
                      <label>Book Title</label>
                      <input type="text" value={project.book_title} onChange={e => update('book_title', e.target.value)} />
                    </div>
                    <div className="sidebar-field">
                      <label>Subtitle</label>
                      <input type="text" value={project.subtitle ?? ''} onChange={e => update('subtitle', e.target.value || null)} placeholder="Optional" />
                    </div>
                    <div className="sidebar-field">
                      <label>Author Name</label>
                      <input type="text" value={project.author_name} onChange={e => update('author_name', e.target.value)} />
                    </div>
                    <div className="sidebar-field">
                      <label>Tagline (back cover)</label>
                      <input type="text" value={project.tagline ?? ''} onChange={e => update('tagline', e.target.value || null)} placeholder="Optional hook line" maxLength={100} />
                    </div>
                    <div className="sidebar-field">
                      <label>Back Cover Description</label>
                      <textarea value={project.back_description ?? ''} onChange={e => update('back_description', e.target.value || null)} rows={5} placeholder="2–4 sentence blurb" />
                    </div>
                  </div>
                )}

                {panel === 'specs' && (
                  <div className="sidebar-panel">
                    <div className="specs-table">
                      <div className="spec-row"><span>Trim size</span><strong>{project.trim_width}" × {project.trim_height}"</strong></div>
                      <div className="spec-row"><span>Page count</span><strong>{project.page_count}</strong></div>
                      <div className="spec-row"><span>Paper</span><strong style={{ textTransform: 'capitalize' }}>{project.paper_type}</strong></div>
                      <div className="spec-row"><span>Spine width</span><strong>{spine.toFixed(4)}"</strong></div>
                      <div className="spec-row"><span>Bleed per side</span><strong>{bleed}"</strong></div>
                      <div className="spec-row highlight"><span>Full cover width</span><strong>{fullW}"</strong></div>
                      <div className="spec-row highlight"><span>Full cover height</span><strong>{fullH}"</strong></div>
                      <div className="spec-row highlight"><span>At 300 DPI (pixels)</span><strong>{Math.round(parseFloat(fullW)*300)} × {Math.round(parseFloat(fullH)*300)}</strong></div>
                    </div>
                    <div className="specs-note">
                      <Lightbulb size={13} />
                      <p>KDP requires <strong>300 DPI minimum</strong>. Use the pixel dimensions above to export your final file from Canva, GIMP, or Photoshop.</p>
                    </div>
                    <div className="specs-note">
                      <FileText size={13} />
                      <p>KDP accepts covers as <strong>PDF (preferred)</strong>, high-res JPEG, or TIFF. The PNG from this designer is a layout reference.</p>
                    </div>
                  </div>
                )}
              </div>

              <div className="sidebar-cta">
                <p>Happy with your design? Purchase to lock it in and unlock your download.</p>
                <button className="btn-pay-sidebar" onClick={checkout} disabled={checkingOut}>
                  <CreditCard size={15} />
                  {checkingOut ? 'Redirecting…' : 'Purchase & Lock — $49'}
                </button>
              </div>
            </>
          )}
        </aside>

        <main className="designer-canvas-area">
          <div className="canvas-labels">
            <span className="canvas-chip back">Back Cover</span>
            <span className="canvas-chip spine">Spine</span>
            <span className="canvas-chip front">Front Cover</span>
            {isPaid && <span className="canvas-chip locked-chip"><Lock size={11} /> Locked</span>}
          </div>
          <div className="canvas-scroll">
            <canvas ref={canvasRef} className="cover-canvas" />
          </div>
          <p className="canvas-hint">
            {isPaid
              ? 'Your design is finalized. Download the PNG preview, then use the KDP dimensions to export your print-ready file.'
              : 'Preview updates live as you edit. Purchase to lock in your design and unlock your download.'}
          </p>
        </main>
      </div>

      {/* Save for Later modal — only before payment */}
      {showSaveModal && !isPaid && (
        <div className="modal-overlay" onClick={() => setShowSaveModal(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowSaveModal(false)}><X size={18} /></button>

            {saveState !== 'done' ? (
              <>
                <div className="modal-icon"><Bookmark size={32} strokeWidth={1.5} /></div>
                <h2>Save for later</h2>
                <p>Enter your email and we'll send you a direct link to come back and finish your design whenever you're ready. Your project is already saved — this just makes it easy to find again.</p>
                <div className="modal-field">
                  <label><Mail size={14} /> Email address</label>
                  <input
                    type="email"
                    placeholder="you@example.com"
                    value={saveEmail}
                    onChange={e => setSaveEmail(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && saveForLater()}
                    autoFocus
                  />
                </div>
                {saveState === 'error' && (
                  <p className="modal-error">Something went wrong. Your project is still saved — bookmark this page's URL to return to it.</p>
                )}
                <button className="btn-gold modal-submit" onClick={saveForLater} disabled={saveState === 'sending' || !saveEmail.trim()}>
                  {saveState === 'sending' ? 'Sending…' : 'Send My Link'}
                </button>
                <p className="modal-hint">You can also bookmark this page's URL — it's unique to your project.</p>
              </>
            ) : (
              <>
                <div className="modal-icon modal-icon-success"><CheckCircle size={36} strokeWidth={1.5} /></div>
                <h2>Link sent!</h2>
                <p>We've emailed a link to <strong>{saveEmail}</strong>. Click it any time to return and continue designing.</p>
                <p className="modal-hint">Don't see it? Check your spam folder, or bookmark this page as a backup.</p>
                <button className="btn-primary modal-submit" onClick={() => setShowSaveModal(false)}>Back to Designer</button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
