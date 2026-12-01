import { SPEEDS, STYLES, SYNC_MODES, TRANSITIONS } from '../../../shared/constants.js'
import Icon from '../../components/Icon.jsx'
import OptionCards from '../../components/OptionCards.jsx'

function StyleSwatch({ option }) {
  return <span className={`style-swatch style-swatch--${option.id}`} aria-hidden="true" />
}

/** Small looping illustration of each transition type, shown on hover/selection. */
function TransitionDemo({ option }) {
  return (
    <span className={`transition-demo transition-demo--${option.id}`} aria-hidden="true">
      <span className="transition-demo__a" />
      <span className="transition-demo__b" />
    </span>
  )
}

function SpeedBars({ option }) {
  const heights = { slow: [4, 4, 4, 4], medium: [5, 8, 5, 8], fast: [10, 12, 10, 12], dynamic: [3, 7, 12, 6] }[option.id]
  return (
    <span className="speed-bars" aria-hidden="true">
      {heights.map((h, i) => (
        <span key={i} style={{ height: h + 4 }} />
      ))}
    </span>
  )
}

/** Structured editing-style settings. Shared by the workflow and the Settings defaults. */
export default function StyleFields({ director, onChange, showSyncNote = true }) {
  return (
    <div className="style-fields">
      <section className="field-block">
        <div className="field-block__head">
          <h3>Style</h3>
          <span className="muted small">Sets the overall mood and default motion.</span>
        </div>
        <OptionCards
          label="Style"
          options={STYLES}
          value={director.style}
          onChange={(style) => onChange({ style })}
          renderVisual={(option) => <StyleSwatch option={option} />}
        />
      </section>

      <section className="field-block">
        <div className="field-block__head">
          <h3>Speed</h3>
          <span className="muted small">How long photos stay on screen.</span>
        </div>
        <OptionCards
          label="Speed"
          columns={4}
          options={SPEEDS}
          value={director.speed}
          onChange={(speed) => onChange({ speed })}
          renderVisual={(option) => <SpeedBars option={option} />}
        />
      </section>

      <section className="field-block">
        <div className="field-block__head">
          <h3>Transitions</h3>
          <span className="muted small">The illustration shows the idea; real effects are rendered by FFmpeg in Phase 5.</span>
        </div>
        <OptionCards
          label="Transitions"
          columns={5}
          options={TRANSITIONS}
          value={director.transitions}
          onChange={(transitions) => onChange({ transitions })}
          renderVisual={(option) => <TransitionDemo option={option} />}
        />
      </section>

      <section className="field-block">
        <div className="field-block__head">
          <h3>Music synchronization</h3>
        </div>
        <OptionCards
          label="Music synchronization"
          columns={3}
          options={SYNC_MODES}
          value={director.syncMode}
          onChange={(syncMode) => onChange({ syncMode })}
        />
        {showSyncNote ? (
          <div className="notice notice--info">
            <Icon name="info" size={16} />
            <div className="notice__body">
              Beat detection arrives in Phase 4. Until then this choice is saved with the project and will be applied once beats
              can be detected.
            </div>
          </div>
        ) : null}
      </section>
    </div>
  )
}
