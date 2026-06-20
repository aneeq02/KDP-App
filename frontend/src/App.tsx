import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  BookOpen, CheckCircle, ChevronRight, Shield,
  FileText, AlignLeft, Type, Download, Star, Layers, X, Mail, Smartphone
} from 'lucide-react'
import './App.css'

export default function App() {
  const navigate = useNavigate()
  const [letterOpen, setLetterOpen] = useState(false)

  return (
    <div className="app">
      <header className="header">
        <div className="container">
          <div className="header-inner">
            <a href="/" className="logo">
              <BookOpen size={26} strokeWidth={1.8} />
              <div className="logo-text">
                <span>KDP Now App</span>
                <span className="logo-tagline">Presented by Grandma Mac</span>
              </div>
            </a>
            <nav className="nav">
              <a href="#how-it-works">How It Works</a>
              <a href="#what-you-get">What You Get</a>
              <a href="#pricing">Pricing</a>
            </nav>
            <div className="header-ctas">
              <button className="btn-cover-nav" onClick={() => navigate('/cover-home')}>
                <Layers size={15} />
                <span>Cover Designer</span>
              </button>
              <button className="btn-cover-nav" onClick={() => navigate('/epub-convert')}>
                <Smartphone size={15} />
                <span>EPUB Converter</span>
              </button>
              <button className="btn-primary" onClick={() => navigate('/submit')}>
                Format My Manuscript
              </button>
            </div>
          </div>
        </div>
      </header>

      <section className="hero">
        <div className="so-easy-bubble">So<br />Easy!</div>
        <div className="hero-stack">
          <img
            src="/IMG_0181_1.jpg"
            alt="Grandma Mac"
            className="grandma-hero-img"
          />
          <div className="hero-content">
            <div className="hero-badge">
              <FileText size={14} />
              <span>KDP-ready manuscript formatting</span>
            </div>
            <h1 className="hero-title">
              Your Manuscript, Formatted
              <span className="hero-title-accent"> for Amazon KDP</span>
            </h1>
            <p className="hero-subtitle">
              Upload your DOCX or TXT file. We reformat it to KDP spec — correct
              margins, font, line spacing, chapter headings, and page breaks —
              so you can upload with confidence. No design skills needed.
            </p>
            <div className="hero-actions">
              <button className="btn-gold" onClick={() => navigate('/submit')}>
                Format My Manuscript — $59
                <ChevronRight size={20} />
              </button>
              <button className="btn-letter" onClick={() => setLetterOpen(true)}>
                <Mail size={15} />
                A Letter from Grandma Mac
              </button>
              <p className="hero-note">One-time fee &nbsp;·&nbsp; Fast turnaround &nbsp;·&nbsp; No account needed</p>
            </div>
          </div>
          <div className="hero-visual">
            <div className="hero-book-cover-wrap">
              <div className="hero-book-cover-sizer">
                <img
                  src="/IMG_0048.jpg"
                  alt="Sample formatted manuscript"
                  className="hero-book-cover"
                />
              </div>
              <p className="hero-book-caption">
                <CheckCircle size={14} className="check-icon" />
                KDP-ready formatting, every time
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="how-it-works" id="how-it-works">
        <div className="container">
          <div className="section-header">
            <h2>How It Works</h2>
            <p>Four simple steps to a KDP-ready manuscript</p>
          </div>
          <div className="steps">
            <div className="step">
              <div className="step-number">1</div>
              <div className="step-content">
                <h3>Upload Your File</h3>
                <p>Submit your DOCX or TXT file along with your title, author name, and trim size preference.</p>
              </div>
            </div>
            <div className="step-divider" />
            <div className="step">
              <div className="step-number">2</div>
              <div className="step-content">
                <h3>Pay Once — $59</h3>
                <p>Secure Stripe checkout. Your submission is locked in and processing begins immediately after payment.</p>
              </div>
            </div>
            <div className="step-divider" />
            <div className="step">
              <div className="step-number">3</div>
              <div className="step-content">
                <h3>We Format It</h3>
                <p>Our system reformats your manuscript to KDP spec — margins, fonts, line spacing, chapter headings, and page breaks.</p>
              </div>
            </div>
            <div className="step-divider" />
            <div className="step">
              <div className="step-number">4</div>
              <div className="step-content">
                <h3>Download Your DOCX</h3>
                <p>You receive a KDP-ready DOCX file. Upload it directly to Amazon KDP — no extra work required.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="what-you-get" id="what-you-get">
        <div className="container">
          <div className="section-header">
            <h2>What the Formatter Does</h2>
            <p>Every KDP requirement handled automatically</p>
          </div>
          <div className="deliverables-grid">
            {deliverables.map(item => (
              <div key={item.title} className="deliverable-card">
                <div className="deliverable-icon">{item.icon}</div>
                <h3>{item.title}</h3>
                <p>{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="pricing" id="pricing">
        <div className="container">
          <div className="pricing-card">
            <div className="pricing-badge">One Simple Price</div>
            <div className="pricing-amount">
              <span className="price-dollar">$</span>
              <span className="price-number">59</span>
            </div>
            <p className="pricing-desc">Complete manuscript formatting — one book</p>
            <ul className="pricing-list">
              {pricingItems.map(item => (
                <li key={item}><CheckCircle size={17} strokeWidth={2} /><span>{item}</span></li>
              ))}
            </ul>
            <button className="btn-gold" onClick={() => navigate('/submit')}>
              Format My Manuscript — $59
              <ChevronRight size={20} />
            </button>
            <p className="pricing-secure">
              <Shield size={14} />
              Secure payment &nbsp;·&nbsp; Download instantly &nbsp;·&nbsp; No subscription
            </p>
          </div>
        </div>
      </section>

      <section className="epub-pricing" id="epub-pricing">
        <div className="container">
          <div className="section-header">
            <h2>Convert Your Book to EPUB</h2>
            <p>Kindle-ready ebook — properly structured with chapters and a table of contents</p>
          </div>
          <div className="pricing-card">
            <div className="pricing-badge">EPUB Converter</div>
            <div className="pricing-amount">
              <span className="price-dollar">$</span>
              <span className="price-number">9</span>
              <span className="price-cents">.99</span>
            </div>
            <p className="pricing-desc">Complete EPUB conversion — one book</p>
            <ul className="pricing-list">
              {epubPricingItems.map(item => (
                <li key={item}><CheckCircle size={17} strokeWidth={2} /><span>{item}</span></li>
              ))}
            </ul>
            <button className="btn-gold" onClick={() => navigate('/epub-convert')}>
              Convert to EPUB — $9.99
              <ChevronRight size={20} />
            </button>
            <p className="pricing-secure">
              <Shield size={14} />
              Secure payment &nbsp;·&nbsp; Download instantly &nbsp;·&nbsp; No subscription
            </p>
          </div>
        </div>
      </section>

      <section className="faq">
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

      <footer className="footer">
        <div className="container">
          <div className="footer-inner">
            <div className="logo">
              <BookOpen size={20} strokeWidth={1.8} />
              <div className="logo-text">
                <span>KDP Now App</span>
                <span className="logo-tagline">Presented by Grandma Mac</span>
              </div>
            </div>
            <p>Helping authors publish with confidence.</p>
            <div className="footer-also-try">
              <a href="/cover-home" className="btn-cover-nav">
                <Star size={14} />
                Cover Designer — $49
              </a>
              <a href="/epub-convert" className="btn-cover-nav">
                <Smartphone size={14} />
                EPUB Converter — $9.99
              </a>
            </div>
          </div>
        </div>
      </footer>

      {letterOpen && (
        <div className="letter-modal-overlay" onClick={() => setLetterOpen(false)}>
          <div className="letter-modal" onClick={e => e.stopPropagation()}>
            <button className="letter-modal-close" onClick={() => setLetterOpen(false)}>
              <X size={20} />
            </button>
            <div className="grandma-note-wrapper">
              <div className="grandma-note-photo-col">
                <img src="/IMG_0181_1.jpg" alt="Grandma Mac" />
                <p className="grandma-note-caption">Grandma Mac</p>
              </div>
              <div className="grandma-letter">
                <div className="grandma-letter-header">
                  <span className="grandma-letter-label">A Note From Grandma Mac</span>
                </div>
                <div className="grandma-letter-lines">
                  <p className="grandma-letter-greeting">Dear Friend,</p>
                  <p>I just wanted to write my books and tell my stories. Instead, I found myself overwhelmed by formatting, publishing, websites, passwords, and technology that seemed far more complicated than it needed to be.</p>
                  <p>That's why I created the KDP Now App. It provides simple, step-by-step instructions that guide you through the publishing process from start to finish. No confusing technical language. No guessing what to do next.</p>
                  <p className="grandma-letter-sign">With love,<br />Grandma Mac</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const deliverables = [
  { icon: <AlignLeft size={22} strokeWidth={1.5} />,    title: 'Correct Margins',          desc: 'KDP-compliant margins applied to every page — inside, outside, top, and bottom — based on your trim size.' },
  { icon: <Type size={22} strokeWidth={1.5} />,          title: 'Proper Font & Spacing',    desc: 'Body text set in a KDP-approved font at the correct size with 1.5× line spacing for comfortable reading.' },
  { icon: <FileText size={22} strokeWidth={1.5} />,      title: 'Chapter Headings',         desc: 'Chapter titles styled consistently with proper spacing before and after, matching KDP conventions.' },
  { icon: <BookOpen size={22} strokeWidth={1.5} />,      title: 'Page Breaks',              desc: 'Each chapter starts on a new page. Front matter and back matter are separated cleanly.' },
  { icon: <Download size={22} strokeWidth={1.5} />,      title: 'DOCX Delivery',            desc: 'You receive a fully formatted DOCX file ready to upload directly to Amazon KDP interior uploader.' },
  { icon: <CheckCircle size={22} strokeWidth={1.5} />,   title: 'KDP Spec Verified',        desc: 'Every setting double-checked against Amazon KDP interior formatting requirements before delivery.' },
]

const pricingItems = [
  'KDP-correct margins for your trim size',
  'Approved font and line spacing',
  'Consistent chapter heading styles',
  'Proper page breaks throughout',
  'Front and back matter formatting',
  'Delivered as a ready-to-upload DOCX',
]

const epubPricingItems = [
  'Kindle-ready .epub file',
  'Auto-generated table of contents',
  'Properly structured chapters',
  'Clean ebook typography & styling',
  'Front & back matter included',
  'Metadata embedded (author, title, ISBN)',
]

const faqs = [
  { q: 'What file formats do you accept?', a: 'We accept DOCX (Microsoft Word) and TXT files. DOCX gives the best results since it preserves your structure.' },
  { q: 'How long does formatting take?', a: 'Most manuscripts are formatted and ready to download within a few minutes of payment.' },
  { q: 'What trim sizes do you support?', a: 'We support the four most common KDP paperback sizes: 5×8, 5.5×8.5, 6×9, and 8.5×11 inches.' },
  { q: 'Will my content be changed?', a: 'No. We only change formatting — margins, fonts, spacing, headings, and page breaks. Your words stay exactly as you wrote them.' },
  { q: 'Can I use the file directly on KDP?', a: 'Yes. The formatted DOCX is ready to upload to the Amazon KDP interior uploader without any additional work.' },
  { q: 'Do you offer cover design too?', a: 'Yes! KDP Now also offers a complete cover designer for $49. Click "Cover Designer" in the header to learn more.' },
]
