import { Link } from "react-router"

const LINK = "underline hover:text-ink"

export function Footer() {
  return (
    <footer className="px-6 py-8 text-center text-[13px] text-soft">
      <p className="mb-2 flex flex-wrap justify-center gap-x-5 gap-y-1">
        <Link to="/glossary" className={LINK}>What the stats mean</Link>
        <Link to="/ratings" className={LINK}>How the ratings work</Link>
        <Link to="/privacy" className={LINK}>Privacy</Link>
      </p>
      <p>Unofficial project, not affiliated with or endorsed by the NBA.</p>
      <p className="mt-1">Contact: <a className={LINK} href="mailto:thestatsmerchant.contact@gmail.com">thestatsmerchant.contact@gmail.com</a></p>
      <a href="https://x.com/ThStatsMerchant" target="_blank" rel="noopener" aria-label="TheStatsMerchant on X"
        className="mx-auto mt-4 flex size-11 items-center justify-center rounded-full bg-ink text-ground hover:bg-accent hover:text-on-accent">
        <svg viewBox="0 0 24 24" aria-hidden className="size-[18px]" fill="currentColor">
          <path d="M18.244 2.250h3.308l-7.227 8.260 8.502 11.240H16.170l-5.214-6.817L4.990 21.750H1.680l7.730-8.835L1.254 2.250H8.080l4.713 6.231zm-1.161 17.520h1.833L7.084 4.126H5.117z" />
        </svg>
      </a>
    </footer>
  )
}
