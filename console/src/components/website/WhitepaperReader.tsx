import { useState } from 'react';
import { WHITEPAPER_SECTIONS, WHITEPAPER_VERSION, type WhitepaperSection } from '../../data/whitepaperContent';
import { DataTable } from '../shared/DataTable';
import { ReferencePriceTable } from './ReferencePriceTable';

const FULL_TEXT_URL = 'https://github.com/Konstadinos1/LEMNIS/blob/main/docs/ARCHITECTURE.md';

export function WhitepaperReader() {
  const [query, setQuery] = useState('');
  const wanted = query.trim().toLowerCase();
  const sections = WHITEPAPER_SECTIONS.filter((section) => textOf(section).toLowerCase().includes(wanted));

  return (
    <main className="container page" tabIndex={-1}>
      <div className="section-header">
        <h1 className="section-title">The LEMNIS whitepaper</h1>
        <p className="section-subtitle">
          Version {WHITEPAPER_VERSION}. This is the short version.{' '}
          <a className="text-link" href={FULL_TEXT_URL}>
            Read the full text on GitHub
          </a>
          .
        </p>
      </div>
      <div className="whitepaper-layout">
        <aside className="sheet whitepaper-toc stack-sm">
          <input
            type="search"
            className="input"
            aria-label="Search the whitepaper"
            placeholder="Search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <Contents sections={sections} />
        </aside>
        <div className="stack-lg">
          {sections.map((section) => (
            <SectionArticle key={section.id} section={section} />
          ))}
          <p role="status" className="empty-note">
            {sections.length === 0 && `No section mentions “${query.trim()}”.`}
          </p>
        </div>
      </div>
    </main>
  );
}

function Contents({ sections }: { sections: readonly WhitepaperSection[] }) {
  return (
    <nav aria-label="Sections">
      {sections.map(({ id, title }) => (
        <button
          key={id}
          type="button"
          className="toc-btn"
          onClick={() => document.getElementById(`wp-${id}`)?.scrollIntoView()}
        >
          {title}
        </button>
      ))}
    </nav>
  );
}

function SectionArticle({ section }: { section: WhitepaperSection }) {
  const { id, title, summary, paragraphs, bullets, table, showsPrices, callout } = section;
  return (
    <article id={`wp-${id}`} className="sheet sheet-pad stack-md prose">
      <div>
        <h2 className="panel-title">{title}</h2>
        <p className="field-hint">{summary}</p>
      </div>
      {paragraphs.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
      {bullets && (
        <ul>
          {bullets.map((bullet) => (
            <li key={bullet}>{bullet}</li>
          ))}
        </ul>
      )}
      {table && (
        <DataTable
          caption={title}
          columns={table.headers.map((label) => ({ label }))}
          rows={table.rows.map((cells) => ({ key: cells[0], cells }))}
        />
      )}
      {showsPrices && <ReferencePriceTable caption={title} />}
      {callout && (
        <div className="callout callout-amber">
          <p>
            <strong>{callout.title}.</strong> {callout.body}
          </p>
        </div>
      )}
    </article>
  );
}

function textOf({ title, summary, paragraphs, bullets = [], table, callout }: WhitepaperSection): string {
  const cells = table ? [...table.headers, ...table.rows.flat()] : [];
  return [title, summary, ...paragraphs, ...bullets, ...cells, callout?.title, callout?.body].join('\n');
}
