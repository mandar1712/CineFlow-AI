export function BrandMark({ size = 30 }) {
  return (
    <svg className="brand__mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="cf-mark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f6cf9f" />
          <stop offset="1" stopColor="#c9853f" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="30" height="30" rx="9" fill="#141417" stroke="rgba(255,255,255,0.09)" />
      <path d="M8 11.5h10.5a3.5 3.5 0 0 1 0 7H13a3.5 3.5 0 0 0 0 7" fill="none" stroke="url(#cf-mark)" strokeWidth="2.4" strokeLinecap="round" />
      <path d="m20.5 6.5 4.5 3-4.5 3z" fill="url(#cf-mark)" />
    </svg>
  )
}

export default function Brand() {
  return (
    <a className="brand" href="#/" aria-label="CineFlow AI — Dashboard">
      <BrandMark />
      <span className="brand__name">
        CineFlow<span>AI</span>
      </span>
    </a>
  )
}
