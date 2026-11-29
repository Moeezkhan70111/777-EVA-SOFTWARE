import React, { useMemo, useState } from "react";
import { LEASE_DOMAIN, PICTURE_KIND, PICTURE_KINDS, type PictureKind } from "@erp/domain";
import { ReadOnlyNotice } from "../../components/shared/ReadOnlyNotice";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useNotifications } from "../../state/NotificationsContext";
import type { Picture } from "../../types/desktopApi";
import { useWriteLease } from "../sync/useWriteLease";
import { PictureTile } from "./PictureTile";
import { PictureViewer } from "./PictureViewer";
import { UploadPictureDialog } from "./UploadPictureDialog";
import { usePictures } from "./usePictures";

// PICTURES (owner, 29 Nov 2026: "make a card named pictures. inside that make a way to upload an image. set its name.
// add a search bar to search that image. make filters buttons for (With rate, without rate, Posters). user can click on
// image to magnify it"):
//
//   Pictures                                                   [ + Upload picture ]
//   [ ⌕ Search by name… ]   ( All 12 ) ( With rate 5 ) ( Without rate 4 ) ( Posters 3 )
//   ▢ ▢ ▢ ▢ ▢                                    the thumbnails; a click opens the picture large
//
// Every computer shows them. They are added, renamed and removed where Product Master is written (MASTER_DATA, PC1):
// anywhere else the page reads and says why it cannot upload (ReadOnlyNotice).

const words = copy.pictures;
type Filter = PictureKind | "ALL";
const FILTERS: readonly Filter[] = ["ALL", ...PICTURE_KINDS];

const Filters: React.FC<{ value: Filter; counts: Record<Filter, number>; onChange: (value: Filter) => void }> = ({ value, counts, onChange }) => (
  <div className="pic-filters" role="radiogroup" aria-label={words.filters}>
    {FILTERS.map((filter) => (
      <button key={filter} type="button" role="radio" aria-checked={filter === value} className={filter === value ? "pic-filter is-on" : "pic-filter"} onClick={() => onChange(filter)}>
        {words.kinds[filter]}<span className="pic-filter-count">{counts[filter]}</span>
      </button>
    ))}
  </div>
);

const usePictureActions = () => {
  const api = useDesktopApi();
  const { push } = useNotifications();
  const rename = async (picture: Picture, name: string): Promise<boolean> => {
    const reply = await api.renamePicture(picture.id, name).catch(() => ({ accepted: false as const, reason: words.actionFailed }));
    if (reply.accepted) push("success", words.renamedTitle(reply.value.name), "");
    else push("error", words.actionFailed, reply.reason);
    return reply.accepted;
  };
  const remove = async (picture: Picture): Promise<boolean> => {
    if (!window.confirm(words.confirmRemove(picture.name))) return false;
    const reply = await api.removePicture(picture.id).catch(() => ({ accepted: false as const, reason: words.actionFailed }));
    if (reply.accepted) push("success", words.removedTitle(picture.name), "");
    else push("error", words.actionFailed, reply.reason);
    return reply.accepted;
  };
  return { rename, remove, push };
};

export const PicturesPage: React.FC = () => {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [uploading, setUploading] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const pictures = usePictures(search, null);
  const lease = useWriteLease(LEASE_DOMAIN.MASTER_DATA);
  const actions = usePictureActions();
  const all = useMemo(() => pictures.rows ?? [], [pictures.rows]);
  const shown = useMemo(() => (filter === "ALL" ? all : all.filter((picture) => picture.kind === filter)), [all, filter]);
  const counts = useMemo(() => {
    const result = { ALL: all.length, WITH_RATE: 0, WITHOUT_RATE: 0, POSTER: 0 } as Record<Filter, number>;
    for (const picture of all) result[picture.kind] += 1;
    return result;
  }, [all]);

  const body = () => {
    if (pictures.error && pictures.rows === null) return <StateView kind="error" title={words.failed} message={pictures.error} onRetry={pictures.reload} />;
    if (pictures.rows === null) return <div className="pic-grid" aria-busy="true">{Array.from({ length: 8 }, (_, i) => <span key={i} className="pic-tile pic-tile--ghost" />)}</div>;
    if (all.length === 0 && !search.trim()) return <StateView kind="empty" title={words.emptyTitle} hint={words.emptyHint} />;
    if (shown.length === 0) return <StateView kind="empty" title={words.noMatchTitle} hint={words.noMatchHint} />;
    return <div className="pic-grid">{shown.map((picture, index) => <PictureTile key={picture.id} picture={picture} onOpen={() => setOpen(index)} />)}</div>;
  };

  return (
    <div className="page doc-themed cl-page pic-page">
      <header className="cl-head">
        <div className="cl-head-title"><h1>{words.title}</h1><p className="cl-head-sub">{words.subtitle}</p></div>
        <div className="cl-head-actions">
          <button type="button" className="btn btn-primary" aria-label={words.uploadLabel} disabled={!lease.canWrite} onClick={() => setUploading(true)}>{words.upload}</button>
        </div>
      </header>
      <ReadOnlyNotice status={lease.status} />
      <div className="pic-tools">
        <label className="pic-search">
          <span className="sr-only">{words.search}</span>
          <span aria-hidden="true">⌕</span>
          <input type="search" value={search} placeholder={words.searchPlaceholder} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <Filters value={filter} counts={counts} onChange={setFilter} />
      </div>
      {body()}
      {open !== null && shown[open] ? (
        <PictureViewer pictures={shown} index={open} canWrite={lease.canWrite} onIndex={setOpen} onClose={() => setOpen(null)}
          onRename={actions.rename} onRemove={(picture) => void actions.remove(picture).then((removed) => { if (removed) setOpen(null); })} />
      ) : null}
      {uploading ? (
        <UploadPictureDialog initialKind={filter === "ALL" ? PICTURE_KIND.WITH_RATE : filter} onClose={() => setUploading(false)}
          onUploaded={(picture) => { setUploading(false); actions.push("success", words.uploadedTitle(picture.name), words.uploadedBody); pictures.reload(); }} />
      ) : null}
    </div>
  );
};
