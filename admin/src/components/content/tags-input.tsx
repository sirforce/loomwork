'use client';

import { useId, useState } from 'react';
import { X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import type { Tag } from '@/lib/cms-api';

/** "Cold Brew!" -> "cold-brew": tag slugs as the API stores them (it names new tags from the slug). */
export function tagSlug(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function slugToName(slug: string): string {
  return slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

interface TagsInputProps {
  /** Tag slugs */
  value: string[];
  onChange: (slugs: string[]) => void;
  /** Existing tags, offered as suggestions and used for display names */
  tags: Tag[];
  disabled?: boolean;
}

/**
 * Post tags: chips with a remove button, and a text box that adds a tag on
 * Enter or comma. Unknown tags are created by the API when the post is saved.
 */
export function TagsInput({ value, onChange, tags, disabled }: TagsInputProps) {
  const [text, setText] = useState('');
  const listId = useId();
  // A new tag is named by the API from its slug ("cold-brew" -> "Cold Brew"): show that name already
  const nameOf = (slug: string) => tags.find((t) => t.slug === slug)?.name ?? slugToName(slug);

  function add(raw: string) {
    const existing = tags.find((t) => t.name.toLowerCase() === raw.trim().toLowerCase());
    const slug = existing?.slug ?? tagSlug(raw);
    if (slug && !value.includes(slug)) onChange([...value, slug]);
    setText('');
  }

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Tags">
          {value.map((slug) => (
            <li key={slug} className="inline-flex items-center gap-1 rounded-full border bg-muted px-3 py-1 text-sm">
              <span>{nameOf(slug)}</span>
              <button
                type="button"
                className="-mr-1 inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-background"
                aria-label={`Remove tag ${nameOf(slug)}`}
                onClick={() => onChange(value.filter((s) => s !== slug))}
                disabled={disabled}
              >
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Input
        aria-label="Add a tag"
        placeholder="Add a tag and press Enter"
        value={text}
        list={listId}
        disabled={disabled}
        onChange={(e) => {
          const next = e.target.value;
          if (next.endsWith(',')) add(next.slice(0, -1));
          else setText(next);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (text.trim()) add(text);
          }
        }}
        onBlur={() => text.trim() && add(text)}
      />
      <datalist id={listId}>
        {tags
          .filter((t) => !value.includes(t.slug))
          .map((t) => (
            <option key={t.slug} value={t.name} />
          ))}
      </datalist>
    </div>
  );
}
