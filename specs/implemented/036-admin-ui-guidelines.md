# 036 - Admin UI Guidelines

## Dependencies
- 020-admin-ui-architecture
- 025-content-management-ui

## Overview

Establish comprehensive UI/UX guidelines for the Admin UI, including proper input types, responsive design, rich text editing with Tiptap, and modern design principles. The interface should be intuitive, accessible, and provide an excellent experience across all devices.

## Design Principles

### Core Principles

1. **Clarity**: Every element has a clear purpose; no clutter
2. **Efficiency**: Common tasks require minimal clicks
3. **Consistency**: Patterns repeat predictably across the interface
4. **Feedback**: Actions have immediate, clear responses
5. **Accessibility**: WCAG 2.1 AA compliant
6. **Responsiveness**: Full functionality on mobile, tablet, and desktop

### Visual Language

```typescript
// Design tokens
const designTokens = {
  // Spacing scale (4px base)
  spacing: {
    xs: '4px',
    sm: '8px',
    md: '16px',
    lg: '24px',
    xl: '32px',
    '2xl': '48px',
  },

  // Typography
  fontSize: {
    xs: '12px',
    sm: '14px',
    base: '16px',
    lg: '18px',
    xl: '20px',
    '2xl': '24px',
    '3xl': '30px',
  },

  // Border radius
  radius: {
    sm: '4px',
    md: '6px',
    lg: '8px',
    xl: '12px',
    full: '9999px',
  },

  // Transitions
  transition: {
    fast: '150ms ease',
    normal: '200ms ease',
    slow: '300ms ease',
  },
};
```

## Input Types & Validation

### Text Inputs

```typescript
// src/components/ui/input-field.tsx

interface InputFieldProps {
  type: InputType;
  name: string;
  label: string;
  description?: string;
  placeholder?: string;
  required?: boolean;
  maxLength?: number;
  pattern?: string;
  autoComplete?: string;
  inputMode?: 'text' | 'email' | 'tel' | 'url' | 'numeric' | 'decimal';
}

type InputType =
  | 'text'
  | 'email'
  | 'url'
  | 'tel'
  | 'password'
  | 'number'
  | 'date'
  | 'datetime-local'
  | 'time'
  | 'search';
```

### Input Type Mapping

| Field Purpose | HTML Type | Input Mode | Auto-Complete | Keyboard (Mobile) |
|---------------|-----------|------------|---------------|-------------------|
| Name | text | text | name | Standard |
| Email | email | email | email | Email (@, .com) |
| Phone | tel | tel | tel | Phone (numbers, +, -) |
| URL | url | url | url | URL (/, .com) |
| Password | password | text | current-password | Standard |
| Number | text | numeric | off | Number pad |
| Decimal | text | decimal | off | Decimal pad |
| Date | date | - | - | Date picker |
| Search | search | search | off | Search (with submit) |

### Implementation

```typescript
// src/components/form/smart-input.tsx

export function SmartInput({ field, form }: SmartInputProps) {
  const inputProps = getInputProps(field.type);

  return (
    <div className="space-y-2">
      <Label htmlFor={field.name} className="flex items-center gap-1">
        {field.label}
        {field.required && <span className="text-red-500">*</span>}
      </Label>

      <div className="relative">
        <Input
          id={field.name}
          type={inputProps.type}
          inputMode={inputProps.inputMode}
          autoComplete={inputProps.autoComplete}
          pattern={inputProps.pattern}
          maxLength={field.maxLength}
          placeholder={field.placeholder}
          aria-describedby={field.description ? `${field.name}-desc` : undefined}
          aria-invalid={form.errors[field.name] ? 'true' : undefined}
          className={cn(
            'w-full',
            field.prefix && 'pl-8',
            field.suffix && 'pr-8'
          )}
          {...form.register(field.name, {
            required: field.required && 'This field is required',
            maxLength: field.maxLength && {
              value: field.maxLength,
              message: `Maximum ${field.maxLength} characters`,
            },
            pattern: field.pattern && {
              value: new RegExp(field.pattern),
              message: field.patternMessage || 'Invalid format',
            },
          })}
        />

        {field.suffix && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">
            {field.suffix}
          </span>
        )}

        {field.maxLength && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
            {form.watch(field.name)?.length || 0}/{field.maxLength}
          </span>
        )}
      </div>

      {field.description && (
        <p id={`${field.name}-desc`} className="text-sm text-muted-foreground">
          {field.description}
        </p>
      )}

      {form.errors[field.name] && (
        <p className="text-sm text-red-500" role="alert">
          {form.errors[field.name].message}
        </p>
      )}
    </div>
  );
}

function getInputProps(type: FieldType) {
  switch (type) {
    case 'email':
      return {
        type: 'email',
        inputMode: 'email' as const,
        autoComplete: 'email',
        pattern: '[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}$',
      };
    case 'url':
      return {
        type: 'url',
        inputMode: 'url' as const,
        autoComplete: 'url',
        pattern: 'https?://.+',
      };
    case 'phone':
      return {
        type: 'tel',
        inputMode: 'tel' as const,
        autoComplete: 'tel',
      };
    case 'number':
      return {
        type: 'text',  // text allows better control
        inputMode: 'numeric' as const,
        autoComplete: 'off',
        pattern: '[0-9]*',
      };
    case 'decimal':
      return {
        type: 'text',
        inputMode: 'decimal' as const,
        autoComplete: 'off',
        pattern: '[0-9]*\\.?[0-9]*',
      };
    default:
      return {
        type: 'text',
        inputMode: 'text' as const,
      };
  }
}
```

## Field Length Limits

| Field Type | Recommended Max | Hard Limit | Notes |
|------------|-----------------|------------|-------|
| Title/Name | 100 | 255 | Show counter after 80 |
| Slug | 100 | 255 | Auto-generate from title |
| Short Description | 200 | 500 | Meta description length |
| Email | 254 | 254 | RFC 5321 limit |
| URL | 500 | 2048 | Browser limit |
| Phone | 20 | 50 | International format |
| Short Text | 500 | 1000 | Single line |
| Long Text | 5000 | 10000 | Multi-line, no HTML |
| Rich Text | 50000 | 100000 | HTML content |
| JSON | 50000 | 100000 | Structured data |

## Rich Text Editor (Tiptap)

### Configuration

```typescript
// src/components/editor/rich-text-editor.tsx

import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import TextAlign from '@tiptap/extension-text-align';
import Underline from '@tiptap/extension-underline';
import Superscript from '@tiptap/extension-superscript';
import Subscript from '@tiptap/extension-subscript';
import Highlight from '@tiptap/extension-highlight';
import Typography from '@tiptap/extension-typography';
import CharacterCount from '@tiptap/extension-character-count';

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  maxLength?: number;
  features?: EditorFeature[];
  className?: string;
}

type EditorFeature =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strike'
  | 'code'
  | 'heading'
  | 'bulletList'
  | 'orderedList'
  | 'blockquote'
  | 'codeBlock'
  | 'link'
  | 'image'
  | 'table'
  | 'textAlign'
  | 'highlight'
  | 'subscript'
  | 'superscript';

const defaultFeatures: EditorFeature[] = [
  'bold', 'italic', 'underline', 'strike',
  'heading', 'bulletList', 'orderedList',
  'blockquote', 'link', 'image',
];

export function RichTextEditor({
  value,
  onChange,
  placeholder = 'Start writing...',
  maxLength,
  features = defaultFeatures,
  className,
}: RichTextEditorProps) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: features.includes('heading') ? { levels: [2, 3, 4] } : false,
        bulletList: features.includes('bulletList') ? {} : false,
        orderedList: features.includes('orderedList') ? {} : false,
        blockquote: features.includes('blockquote') ? {} : false,
        codeBlock: false,  // Use lowlight version instead
      }),
      Placeholder.configure({ placeholder }),
      ...(features.includes('link') ? [
        Link.configure({
          openOnClick: false,
          HTMLAttributes: { rel: 'noopener noreferrer' },
        }),
      ] : []),
      ...(features.includes('image') ? [
        Image.configure({
          HTMLAttributes: { loading: 'lazy' },
        }),
      ] : []),
      ...(features.includes('table') ? [
        Table.configure({ resizable: true }),
        TableRow,
        TableCell,
        TableHeader,
      ] : []),
      ...(features.includes('codeBlock') ? [
        CodeBlockLowlight.configure({
          lowlight,
        }),
      ] : []),
      ...(features.includes('textAlign') ? [
        TextAlign.configure({ types: ['heading', 'paragraph'] }),
      ] : []),
      ...(features.includes('underline') ? [Underline] : []),
      ...(features.includes('superscript') ? [Superscript] : []),
      ...(features.includes('subscript') ? [Subscript] : []),
      ...(features.includes('highlight') ? [Highlight] : []),
      Typography,
      ...(maxLength ? [
        CharacterCount.configure({ limit: maxLength }),
      ] : []),
    ],
    content: value,
    onUpdate: ({ editor }) => {
      onChange(editor.getHTML());
    },
  });

  return (
    <div className={cn('border rounded-lg overflow-hidden', className)}>
      <EditorToolbar editor={editor} features={features} />
      <EditorContent
        editor={editor}
        className="prose prose-sm max-w-none p-4 min-h-[200px] focus:outline-none"
      />
      {maxLength && editor && (
        <div className="px-4 py-2 border-t bg-muted/50 text-xs text-muted-foreground flex justify-between">
          <span>
            {editor.storage.characterCount.characters()} / {maxLength} characters
          </span>
          <button
            type="button"
            onClick={() => {/* Toggle HTML view */}}
            className="text-primary hover:underline"
          >
            Edit HTML
          </button>
        </div>
      )}
    </div>
  );
}
```

### Editor Toolbar

```typescript
// src/components/editor/editor-toolbar.tsx

export function EditorToolbar({ editor, features }: ToolbarProps) {
  if (!editor) return null;

  return (
    <div className="flex flex-wrap items-center gap-1 p-2 border-b bg-muted/30">
      {/* Text formatting */}
      <ToolbarGroup>
        {features.includes('bold') && (
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleBold().run()}
            active={editor.isActive('bold')}
            icon={<Bold className="h-4 w-4" />}
            tooltip="Bold (⌘B)"
          />
        )}
        {features.includes('italic') && (
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleItalic().run()}
            active={editor.isActive('italic')}
            icon={<Italic className="h-4 w-4" />}
            tooltip="Italic (⌘I)"
          />
        )}
        {features.includes('underline') && (
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleUnderline().run()}
            active={editor.isActive('underline')}
            icon={<UnderlineIcon className="h-4 w-4" />}
            tooltip="Underline (⌘U)"
          />
        )}
        {features.includes('strike') && (
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleStrike().run()}
            active={editor.isActive('strike')}
            icon={<Strikethrough className="h-4 w-4" />}
            tooltip="Strikethrough"
          />
        )}
      </ToolbarGroup>

      <ToolbarDivider />

      {/* Headings */}
      {features.includes('heading') && (
        <ToolbarGroup>
          <HeadingDropdown editor={editor} />
        </ToolbarGroup>
      )}

      <ToolbarDivider />

      {/* Lists */}
      <ToolbarGroup>
        {features.includes('bulletList') && (
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            active={editor.isActive('bulletList')}
            icon={<List className="h-4 w-4" />}
            tooltip="Bullet List"
          />
        )}
        {features.includes('orderedList') && (
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            active={editor.isActive('orderedList')}
            icon={<ListOrdered className="h-4 w-4" />}
            tooltip="Numbered List"
          />
        )}
      </ToolbarGroup>

      <ToolbarDivider />

      {/* Alignment */}
      {features.includes('textAlign') && (
        <ToolbarGroup>
          <AlignmentDropdown editor={editor} />
        </ToolbarGroup>
      )}

      <ToolbarDivider />

      {/* Insert */}
      <ToolbarGroup>
        {features.includes('link') && (
          <LinkButton editor={editor} />
        )}
        {features.includes('image') && (
          <ImageButton editor={editor} />
        )}
        {features.includes('table') && (
          <TableButton editor={editor} />
        )}
        {features.includes('blockquote') && (
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
            active={editor.isActive('blockquote')}
            icon={<Quote className="h-4 w-4" />}
            tooltip="Quote"
          />
        )}
        {features.includes('codeBlock') && (
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleCodeBlock().run()}
            active={editor.isActive('codeBlock')}
            icon={<Code className="h-4 w-4" />}
            tooltip="Code Block"
          />
        )}
      </ToolbarGroup>

      {/* Spacer */}
      <div className="flex-1" />

      {/* Actions */}
      <ToolbarGroup>
        <ToolbarButton
          onClick={() => editor.chain().focus().undo().run()}
          disabled={!editor.can().undo()}
          icon={<Undo className="h-4 w-4" />}
          tooltip="Undo (⌘Z)"
        />
        <ToolbarButton
          onClick={() => editor.chain().focus().redo().run()}
          disabled={!editor.can().redo()}
          icon={<Redo className="h-4 w-4" />}
          tooltip="Redo (⌘⇧Z)"
        />
      </ToolbarGroup>
    </div>
  );
}
```

### HTML Source View

```typescript
// src/components/editor/html-source-view.tsx

export function HtmlSourceView({ html, onChange, onClose }: Props) {
  const [source, setSource] = useState(html);
  const [isValid, setIsValid] = useState(true);

  const validateHtml = (value: string) => {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(value, 'text/html');
      const errors = doc.querySelectorAll('parsererror');
      setIsValid(errors.length === 0);
    } catch {
      setIsValid(false);
    }
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-4xl h-[80vh]">
        <DialogHeader>
          <DialogTitle>Edit HTML Source</DialogTitle>
        </DialogHeader>

        <div className="flex-1 overflow-hidden">
          <textarea
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              validateHtml(e.target.value);
            }}
            className={cn(
              'w-full h-full font-mono text-sm p-4 resize-none',
              'border rounded-lg focus:outline-none focus:ring-2',
              !isValid && 'border-red-500 focus:ring-red-500'
            )}
            spellCheck={false}
          />
        </div>

        {!isValid && (
          <p className="text-sm text-red-500">
            Invalid HTML detected. Please fix before saving.
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => { onChange(source); onClose(); }} disabled={!isValid}>
            Apply Changes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
```

## Responsive Design

### Breakpoints

```typescript
// Tailwind breakpoints
const breakpoints = {
  sm: '640px',   // Mobile landscape
  md: '768px',   // Tablet portrait
  lg: '1024px',  // Tablet landscape / small laptop
  xl: '1280px',  // Desktop
  '2xl': '1536px', // Large desktop
};
```

### Layout Patterns

```typescript
// src/components/layout/responsive-layout.tsx

export function DashboardLayout({ children }: Props) {
  return (
    <div className="min-h-screen bg-background">
      {/* Mobile header with hamburger */}
      <header className="lg:hidden sticky top-0 z-50 bg-background border-b">
        <div className="flex items-center justify-between px-4 py-3">
          <MobileMenuButton />
          <Logo />
          <UserMenu />
        </div>
      </header>

      <div className="flex">
        {/* Sidebar - hidden on mobile, slide-out drawer */}
        <aside className={cn(
          'fixed inset-y-0 left-0 z-40 w-64 bg-background border-r',
          'transform transition-transform lg:translate-x-0 lg:static',
          'lg:block',
          isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        )}>
          <Sidebar />
        </aside>

        {/* Mobile overlay */}
        {isMobileMenuOpen && (
          <div
            className="fixed inset-0 z-30 bg-black/50 lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          />
        )}

        {/* Main content */}
        <main className="flex-1 min-w-0">
          <div className="px-4 py-6 lg:px-8">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
```

### Content Grid

```typescript
// src/components/layout/content-grid.tsx

export function ContentGrid({ children }: Props) {
  return (
    <div className={cn(
      'grid gap-4',
      'grid-cols-1',           // Mobile: 1 column
      'sm:grid-cols-2',        // Tablet: 2 columns
      'lg:grid-cols-3',        // Desktop: 3 columns
      'xl:grid-cols-4'         // Large: 4 columns
    )}>
      {children}
    </div>
  );
}

export function FormLayout({ children }: Props) {
  return (
    <div className={cn(
      'grid gap-6',
      'grid-cols-1',           // Mobile: single column
      'lg:grid-cols-[1fr,320px]' // Desktop: main + sidebar
    )}>
      {children}
    </div>
  );
}
```

### Touch-Friendly Elements

```typescript
// Minimum touch target sizes
const touchTargets = {
  minimum: '44px',  // Apple HIG recommendation
  comfortable: '48px',
};

// Button sizing for mobile
export function ResponsiveButton({ children, ...props }: ButtonProps) {
  return (
    <Button
      className={cn(
        'min-h-[44px]',        // Touch-friendly height
        'px-4 py-2',
        'text-sm lg:text-base'
      )}
      {...props}
    >
      {children}
    </Button>
  );
}

// Touch-friendly list items
export function ListItem({ children, onClick }: Props) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'w-full min-h-[48px] px-4 py-3',
        'flex items-center gap-3',
        'text-left',
        'hover:bg-muted/50',
        'active:bg-muted',
        'transition-colors'
      )}
    >
      {children}
    </button>
  );
}
```

## Accessibility

### ARIA Patterns

```typescript
// Loading states
<div aria-busy="true" aria-live="polite">
  <Spinner />
  <span className="sr-only">Loading content...</span>
</div>

// Error messages
<div role="alert" aria-live="assertive">
  <p className="text-red-500">{errorMessage}</p>
</div>

// Form validation
<Input
  aria-invalid={hasError}
  aria-describedby={hasError ? `${name}-error` : `${name}-hint`}
/>
{hasError && (
  <p id={`${name}-error`} role="alert">
    {errorMessage}
  </p>
)}

// Dialogs
<Dialog>
  <DialogContent
    role="dialog"
    aria-modal="true"
    aria-labelledby="dialog-title"
    aria-describedby="dialog-description"
  >
    <DialogTitle id="dialog-title">Confirm Delete</DialogTitle>
    <p id="dialog-description">Are you sure?</p>
  </DialogContent>
</Dialog>
```

### Keyboard Navigation

```typescript
// Focus management
export function FocusTrap({ children }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const focusableElements = container.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    const first = focusableElements[0] as HTMLElement;
    const last = focusableElements[focusableElements.length - 1] as HTMLElement;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;

      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    container.addEventListener('keydown', handleKeyDown);
    first?.focus();

    return () => container.removeEventListener('keydown', handleKeyDown);
  }, []);

  return <div ref={containerRef}>{children}</div>;
}

// Keyboard shortcuts
export function useKeyboardShortcuts() {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Cmd/Ctrl + S = Save
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault();
        document.querySelector<HTMLButtonElement>('[data-save-button]')?.click();
      }

      // Escape = Close modal
      if (e.key === 'Escape') {
        document.querySelector<HTMLButtonElement>('[data-close-button]')?.click();
      }

      // Cmd/Ctrl + K = Command palette
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        openCommandPalette();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
}
```

### Color Contrast

```typescript
// Ensure sufficient contrast (4.5:1 for normal text, 3:1 for large text)
const colorContrast = {
  text: {
    primary: 'text-foreground',      // High contrast
    secondary: 'text-muted-foreground', // 4.5:1 minimum
    disabled: 'text-muted-foreground/60', // Use sparingly
  },
  background: {
    error: 'bg-red-50 dark:bg-red-950',
    warning: 'bg-yellow-50 dark:bg-yellow-950',
    success: 'bg-green-50 dark:bg-green-950',
    info: 'bg-blue-50 dark:bg-blue-950',
  },
};
```

## Loading & Error States

### Loading Skeletons

```typescript
// src/components/ui/skeleton.tsx

export function ContentListSkeleton() {
  return (
    <div className="space-y-4">
      {[1, 2, 3].map((i) => (
        <div key={i} className="border rounded-lg p-4 space-y-3">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
          <div className="flex gap-2">
            <Skeleton className="h-6 w-16 rounded-full" />
            <Skeleton className="h-6 w-20 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function FormSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-10 w-full" />
      </div>
      <div className="space-y-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-32 w-full" />
      </div>
      <Skeleton className="h-10 w-24" />
    </div>
  );
}
```

### Error Boundaries

```typescript
// src/components/error-boundary.tsx

export function ErrorBoundary({ children }: Props) {
  return (
    <ReactErrorBoundary
      fallbackRender={({ error, resetErrorBoundary }) => (
        <div className="flex flex-col items-center justify-center min-h-[400px] p-8">
          <AlertCircle className="h-12 w-12 text-red-500 mb-4" />
          <h2 className="text-xl font-semibold mb-2">Something went wrong</h2>
          <p className="text-muted-foreground text-center mb-4 max-w-md">
            {error.message || 'An unexpected error occurred'}
          </p>
          <div className="flex gap-2">
            <Button onClick={resetErrorBoundary}>Try Again</Button>
            <Button variant="outline" onClick={() => window.location.reload()}>
              Reload Page
            </Button>
          </div>
        </div>
      )}
    >
      {children}
    </ReactErrorBoundary>
  );
}
```

## Deliverables

1. Input type mapping and validation
2. Smart input components with proper HTML attributes
3. Field length configuration
4. Tiptap rich text editor with toolbar
5. HTML source view toggle
6. Responsive layout components
7. Touch-friendly element sizing
8. Accessibility patterns (ARIA, keyboard nav)
9. Loading skeletons
10. Error boundaries
11. Design token documentation

## Acceptance Criteria

- [ ] Email inputs show email keyboard on mobile
- [ ] Numeric inputs show number pad on mobile
- [ ] URL inputs show URL keyboard on mobile
- [ ] Rich text editor supports all common formatting
- [ ] HTML source can be edited directly
- [ ] Character counts shown for limited fields
- [ ] UI works on mobile (375px width)
- [ ] UI works on tablet (768px width)
- [ ] UI works on desktop (1280px+ width)
- [ ] Touch targets minimum 44px
- [ ] Keyboard navigation works throughout
- [ ] Screen reader compatible (ARIA labels)
- [ ] Color contrast meets WCAG 2.1 AA
- [ ] Loading states show skeletons
- [ ] Errors are handled gracefully
