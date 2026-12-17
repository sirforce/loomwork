import type { Run, SiteDoc as Doc } from '@/lib/loomwork/privacy';

function Runs({ runs }: { runs: Run[] }) {
  return (
    <>
      {runs.map((r, i) =>
        typeof r === 'string' ? (
          <span key={i}>{r}</span>
        ) : (
          <a key={i} href={r.href}>
            {r.text}
          </a>
        )
      )}
    </>
  );
}

/** A simple text page (privacy, demo explanation) from structured content. */
export function SiteDoc({ doc, children }: { doc: Doc; children?: React.ReactNode }) {
  return (
    <article className="container container--narrow section doc">
      <h1>{doc.title}</h1>
      <p className="lede">
        <Runs runs={doc.intro} />
      </p>
      {doc.sections.map((s) => (
        <section key={s.heading}>
          <h2>{s.heading}</h2>
          {s.paragraphs.map((p, i) => (
            <p key={i}>
              <Runs runs={p} />
            </p>
          ))}
          {s.list && (
            <ul>
              {s.list.map((p, i) => (
                <li key={i}>
                  <Runs runs={p} />
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
      {children}
    </article>
  );
}
