# 025 - Content Management UI

## Dependencies
- 020-admin-ui-architecture
- 021-multi-tenant-schema
- 022-admin-authentication
- 004-pages-api
- 005-collections-api
- 006-blog-posts-api

## Overview

The content management interface for creating, editing, and managing Pages, Blog Posts, and Collections. All content operations go through the CMS API using the active environment's API keys.

## Content List Views

### Pages List

```
/content/pages

┌─────────────────────────────────────────────────────────────────┐
│ Pages                                          [+ Create Page]  │
├─────────────────────────────────────────────────────────────────┤
│ Page Types: [All ▾] Status: [All ▾] Search: [_____________]    │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ 📄 Homepage                                                 │ │
│ │    Single Page · Published · Updated 2 hours ago   [Edit]  │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ 📄 Acme Corp Case Study                                     │ │
│ │    case-studies · Published · Updated 1 day ago    [Edit]  │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ 📄 New Landing Page                             [Draft]     │ │
│ │    landing-pages · Draft · Updated 3 days ago      [Edit]  │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│ Showing 1-10 of 45                              [< 1 2 3 4 >]  │
└─────────────────────────────────────────────────────────────────┘
```

### Blog Posts List

```
/content/posts

┌─────────────────────────────────────────────────────────────────┐
│ Blog Posts                                      [+ Create Post] │
├─────────────────────────────────────────────────────────────────┤
│ Author: [All ▾] Category: [All ▾] Status: [All ▾] [Search...]  │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ 📝 Introducing Our New Feature                              │ │
│ │    Jane Smith · Product Updates · Jan 15, 2024              │ │
│ │    Published · 1.2k views                          [Edit]   │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

### Collections List

```
/content/collections

┌─────────────────────────────────────────────────────────────────┐
│ Collections                                                     │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ 👥 Team Members                                    25 items │ │
│ │    team-members                                   [Manage]  │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ 🏷️ Product Categories                             12 items │ │
│ │    product-categories                             [Manage]  │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

### Collection Items List

```
/content/collections/team-members

┌─────────────────────────────────────────────────────────────────┐
│ ← Collections                                                   │
│                                                                 │
│ Team Members                                    [+ Add Item]    │
├─────────────────────────────────────────────────────────────────┤
│ Search: [_____________]  Status: [All ▾]                       │
├─────────────────────────────────────────────────────────────────┤
│ ID    Name              Role         Department      Status     │
│ ────────────────────────────────────────────────────────────────│
│ 123   Jane Smith        CEO          Executive       Published  │
│ 124   John Doe          CTO          Executive       Published  │
│ 125   Sarah Johnson     Designer     Product         Draft      │
└─────────────────────────────────────────────────────────────────┘
```

## Content Editor

### Page Editor

```typescript
// src/app/(dashboard)/content/pages/[pageType]/[slug]/page.tsx

export default async function PageEditorPage({
  params,
}: {
  params: { pageType: string; slug: string };
}) {
  const session = await requireTenant();
  const page = await cmsApi.getPage(params.pageType, params.slug);
  const pageType = await cmsApi.getPageType(params.pageType);

  return (
    <PageEditorProvider page={page} pageType={pageType}>
      <PageEditor />
    </PageEditorProvider>
  );
}
```

### Editor Layout

```
┌─────────────────────────────────────────────────────────────────┐
│ ← Back to Pages                                                 │
│                                                                 │
│ Homepage                                                        │
│ Single Page · Last saved 2 minutes ago                         │
├────────────────────────────────────────────────┬────────────────┤
│                                                │                │
│  Fields                                        │ Sidebar        │
│  ────────────────────────────────              │ ───────────    │
│                                                │                │
│  Title *                                       │ Status         │
│  ┌────────────────────────────────────────┐   │ ○ Draft        │
│  │ Welcome to Acme                        │   │ ● Published    │
│  └────────────────────────────────────────┘   │                │
│                                                │ Locale         │
│  Hero Section (Component)                      │ [English ▾]    │
│  ┌────────────────────────────────────────┐   │                │
│  │ Headline                               │   │ ───────────    │
│  │ ┌──────────────────────────────────┐   │   │                │
│  │ │ Build Amazing Things             │   │   │ [Save Draft]   │
│  │ └──────────────────────────────────┘   │   │                │
│  │                                        │   │ [Publish]      │
│  │ Subheadline                            │   │                │
│  │ ┌──────────────────────────────────┐   │   │ ───────────    │
│  │ │ With our platform                │   │   │                │
│  │ └──────────────────────────────────┘   │   │ Last published │
│  │                                        │   │ Jan 15, 2024   │
│  │ CTA Button (Component)                 │   │ by Jane Smith  │
│  │ ┌──────────────────────────────────┐   │   │                │
│  │ │ Text: Get Started                │   │   │ [View Live →]  │
│  │ │ URL: /signup                     │   │   │                │
│  │ └──────────────────────────────────┘   │   │                │
│  └────────────────────────────────────────┘   │                │
│                                                │                │
│  Sections (Component Picker)                   │                │
│  ┌────────────────────────────────────────┐   │                │
│  │ ≡ Feature Block                   [×]  │   │                │
│  │   Title: Fast Performance              │   │                │
│  ├────────────────────────────────────────┤   │                │
│  │ ≡ Testimonial                     [×]  │   │                │
│  │   Quote: "Amazing product!"            │   │                │
│  ├────────────────────────────────────────┤   │                │
│  │       [+ Add Section]                  │   │                │
│  └────────────────────────────────────────┘   │                │
│                                                │                │
└────────────────────────────────────────────────┴────────────────┘
```

## Field Renderers

### Field Type Components

```typescript
// src/components/content/fields/index.ts

export const fieldRenderers: Record<FieldType, React.ComponentType<FieldProps>> = {
  short_text: ShortTextField,
  long_text: LongTextField,
  wysiwyg: WysiwygField,
  number: NumberField,
  date: DateField,
  dropdown: DropdownField,
  boolean: BooleanField,
  media: MediaField,
  reference: ReferenceField,
  component: ComponentField,
  component_picker: ComponentPickerField,
  repeater: RepeaterField,
};
```

### Short Text Field

```typescript
// src/components/content/fields/short-text-field.tsx

export function ShortTextField({ field, value, onChange, error }: FieldProps) {
  return (
    <div className="space-y-2">
      <Label>
        {field.name}
        {field.required && <span className="text-red-500 ml-1">*</span>}
      </Label>
      <Input
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder={field.placeholder}
        maxLength={field.maxLength}
      />
      {field.description && (
        <p className="text-sm text-muted-foreground">{field.description}</p>
      )}
      {error && <p className="text-sm text-red-500">{error}</p>}
    </div>
  );
}
```

### WYSIWYG Field

```typescript
// src/components/content/fields/wysiwyg-field.tsx

import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';

export function WysiwygField({ field, value, onChange }: FieldProps) {
  const editor = useEditor({
    extensions: [
      StarterKit,
      Image,
      Link.configure({ openOnClick: false }),
    ],
    content: value || '',
    onUpdate: ({ editor }) => {
      onChange(editor.getHTML());
    },
  });

  return (
    <div className="space-y-2">
      <Label>{field.name}</Label>
      <div className="border rounded-lg">
        <WysiwygToolbar editor={editor} />
        <EditorContent editor={editor} className="prose max-w-none p-4" />
      </div>
    </div>
  );
}
```

### Media Field

```typescript
// src/components/content/fields/media-field.tsx

export function MediaField({ field, value, onChange }: FieldProps) {
  const [isLibraryOpen, setIsLibraryOpen] = useState(false);

  return (
    <div className="space-y-2">
      <Label>{field.name}</Label>

      {value ? (
        <div className="relative group">
          <img
            src={value}
            alt=""
            className="w-full h-48 object-cover rounded-lg"
          />
          <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
            <Button size="sm" onClick={() => setIsLibraryOpen(true)}>
              Replace
            </Button>
            <Button size="sm" variant="destructive" onClick={() => onChange(null)}>
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <Button
          variant="outline"
          className="w-full h-32 border-dashed"
          onClick={() => setIsLibraryOpen(true)}
        >
          <ImagePlus className="mr-2 h-4 w-4" />
          Select Image
        </Button>
      )}

      <MediaLibraryDialog
        open={isLibraryOpen}
        onOpenChange={setIsLibraryOpen}
        onSelect={(media) => {
          onChange(media.url);
          setIsLibraryOpen(false);
        }}
      />
    </div>
  );
}
```

### Component Picker Field

```typescript
// src/components/content/fields/component-picker-field.tsx

export function ComponentPickerField({ field, value, onChange, schema }: FieldProps) {
  const [items, setItems] = useState(value || []);
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor)
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (active.id !== over?.id) {
      const oldIndex = items.findIndex((i) => i.id === active.id);
      const newIndex = items.findIndex((i) => i.id === over?.id);
      const newItems = arrayMove(items, oldIndex, newIndex);
      setItems(newItems);
      onChange(newItems);
    }
  }

  return (
    <div className="space-y-2">
      <Label>{field.name}</Label>

      <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
        <SortableContext items={items.map((i) => i.id)}>
          <div className="space-y-2">
            {items.map((item, index) => (
              <SortableComponentItem
                key={item.id}
                item={item}
                index={index}
                schema={schema.components[item.type]}
                onUpdate={(updated) => {
                  const newItems = [...items];
                  newItems[index] = updated;
                  setItems(newItems);
                  onChange(newItems);
                }}
                onRemove={() => {
                  const newItems = items.filter((_, i) => i !== index);
                  setItems(newItems);
                  onChange(newItems);
                }}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      <AddComponentMenu
        availableComponents={schema.allowedComponents}
        onAdd={(type) => {
          const newItem = {
            id: generateId(),
            type,
            fields: getDefaultFields(schema.components[type]),
          };
          const newItems = [...items, newItem];
          setItems(newItems);
          onChange(newItems);
        }}
      />
    </div>
  );
}
```

## Create Content Flow

### Create Page Dialog

```typescript
// src/components/content/create-page-dialog.tsx

export function CreatePageDialog({ open, onOpenChange }: Props) {
  const { data: pageTypes } = usePageTypes();
  const router = useRouter();
  const form = useForm<CreatePageForm>();

  async function onSubmit(data: CreatePageForm) {
    // Create via API
    await cmsApi.createPage({
      page_type: data.pageType || null, // null for single page
      slug: data.slug,
      status: 'draft',
      fields: {
        title: data.title,
      },
    });

    // Navigate to editor
    router.push(`/content/pages/${data.pageType || '*'}/${data.slug}`);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create New Page</DialogTitle>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Page Title</FormLabel>
                  <FormControl>
                    <Input {...field} />
                  </FormControl>
                </FormItem>
              )}
            />

            <FormField
              name="slug"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>URL Slug</FormLabel>
                  <FormControl>
                    <Input {...field} placeholder="my-page" />
                  </FormControl>
                </FormItem>
              )}
            />

            <FormField
              name="pageType"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Page Type</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger>
                      <SelectValue placeholder="Single Page (no type)" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="">Single Page</SelectItem>
                      {pageTypes?.map((pt) => (
                        <SelectItem key={pt.slug} value={pt.slug}>
                          {pt.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormItem>
              )}
            />

            <DialogFooter>
              <Button type="submit">Create Page</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
```

## Auto-Save

```typescript
// src/hooks/use-auto-save.ts

export function useAutoSave(
  data: unknown,
  onSave: (data: unknown) => Promise<void>,
  options: { debounceMs?: number } = {}
) {
  const { debounceMs = 2000 } = options;
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [lastSaved, setLastSaved] = useState<Date | null>(null);

  const debouncedSave = useDebouncedCallback(async (data: unknown) => {
    setStatus('saving');
    try {
      await onSave(data);
      setStatus('saved');
      setLastSaved(new Date());
    } catch (error) {
      setStatus('error');
    }
  }, debounceMs);

  useEffect(() => {
    debouncedSave(data);
  }, [data]);

  return { status, lastSaved };
}
```

## CMS API Client

```typescript
// src/lib/cms-api.ts

class CMSApiClient {
  private baseUrl: string;
  private getToken: () => Promise<string>;

  constructor() {
    this.baseUrl = '/api/proxy'; // Goes through our API proxy
  }

  private async request<T>(
    path: string,
    options: RequestInit = {}
  ): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });

    if (!response.ok) {
      throw new CMSApiError(response.status, await response.json());
    }

    return response.json();
  }

  // Pages
  async listPages(pageType: string, params?: ListParams) {
    const query = new URLSearchParams(params as Record<string, string>);
    return this.request<PageListResponse>(`/pages/${pageType}/?${query}`);
  }

  async getPage(pageType: string, slug: string) {
    return this.request<PageResponse>(`/pages/${pageType}/${slug}/`);
  }

  async createPage(data: CreatePageInput) {
    return this.request<void>('/pages/', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updatePage(pageType: string, slug: string, data: UpdatePageInput) {
    return this.request<void>(`/pages/${pageType}/${slug}/`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deletePage(pageType: string, slug: string) {
    return this.request<void>(`/pages/${pageType}/${slug}/`, {
      method: 'DELETE',
    });
  }

  // Similar methods for posts, collections, media, etc.
}

export const cmsApi = new CMSApiClient();
```

## Deliverables

1. Content list views (pages, posts, collections)
2. Page editor with field renderers
3. Post editor with author/category/tag selection
4. Collection item editor
5. Field type components (all types)
6. Component picker with drag-and-drop
7. Media field with library integration
8. Create content dialogs
9. Auto-save functionality
10. CMS API client
11. Publish/draft workflow

## Acceptance Criteria

- [ ] List pages with filtering and search
- [ ] List posts with author/category filters
- [ ] List collections and their items
- [ ] Create new pages/posts/items
- [ ] Edit all field types correctly
- [ ] Component picker supports reordering
- [ ] Media field opens media library
- [ ] Reference field shows available content
- [ ] Auto-save works (debounced)
- [ ] Manual save and publish work
- [ ] Draft preview available
- [ ] Validation errors displayed
- [ ] Unsaved changes warning on navigation
- [ ] Localized content editing works
