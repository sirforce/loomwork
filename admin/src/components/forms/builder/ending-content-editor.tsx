'use client';

/**
 * The rich-text editor for an ending's content (spec 080): the editor the content screens use, limited to what
 * an ending may hold (bold, italic, underline, links, lists, headings 3 and 4, quotes). What it writes is
 * checked with `endingBodyProblems`; content with a problem is shown with the problem and not kept, because the
 * API refuses to save it.
 */
import { useEffect, useRef, useState } from 'react';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import { Bold, Heading3, Italic, Link as LinkIcon, List, ListOrdered, Quote } from 'lucide-react';
import { endingBodyProblems, isEndingHref, type FormDefinition } from '@loomwork-cms/forms';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MergeTagPicker } from '../merge-tag-picker';
import { cn } from '@/lib/utils';

/** A link that only has an address: no target, rel or class is read from pasted content or written. */
const EndingLink = Link.extend({
  addAttributes() {
    return { href: { default: null, parseHTML: (el: HTMLElement) => el.getAttribute('href') } };
  },
});

export function endingEditorExtensions() {
  return [
    StarterKit.configure({ heading: { levels: [3, 4] }, code: false, codeBlock: false, strike: false, horizontalRule: false, link: false }),
    EndingLink.configure({
      openOnClick: false,
      autolink: false,
      HTMLAttributes: { target: null, rel: null, class: null },
      // The same rule as the allowlist: http(s), mailto, tel or a path with one slash, and no variable
      isAllowedUri: (url) => isEndingHref(url) && !/[{}]/.test(url),
    }),
  ];
}

/** What the editor holds, as an ending's `body`: empty paragraphs at the end are left out, and nothing is ''. */
export function endingEditorHtml(editor: Pick<Editor, 'getHTML' | 'isEmpty'>): string {
  if (editor.isEmpty) return '';
  let html = editor.getHTML();
  while (html.endsWith('<p></p>')) html = html.slice(0, -7);
  return html;
}

function Tool({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Button type="button" variant={active ? 'secondary' : 'ghost'} size="icon" className="h-11 w-11 shrink-0" aria-label={label} aria-pressed={active ?? false} title={label} disabled={disabled} onClick={onClick}>
      {children}
    </Button>
  );
}

interface Props {
  id: string;
  /** The ending's `body`, or '' */
  value: string;
  onChange: (html: string) => void;
  definition: FormDefinition;
}

export function EndingContentEditor({ id, value, onChange, definition }: Props) {
  // What this editor last wrote or was given: a different `value` came from outside (undo, another ending)
  const known = useRef(value);
  const [problems, setProblems] = useState<string[]>(() => endingBodyProblems(value));
  const [held, setHeld] = useState(false);
  const [linking, setLinking] = useState(false);
  const [href, setHref] = useState('');
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const editor = useEditor({
    // Required under Next.js SSR to avoid hydration mismatches
    immediatelyRender: false,
    extensions: endingEditorExtensions(),
    content: value,
    editorProps: { attributes: { id, role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Content', class: 'min-h-[120px] px-3 py-2 text-sm outline-none' } },
    onUpdate: ({ editor: e }) => {
      const html = endingEditorHtml(e);
      const found = endingBodyProblems(html);
      setProblems(found);
      setHeld(found.length > 0);
      if (found.length) return;
      known.current = html;
      onChangeRef.current(html);
    },
  });

  useEffect(() => {
    if (!editor || value === known.current) return;
    known.current = value;
    setProblems(endingBodyProblems(value));
    setHeld(false);
    editor.commands.setContent(value, { emitUpdate: false });
  }, [editor, value]);

  const hrefError = href && (/[{}]/.test(href) ? "A link's address cannot hold a variable" : !isEndingHref(href.trim()) ? 'Use an http(s), mailto or tel address, or a path that starts with one /' : undefined);
  const openLink = () => {
    setHref((editor?.getAttributes('link').href as string | undefined) ?? '');
    setLinking(true);
  };
  const applyLink = () => {
    if (!editor || hrefError) return;
    const chain = editor.chain().focus().extendMarkRange('link');
    if (href.trim()) chain.setLink({ href: href.trim() }).run();
    else chain.unsetLink().run();
    setLinking(false);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-end justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          Content
        </label>
        <MergeTagPicker definition={definition} onInsert={(tag) => editor?.chain().focus().insertContent(tag).run()} label="Insert merge tag into Content" />
      </div>
      <div className={cn('overflow-hidden rounded-md border border-input bg-background focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2', problems.length > 0 && 'border-destructive')}>
        <div className="flex flex-wrap gap-0.5 border-b bg-muted/30 p-1" role="toolbar" aria-label="Formatting">
          <Tool label="Bold" active={editor?.isActive('bold')} disabled={!editor} onClick={() => editor?.chain().focus().toggleBold().run()}>
            <Bold className="h-4 w-4" />
          </Tool>
          <Tool label="Italic" active={editor?.isActive('italic')} disabled={!editor} onClick={() => editor?.chain().focus().toggleItalic().run()}>
            <Italic className="h-4 w-4" />
          </Tool>
          <Tool label="Link" active={editor?.isActive('link')} disabled={!editor} onClick={openLink}>
            <LinkIcon className="h-4 w-4" />
          </Tool>
          <Tool label="Bullet list" active={editor?.isActive('bulletList')} disabled={!editor} onClick={() => editor?.chain().focus().toggleBulletList().run()}>
            <List className="h-4 w-4" />
          </Tool>
          <Tool label="Numbered list" active={editor?.isActive('orderedList')} disabled={!editor} onClick={() => editor?.chain().focus().toggleOrderedList().run()}>
            <ListOrdered className="h-4 w-4" />
          </Tool>
          <Tool label="Heading" active={editor?.isActive('heading', { level: 3 })} disabled={!editor} onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}>
            <Heading3 className="h-4 w-4" />
          </Tool>
          <Tool label="Quote" active={editor?.isActive('blockquote')} disabled={!editor} onClick={() => editor?.chain().focus().toggleBlockquote().run()}>
            <Quote className="h-4 w-4" />
          </Tool>
        </div>
        {linking && (
          <div className="space-y-1.5 border-b p-2">
            <label htmlFor={`${id}-href`} className="text-xs font-medium">
              Link address
            </label>
            <div className="flex gap-2">
              <Input
                id={`${id}-href`}
                type="text"
                inputMode="url"
                autoFocus
                value={href}
                onChange={(e) => setHref(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyLink();
                  }
                  if (e.key === 'Escape') setLinking(false);
                }}
                placeholder="https://example.com or /page"
                aria-invalid={hrefError ? true : undefined}
                aria-describedby={hrefError ? `${id}-href-error` : undefined}
                className="h-11"
              />
              <Button type="button" className="h-11" onClick={applyLink} disabled={Boolean(hrefError)}>
                {href.trim() ? 'Apply' : 'Remove'}
              </Button>
            </div>
            {hrefError && (
              <p id={`${id}-href-error`} className="text-xs font-medium text-destructive">
                {hrefError}
              </p>
            )}
          </div>
        )}
        <EditorContent
          editor={editor}
          className="[&_.ProseMirror]:min-h-[120px] [&_a]:text-primary [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_h3]:text-lg [&_h3]:font-semibold [&_h4]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-5"
        />
      </div>
      {problems.length > 0 && (
        <div role="alert" className="text-xs font-medium text-destructive">
          {held && <p>This content is not kept until the following is fixed:</p>}
          {problems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}
    </div>
  );
}
