'use client'

import Placeholder from '@tiptap/extension-placeholder'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { useEffect, useRef, useState } from 'react'

type Props = {
  id: string
  value: string
  onChange: (html: string) => void
  resetKey: number
  variables?: string[]
}

export function RichEditor({ id, value, onChange, resetKey, variables = [] }: Props) {
  const latest = useRef(value)
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkUrl, setLinkUrl] = useState('')

  useEffect(() => {
    latest.current = value
  })

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        code: false,
        codeBlock: false,
        horizontalRule: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
      }),
      Placeholder.configure({ placeholder: 'Write your message' }),
    ],
    content: value,
    editorProps: { attributes: { id, class: 'rte__area input', role: 'textbox' } },
    onUpdate: ({ editor: e }) => onChange(e.isEmpty ? '' : e.getHTML()),
  })

  useEffect(() => {
    editor?.commands.setContent(latest.current, { emitUpdate: false })
  }, [resetKey, editor])

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e?.isActive('bold'),
      italic: e?.isActive('italic'),
      underline: e?.isActive('underline'),
      strike: e?.isActive('strike'),
      bullet: e?.isActive('bulletList'),
      ordered: e?.isActive('orderedList'),
      quote: e?.isActive('blockquote'),
      link: e?.isActive('link'),
      heading: [1, 2, 3].find((l) => e?.isActive('heading', { level: l })) ?? 0,
      canUndo: e?.can().undo(),
      canRedo: e?.can().redo(),
    }),
  })

  if (!editor || !state) return <div className="rte" />
  const chain = () => editor.chain().focus()

  const btn = (
    label: string,
    title: string,
    run: () => void,
    active?: boolean,
    style?: React.CSSProperties,
    disabled?: boolean,
  ) => (
    <button
      type="button"
      className={`rte__btn${active ? ' rte__btn--on' : ''}`}
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      style={style}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      {label}
    </button>
  )

  const applyLink = () => {
    const url = linkUrl.trim()
    if (!url) chain().extendMarkRange('link').unsetLink().run()
    else if (/^(https?:\/\/|mailto:)/i.test(url) || /^[\w.-]+\.[a-z]{2,}/i.test(url))
      chain()
        .extendMarkRange('link')
        .setLink({ href: /^(https?:|mailto:)/i.test(url) ? url : `https://${url}` })
        .run()
    setLinkOpen(false)
  }

  const insertVariable = (name: string) => {
    if (name === '__custom') {
      const custom = window.prompt('Variable name (letters, numbers, spaces)')
      name = (custom || '').trim().toLowerCase()
      if (!/^[a-z][\w ]{0,30}$/.test(name)) return
    }
    if (name) chain().insertContent(`{{${name}}}`).run()
  }

  return (
    <div className="rte">
      <div className="rte__bar" role="toolbar" aria-label="Formatting">
        <select
          className="rte__select"
          aria-label="Text style"
          value={state.heading}
          onChange={(e) => {
            const level = Number(e.target.value)
            if (level)
              chain()
                .setHeading({ level: level as 1 | 2 | 3 })
                .run()
            else chain().setParagraph().run()
          }}
        >
          <option value={0}>Paragraph</option>
          <option value={1}>Heading 1</option>
          <option value={2}>Heading 2</option>
          <option value={3}>Heading 3</option>
        </select>
        <span className="rte__sep" aria-hidden />
        {btn('B', 'Bold', () => chain().toggleBold().run(), state.bold, { fontWeight: 700 })}
        {btn('I', 'Italic', () => chain().toggleItalic().run(), state.italic, {
          fontStyle: 'italic',
        })}
        {btn('U', 'Underline', () => chain().toggleUnderline().run(), state.underline, {
          textDecoration: 'underline',
        })}
        {btn('S', 'Strikethrough', () => chain().toggleStrike().run(), state.strike, {
          textDecoration: 'line-through',
        })}
        <span className="rte__sep" aria-hidden />
        {btn('•', 'Bulleted list', () => chain().toggleBulletList().run(), state.bullet)}
        {btn('1.', 'Numbered list', () => chain().toggleOrderedList().run(), state.ordered)}
        {btn('”', 'Quote', () => chain().toggleBlockquote().run(), state.quote)}
        <span className="rte__sep" aria-hidden />
        {btn(
          'Link',
          'Insert link',
          () => {
            setLinkUrl(editor.getAttributes('link').href || '')
            setLinkOpen((o) => !o)
          },
          state.link,
        )}
        {btn('Tx', 'Clear formatting', () => chain().unsetAllMarks().clearNodes().run())}
        {btn('↶', 'Undo', () => chain().undo().run(), false, undefined, !state.canUndo)}
        {btn('↷', 'Redo', () => chain().redo().run(), false, undefined, !state.canRedo)}
        <span className="rte__sep" aria-hidden />
        <select
          className="rte__select"
          aria-label="Insert variable"
          value=""
          onChange={(e) => {
            insertVariable(e.target.value)
            e.target.value = ''
          }}
        >
          <option value="">{'{{ }}'} Variable</option>
          {variables.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
          <option value="__custom">New variable…</option>
        </select>
      </div>
      {linkOpen && (
        <div className="rte__link">
          <input
            className="input"
            aria-label="Link address"
            placeholder="https://…"
            autoFocus
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                applyLink()
              }
              if (e.key === 'Escape') setLinkOpen(false)
            }}
          />
          <button type="button" className="btn" onClick={applyLink}>
            {linkUrl.trim() ? 'Apply' : 'Remove link'}
          </button>
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  )
}
