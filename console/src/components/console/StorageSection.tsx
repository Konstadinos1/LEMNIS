import { useState } from 'react';
import { FILE_STORAGE_COMPARISON, formatUsd } from '@lemnis/sdk';
import { countOf } from '../../runtime/format';
import {
  type BucketRecord,
  type StorageObjectRecord,
  opCreateBucket,
  opDeleteObject,
  opToggleBucketVisibility,
  opUploadObject,
} from '../../runtime/protocol28Store';
import type { SectionProps } from './section';

const { gib, s3MonthlyUsd, icpMonthlyUsd } = FILE_STORAGE_COMPARISON;

export function StorageSection(props: SectionProps) {
  const { state, persona } = props;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const buckets = Object.values(state.buckets).filter((bucket) => bucket.isPublic || bucket.owner === persona.principal);
  const selected = buckets.find((bucket) => bucket.id === selectedId) ?? buckets[0];

  return (
    <div className="stack-lg">
      <p className="callout callout-neutral">
        For small settings files only. Keeping {gib} GiB here would cost about {formatUsd(icpMonthlyUsd)} a month; Amazon
        S3 charges {formatUsd(s3MonthlyUsd)}.
      </p>
      <div className="grid-2 align-start">
        <section className="sheet sheet-pad stack-md" aria-labelledby="buckets-title">
          <h2 id="buckets-title" className="panel-title">
            Buckets
          </h2>
          <CreateBucketForm {...props} onCreated={setSelectedId} />
          {buckets.length === 0 && <p className="empty-note">You have no buckets, and nobody shares a public one.</p>}
          <ul className="choice-list">
            {buckets.map((bucket) => (
              <li key={bucket.id}>
                <BucketChoice bucket={bucket} isSelected={bucket === selected} onSelect={() => setSelectedId(bucket.id)} />
              </li>
            ))}
          </ul>
        </section>
        {selected && <BucketPanel key={selected.id} {...props} bucket={selected} />}
      </div>
    </div>
  );
}

function BucketChoice({ bucket, isSelected, onSelect }: { bucket: BucketRecord; isSelected: boolean; onSelect: () => void }) {
  const { id, objectCount, totalSize, isPublic } = bucket;
  return (
    <button type="button" className="choice" aria-pressed={isSelected} onClick={onSelect}>
      <strong>{id}</strong>
      <span className="cell-note">
        {countOf(objectCount, 'file')}, {countOf(totalSize, 'byte')}, {isPublic ? 'public' : 'private'}
      </span>
    </button>
  );
}

function CreateBucketForm({ state, persona, run, onCreated }: SectionProps & { onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  function create(event: React.FormEvent) {
    event.preventDefault();
    const id = name.trim();
    if (run(opCreateBucket(state, persona, id), () => `${id} is ready. Only you can read it.`)) {
      onCreated(id);
      setName('');
    }
  }
  return (
    <form onSubmit={create} className="inline-form">
      <label className="field">
        <span className="field-label">New bucket</span>
        <input className="input mono" placeholder="app-settings" value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <button type="submit" className="btn btn-primary">
        Create bucket
      </button>
    </form>
  );
}

type BucketProps = SectionProps & { bucket: BucketRecord };

function BucketPanel(props: BucketProps) {
  const { state, persona, run, bucket } = props;
  const isOwner = bucket.owner === persona.principal;
  const togglePublic = () =>
    run(opToggleBucketVisibility(state, persona, bucket.id, !bucket.isPublic), (value) =>
      value.bucket.isPublic ? `Anyone can now read ${bucket.id}.` : `Only you can read ${bucket.id} now.`,
    );
  return (
    <section className="sheet sheet-pad stack-md" aria-labelledby="files-title">
      <div className="row-between">
        <h2 id="files-title" className="panel-title">
          Files in {bucket.id}
        </h2>
        {isOwner && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={togglePublic}>
            {bucket.isPublic ? 'Make private' : 'Make public'}
          </button>
        )}
      </div>
      {bucket.objectCount === 0 && <p className="empty-note">No files yet.</p>}
      {Object.values(bucket.objects).map((file) => (
        <FileView key={file.key} {...props} file={file} canDelete={isOwner} />
      ))}
      {isOwner && <SaveFileForm {...props} />}
    </section>
  );
}

function FileView({ state, persona, run, bucket, file, canDelete }: BucketProps & { file: StorageObjectRecord; canDelete: boolean }) {
  return (
    <div className="stack-sm">
      <div className="row-between">
        <span>
          <strong>{file.key}</strong> <span className="cell-note">{countOf(file.size, 'byte')}</span>
        </span>
        {canDelete && (
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={() => run(opDeleteObject(state, persona, bucket.id, file.key), () => `${file.key} is deleted.`)}
          >
            Delete <span className="visually-hidden">{file.key}</span>
          </button>
        )}
      </div>
      <pre className="code-block" tabIndex={0} aria-label={`Content of ${file.key}`}>
        {file.content}
      </pre>
    </div>
  );
}

function SaveFileForm({ state, persona, run, bucket }: BucketProps) {
  const [key, setKey] = useState('');
  const [content, setContent] = useState('');
  function save(event: React.FormEvent) {
    event.preventDefault();
    const name = key.trim();
    if (run(opUploadObject(state, persona, bucket.id, name, content, 'text/plain'), () => `${name} is saved.`)) {
      setKey('');
      setContent('');
    }
  }
  return (
    <form onSubmit={save} className="stack-sm">
      <label className="field">
        <span className="field-label">File name</span>
        <input className="input mono" placeholder="settings.json" value={key} onChange={(event) => setKey(event.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">Content</span>
        <textarea className="textarea mono" rows={3} value={content} onChange={(event) => setContent(event.target.value)} />
      </label>
      <button type="submit" className="btn btn-primary align-self-start">
        Save file
      </button>
    </form>
  );
}
