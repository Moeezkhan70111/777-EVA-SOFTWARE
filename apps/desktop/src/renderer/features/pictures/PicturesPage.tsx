import React, { useMemo, useState } from "react";
import { LEASE_DOMAIN, PICTURE_KIND, PICTURE_KINDS, cleanPictureName, type PictureKind } from "@erp/domain";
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
import { PICTURE_ARTICLES_LIST_ID, usePictureArticles } from "./usePictureArticles";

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

/** The pictures whose name or article has the searched text. */
const matching = (pictures: readonly Picture[], search: string): Picture[] => {
  const needle = cleanPictureName(search).toUpperCase();
  if (!needle) return [...pictures];
  return pictures.filter((picture) => picture.name.toUpperCase().includes(needle) || (picture.article ?? "").includes(needle));
};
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
  const setArticle = async (picture: Picture, article: string): Promise<boolean> => {
    const reply = await api.setPictureArticle(picture.id, article).catch(() => ({ accepted: false as const, reason: words.actionFailed }));
    if (reply.accepted) push("success", reply.value.article ? words.articleSetTitle(reply.value.article) : words.articleClearedTitle, "");
    else push("error", words.actionFailed, reply.reason);
    return reply.accepted;
  };
  return { rename, remove, setArticle, push };
};

export const PicturesPage: React.FC = () => {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [uploading, setUploading] = useState(false);
  /** The picture open in the viewer, by id: it may have been opened from its article's strip, outside the list. */
  const [openId, setOpenId] = useState<string | null>(null);
  // Every picture, once: the article strip shows all of an article's pictures, whatever is searched.
  const pictures = usePictures("", null);
  const articles = usePictureArticles();
  const lease = useWriteLease(LEASE_DOMAIN.MASTER_DATA);
  const actions = usePictureActions();
  const all = useMemo(() => pictures.rows ?? [], [pictures.rows]);
  const found = useMemo(() => matching(all, search), [all, search]);
  const shown = useMemo(() => (filter === "ALL" ? found : found.filter((picture) => picture.kind === filter)), [found, filter]);
  const counts = useMemo(() => {
    const result = { ALL: found.length, WITH_RATE: 0, WITHOUT_RATE: 0, POSTER: 0 } as Record<Filter, number>;
    for (const picture of found) result[picture.kind] += 1;
    return result;
  }, [found]);
  // Each article's pictures, whatever is searched: a card of an article with more shows as a stack with the count.
  const articleCounts = useMemo(() => {
    const result = new Map<string, number>();
    for (const picture of all) if (picture.article) result.set(picture.article, (result.get(picture.article) ?? 0) + 1);
    return result;
  }, [all]);
  const opened = all.find((picture) => picture.id === openId) ?? null;
  // The viewer shows a picture among its article's pictures, whatever is searched (owner's design, 2 Dec 2026); a picture
  // of no article among the page's list.
  const gallery = useMemo(() => (opened?.article ? all.filter((picture) => picture.article === opened.article) : shown), [all, opened, shown]);

  const body = () => {
    if (pictures.error && pictures.rows === null) return <StateView kind="error" title={words.failed} message={pictures.error} onRetry={pictures.reload} />;
    if (pictures.rows === null) return <div className="pic-grid" aria-busy="true">{Array.from({ length: 8 }, (_, i) => <span key={i} className="pic-tile pic-tile--ghost" />)}</div>;
    if (all.length === 0 && !search.trim()) return <StateView kind="empty" title={words.emptyTitle} hint={words.emptyHint} />;
    if (shown.length === 0) return <StateView kind="empty" title={words.noMatchTitle} hint={words.noMatchHint} />;
    return (
      <div className="pic-grid">
        {shown.map((picture) => (
          <PictureTile key={picture.id} picture={picture} articleCount={picture.article ? articleCounts.get(picture.article) ?? 1 : 1} onOpen={() => setOpenId(picture.id)} />
        ))}
      </div>
    );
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
      <datalist id={PICTURE_ARTICLES_LIST_ID}>{articles.map((article) => <option key={article} value={article} />)}</datalist>
      {opened ? (
        <PictureViewer gallery={gallery.some((picture) => picture.id === opened.id) ? gallery : [opened]} currentId={opened.id} canWrite={lease.canWrite}
          onOpen={setOpenId} onClose={() => setOpenId(null)} onRename={actions.rename} onSetArticle={actions.setArticle}
          onRemove={(picture) => void actions.remove(picture).then((removed) => { if (removed) setOpenId(null); })} />
      ) : null}
      {uploading ? (
        <UploadPictureDialog initialKind={filter === "ALL" ? PICTURE_KIND.WITH_RATE : filter} onClose={() => setUploading(false)}
          onUploaded={(picture) => { setUploading(false); actions.push("success", words.uploadedTitle(picture.name), words.uploadedBody); pictures.reload(); }} />
      ) : null}
    </div>
  );
};
