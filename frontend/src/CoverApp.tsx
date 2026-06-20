import { useNavigate } from 'react-router-dom'
import {
  BookMarked, CheckCircle, ChevronRight, Shield, Clock,
  Image, Layers, Palette, Type, FileText, AlignCenter, LayoutTemplate
} from 'lucide-react'
import './CoverApp.css'

export default function CoverApp() {
  const navigate = useNavigate()

  return (
    <div className="cover-app">
      <header className="cover-header">
        <div className="container">
          <div className="cover-header-inner">
            <a href="/" className="cover-logo">
              <BookMarked size={26} strokeWidth={1.8} />
              <div className="logo-text">
                <span>KDP Now <span className="cover-logo-sub">Cover Designer</span></span>
                <span className="logo-tagline">Presented by Grandma Mac</span>
              </div>
            </a>
            <nav className="cover-nav">
              <a href="#how-it-works">How It Works</a>
              <a href="#what-you-get">What You Get</a>
              <a href="#pricing">Pricing</a>
            </nav>
            <div className="cover-header-ctas">
              <a href="/" className="btn-manuscript-nav">Manuscript Formatting</a>
              <button className="btn-primary" onClick={() => navigate('/cover')}>
                Design My Cover
              </button>
            </div>
          </div>
        </div>
      </header>

      <section className="cover-hero">
        <div className="container">
          <div className="cover-hero-content">
            <div className="cover-hero-badge">
              <Image size={14} />
              <span>Professionally formatted covers for Amazon KDP</span>
            </div>
            <h1 className="cover-hero-title">
              Design Your Book Cover
              <span className="cover-hero-accent"> the Right Way for KDP</span>
            </h1>
            <p className="cover-hero-subtitle">
              Answer a few questions about your book and we build a print-ready KDP
              cover — correct bleed, exact spine width, front, spine, and back — all
              calculated to KDP's spec. Live preview as you design. Download your cover
              file ready to upload.
            </p>
            <div className="cover-hero-actions">
              <button className="btn-gold" onClick={() => navigate('/cover')}>
                Start Designing — $49
                <ChevronRight size={20} />
              </button>
              <p className="cover-hero-note">One-time fee &nbsp;·&nbsp; Live preview while you design &nbsp;·&nbsp; No account needed</p>
            </div>
          </div>
          <div className="cover-hero-visual">
            <div className="cover-mockup">
              <div className="mockup-back">
                <div className="mockup-panel-tag">BACK</div>
                <div className="mockup-barcode" />
              </div>
              <div className="mockup-spine">
                <div className="mockup-spine-text">TITLE</div>
              </div>
              <div className="mockup-front">
                <div className="mockup-panel-tag">FRONT</div>
                <div className="mockup-front-title">YOUR TITLE HERE</div>
                <div className="mockup-front-rule" />
                <div className="mockup-front-author">Author Name</div>
              </div>
            </div>
            <p className="cover-hero-caption">
              <CheckCircle size={14} />
              Full spread: back + spine + front cover
            </p>
          </div>
        </div>
      </section>

      <section className="cover-trust-bar">
        <div className="container">
          <div className="trust-items">
            <div className="trust-item"><Shield size={20} strokeWidth={1.8} /><span>Secure payment via Stripe</span></div>
            <div className="trust-item"><Clock size={20} strokeWidth={1.8} /><span>Live preview while you design</span></div>
            <div className="trust-item"><CheckCircle size={20} strokeWidth={1.8} /><span>Spine & bleed auto-calculated</span></div>
            <div className="trust-item"><Image size={20} strokeWidth={1.8} /><span>KDP-ready dimensions included</span></div>
          </div>
        </div>
      </section>

      <section className="cover-section" id="how-it-works">
        <div className="container">
          <div className="section-header">
            <h2>How It Works</h2>
            <p>Four steps to a KDP-ready cover file</p>
          </div>
          <div className="steps">
            <div className="step">
              <div className="step-number">1</div>
              <div className="step-content">
                <h3>Tell Us About Your Book</h3>
                <p>Enter title, author name, genre, trim size, and page count. We calculate your spine width and cover dimensions automatically.</p>
              </div>
            </div>
            <div className="step-divider" />
            <div className="step">
              <div className="step-number">2</div>
              <div className="step-content">
                <h3>Choose Your Design</h3>
                <p>Pick from genre-matched color palettes and font styles. Customize colors and text — the full-spread preview updates live.</p>
              </div>
            </div>
            <div className="step-divider" />
            <div className="step">
              <div className="step-number">3</div>
              <div className="step-content">
                <h3>Pay Once — $49</h3>
                <p>Secure Stripe checkout. Your design is saved and unlocked for download immediately after payment.</p>
              </div>
            </div>
            <div className="step-divider" />
            <div className="step">
              <div className="step-number">4</div>
              <div className="step-content">
                <h3>Download Your Cover</h3>
                <p>Get the exact pixel dimensions KDP requires at 300 DPI and a high-resolution PNG layout to guide your final export.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="cover-section cover-section-alt" id="what-you-get">
        <div className="container">
          <div className="section-header">
            <h2>What the Cover Designer Does</h2>
            <p>Every KDP cover requirement handled for you automatically</p>
          </div>
          <div className="cover-deliverables-grid">
            {deliverables.map(item => (
              <div key={item.title} className="cover-deliverable-card">
                <div className="cover-deliverable-icon">{item.icon}</div>
                <h3>{item.title}</h3>
                <p>{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="cover-section" id="pricing">
        <div className="container">
          <div className="cover-pricing-card">
            <div className="pricing-badge">One Simple Price</div>
            <div className="pricing-amount">
              <span className="price-dollar">$</span>
              <span className="price-number">49</span>
            </div>
            <p className="pricing-desc">Complete KDP cover design — one book</p>
            <ul className="pricing-list">
              {pricingItems.map(item => (
                <li key={item}><CheckCircle size={17} strokeWidth={2} /><span>{item}</span></li>
              ))}
            </ul>
            <button className="btn-gold" onClick={() => navigate('/cover')}>
              Design My Cover — $49
              <ChevronRight size={20} />
            </button>
            <p className="pricing-secure">
              <Shield size={14} />
              Secure payment &nbsp;·&nbsp; Download instantly &nbsp;·&nbsp; No subscription
            </p>
          </div>
        </div>
      </section>

      <section className="cover-section cover-section-alt">
        <div className="container">
          <div className="section-header"><h2>Common Questions</h2></div>
          <div className="faq-list">
            {faqs.map(faq => (
              <div key={faq.q} className="faq-item">
                <h3>{faq.q}</h3>
                <p>{faq.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="cover-footer">
        <div className="container">
          <div className="cover-footer-inner">
            <div className="cover-logo">
              <BookMarked size={20} strokeWidth={1.8} />
              <div className="logo-text">
                <span>KDP Now <span className="cover-logo-sub">Cover Designer</span></span>
                <span className="logo-tagline">Presented by Grandma Mac</span>
              </div>
            </div>
            <p>Helping authors publish with confidence.</p>
            <a href="/" className="footer-link">Also try: Manuscript Formatting — $59</a>
          </div>
        </div>
      </footer>
    </div>
  )
}

const deliverables = [
  { icon: <Layers size={22} strokeWidth={1.5} />,       title: 'Full-Spread Layout',        desc: 'Back cover, spine, and front cover at the exact dimensions KDP requires — including 0.125" bleed on all sides.' },
  { icon: <AlignCenter size={22} strokeWidth={1.5} />,  title: 'Spine Width Calculated',    desc: "We compute your spine from page count and paper type using KDP's exact formula — white or cream paper." },
  { icon: <Palette size={22} strokeWidth={1.5} />,      title: 'Genre Color Palettes',      desc: 'Curated color suggestions matched to your genre — thriller, romance, sci-fi, and more.' },
  { icon: <Type size={22} strokeWidth={1.5} />,         title: 'Font Style Options',         desc: 'Classic Serif, Modern Sans, Elegant Palatino, or Bold Impact — consistent across title and author name.' },
  { icon: <Image size={22} strokeWidth={1.5} />,        title: 'Live Cover Preview',        desc: 'Every change — color, text, alignment — updates the preview instantly before you pay.' },
  { icon: <FileText size={22} strokeWidth={1.5} />,     title: 'Back Cover Text',           desc: 'Tagline and book description formatted on the back panel with a barcode placeholder in the correct KDP position.' },
  { icon: <LayoutTemplate size={22} strokeWidth={1.5} />, title: 'KDP Spec Sheet',          desc: 'Exact pixel dimensions at 300 DPI to use when exporting your final file from Canva, GIMP, or Photoshop.' },
  { icon: <CheckCircle size={22} strokeWidth={1.5} />,  title: 'Download-Ready PNG',        desc: 'A preview-quality PNG of your full cover spread as a reference layout for your final 300 DPI KDP upload.' },
]

const pricingItems = [
  'Full-spread cover: back, spine, front',
  'Spine width auto-calculated from page count',
  'Correct bleed dimensions (0.125" per side)',
  'Genre-matched color palette suggestions',
  '4 font styles to choose from',
  'Back cover tagline + description',
  'Barcode placeholder in KDP position',
  'KDP spec sheet with exact pixel dimensions',
  'Downloadable PNG preview file',
]

const faqs = [
  { q: 'What file do I receive?', a: 'A high-resolution PNG of your full cover spread plus a spec sheet with exact pixel dimensions at 300 DPI. Use those dimensions to export a print-ready file from your design tool.' },
  { q: 'Do I need design experience?', a: 'No. The wizard asks simple questions — title, author, genre, page count — and handles all technical calculations. You pick colors and fonts from curated options.' },
  { q: 'How is spine width calculated?', a: "KDP uses 0.002252 inches per page for white paper and 0.0025 for cream. We apply that formula to your page count automatically." },
  { q: 'Can I edit my cover after paying?', a: 'No — your design is locked in at the point of purchase. This protects your final design and ensures what you paid for is exactly what you download. Make sure you are happy with your cover before completing your purchase.' },
  { q: 'Which trim sizes are supported?', a: 'We support 5×8, 5.5×8.5, 6×9, and 8.5×11 inches — the four most common KDP paperback sizes.' },
  { q: 'What about the manuscript formatting service?', a: 'KDP Now also offers complete manuscript formatting for $59. Visit the homepage to learn more.' },
]
