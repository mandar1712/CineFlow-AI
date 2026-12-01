import { useRef, useState } from 'react'
import Icon from '../../components/Icon.jsx'

function hasFiles(event) {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files')
}

/** Click-or-drop file target. Ignores internal drags (such as photo reordering). */
export default function DropZone({ accept, multiple = false, onFiles, icon = 'upload', title, hint, compact = false, disabled = false }) {
  const inputRef = useRef(null)
  const [dragging, setDragging] = useState(false)

  function openPicker() {
    if (!disabled) inputRef.current?.click()
  }

  return (
    <div
      className={`dropzone ${compact ? 'dropzone--compact' : ''} ${dragging ? 'dropzone--active' : ''} ${disabled ? 'dropzone--disabled' : ''}`}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      onClick={openPicker}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          openPicker()
        }
      }}
      onDragEnter={(event) => {
        if (!hasFiles(event) || disabled) return
        event.preventDefault()
        setDragging(true)
      }}
      onDragOver={(event) => {
        if (!hasFiles(event) || disabled) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false)
      }}
      onDrop={(event) => {
        if (!hasFiles(event) || disabled) return
        event.preventDefault()
        setDragging(false)
        const files = Array.from(event.dataTransfer.files)
        if (files.length) onFiles(multiple ? files : files.slice(0, 1))
      }}
    >
      <span className="dropzone__icon">
        <Icon name={icon} size={compact ? 18 : 22} />
      </span>
      <span className="dropzone__text">
        <span className="dropzone__title">{title}</span>
        {hint ? <span className="dropzone__hint">{hint}</span> : null}
      </span>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (files.length) onFiles(files)
        }}
      />
    </div>
  )
}

/** A button that opens a file picker. */
export function FilePickerButton({ accept, multiple = false, onFiles, children, className = 'btn', disabled = false }) {
  const inputRef = useRef(null)
  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={() => inputRef.current?.click()}>
        {children}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (files.length) onFiles(files)
        }}
      />
    </>
  )
}
