import Icon from './Icon.jsx'

/** A radio group rendered as selectable cards. `renderVisual` adds optional artwork per option. */
export default function OptionCards({ label, options, value, onChange, renderVisual, columns }) {
  return (
    <div
      className="option-grid"
      role="radiogroup"
      aria-label={label}
      style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={option.id === value}
          className="option-card"
          onClick={() => onChange(option.id)}
        >
          {renderVisual ? renderVisual(option) : null}
          <span className="option-card__title">{option.label}</span>
          {option.description ? <span className="option-card__desc">{option.description}</span> : null}
          <span className="option-card__check">
            <Icon name="check" size={12} strokeWidth={2.4} />
          </span>
        </button>
      ))}
    </div>
  )
}
