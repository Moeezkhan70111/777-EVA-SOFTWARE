import React, { useMemo, useState } from "react";
import { LEASE_DOMAIN, PICTURE_KIND } from "@erp/domain";
import { ReadOnlyNotice } from "../../components/shared/ReadOnlyNotice";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useNotifications } from "../../state/NotificationsContext";
import type { Picture } from "../../types/desktopApi";
import { useWriteLease } from "../sync/useWriteLease";
import { ArticleCard } from "./ArticleCard";
import { PictureViewer } from "./PictureViewer";
import { followArticle, remakeRateCopy } from "./ratePicture";
import { UploadPictureDialog } from "./UploadPictureDialog";
import { galleryOf, usePictureCards, type PictureFilter } from "./usePictureCards";
import { RemovePicturesDialog, type PictureRemoval } from "./RemovePicturesDialog";
import { usePictures } from "./usePictures";
import { PICTURE_ARTICLES_LIST_ID, usePictureArticles } from "./usePictureArticles";

// PICTURES (owner, 29 Nov 2026: "make a card named pictures. inside that make a way to upload an image. set its name.
// add a search bar to search that image. make filters buttons for (With rate, without rate, Posters). user can click on
// image to magnify it"):
//
//   Pictures                                                   [ + Upload picture ]
//   [ ⌕ Search by name… ]   ( All 12 ) ( Posters 3 )
//   ▣ ▣ ▣ ▣                one square card per article (ArticleCard); a click opens its gallery
//
// Every computer shows them. They are added, renamed and removed where the PICTURES lease is held (21 Dec 2026, cloud 066):
// anywhere else the page reads and says why it cannot upload (ReadOnlyNotice).

const words = copy.pictures;

type Filter = PictureFilter;
// Owner, 16 Dec 2026: only All and Posters; the Colors and With rate buttons are gone (All shows them).
const FILTERS: readonly Filter[] = ["ALL", PICTURE_KIND.POSTER];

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
  const setArticle = async (picture: Picture, article: string): Promise<boolean> => {
    const reply = await api.setPictureArticle(picture.id, article).catch(() => ({ accepted: false as const, reason: words.actionFailed }));
    if (reply.accepted) push("success", reply.value.article ? words.articleSetTitle(reply.value.article) : words.articleClearedTitle, "");
    else push("error", words.actionFailed, reply.reason);
    return reply.accepted;
  };
  const setThumbnail = async (picture: Picture, isThumbnail: boolean): Promise<boolean> => {
    const reply = await api.setPictureThumbnail(picture.id, isThumbnail).catch(() => ({ accepted: false as const, reason: words.actionFailed }));
    const article = picture.article ?? "";
    if (reply.accepted) push("success", isThumbnail ? words.thumbnailSetTitle(article) : words.thumbnailClearedTitle(article), "");
    else push("error", words.actionFailed, reply.reason);
    return reply.accepted;
  };
  const remakeRate = async (picture: Picture): Promise<void> => {
    const outcome = await remakeRateCopy(api, picture);
    if (outcome.made) push("success", words.rateRemadeTitle(outcome.picture.name), "");
    else push("error", words.rateCopyNotMade, outcome.reason);
  };
  /** A new article draws the price again; the viewer moves to the new priced copy when the old one was open. */
  const moveArticle = async (picture: Picture, article: string, all: readonly Picture[], onCopy: (copyId: string) => void): Promise<boolean> => {
    const done = await setArticle(picture, article);
    if (!done) return false;
    const outcome = await followArticle(api, picture, article, all);
    if (outcome?.made) { push("success", words.rateRemadeTitle(outcome.picture.name), ""); onCopy(outcome.picture.id); }
    else if (outcome) push("error", words.rateCopyNotMade, outcome.reason);
    return true;
  };
  return { rename, setArticle, moveArticle, setThumbnail, remakeRate, push };
};

export const PicturesPage: React.FC = () => {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [uploading, setUploading] = useState(false);
  /** A removal waiting to be confirmed; the viewer steps aside for it and comes back if it is cancelled. */
  const [removal, setRemoval] = useState<{ ask: PictureRemoval; from: string } | null>(null);
  /** The picture open in the viewer, by id: it may have been opened from its article's strip, outside the list. */
  const [openId, setOpenId] = useState<string | null>(null);
  // Every picture, once: the article strip shows all of an article's pictures, whatever is searched.
  const pictures = usePictures("", null);
  const articles = usePictureArticles();
  const lease = useWriteLease(LEASE_DOMAIN.PICTURES);
  const actions = usePictureActions();
  const all = useMemo(() => pictures.rows ?? [], [pictures.rows]);
  // One card per article; a click opens the article's gallery on its thumbnail, which is the gallery's first picture (13 Dec 2026).
  const { pictures: visible, thumbnails, cards, counts } = usePictureCards(all, search, filter);
  const opened = all.find((picture) => picture.id === openId) ?? null;
  const gallery = useMemo(() => galleryOf(opened, visible), [opened, visible, thumbnails]);
  // A picture made the thumbnail leaves the gallery (14 Dec 2026), so the viewer moves to another of the article's pictures.
  const setThumbnail = (picture: Picture, isThumbnail: boolean) =>
    void actions.setThumbnail(picture, isThumbnail).then((done) => {
      const next = gallery.find((other) => other.id !== picture.id);
      if (done && isThumbnail && picture.id === openId && next) setOpenId(next.id);
    });

  const body = () => {
    if (pictures.error && pictures.rows === null) return <StateView kind="error" title={words.failed} message={pictures.error} onRetry={pictures.reload} />;
    if (pictures.rows === null) return <div className="pic-grid" aria-busy="true">{Array.from({ length: 8 }, (_, i) => <span key={i} className="pic-card pic-card--ghost" />)}</div>;
    if (all.length === 0 && !search.trim()) return <StateView kind="empty" title={words.emptyTitle} hint={words.emptyHint} />;
    if (cards.length === 0) return <StateView kind="empty" title={words.noMatchTitle} hint={words.noMatchHint} />;
    return <div className="pic-grid">{cards.map((card) => <ArticleCard key={card.key} card={card} onOpen={() => setOpenId(card.opens.id)} />)}</div>;
  };

  return (
    <div className="page doc-themed cl-page pic-page">
      <header className="cl-head">
        <div className="cl-head-title"><h1>{words.title}</h1></div>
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
        <PictureViewer gallery={gallery} currentId={opened.id} initialTab={filter} canWrite={lease.canWrite} thumbnail={opened.article ? thumbnails.get(opened.article) ?? null : null}
          onSetThumbnail={setThumbnail} onRemakeRate={(picture) => void actions.remakeRate(picture)}
          onOpen={setOpenId} onClose={() => setOpenId(null)} onRename={actions.rename}
          onSetArticle={(picture, article) => actions.moveArticle(picture, article, all, (copyId) => { if (picture.kind === PICTURE_KIND.WITH_RATE) setOpenId(copyId); })}
          onRemove={(picture) => { setRemoval({ ask: { kind: "image", picture }, from: picture.id }); setOpenId(null); }}
          onDeleteArticle={(article) => {
            setRemoval({ ask: { kind: "article", article, pictures: all.filter((picture) => picture.article === article) }, from: opened.id });
            setOpenId(null);
          }} />
      ) : null}
      {removal ? (
        <RemovePicturesDialog removal={removal.ask} onClose={(done) => {
          if (done) pictures.reload();
          else setOpenId(removal.from);
          setRemoval(null);
        }} />
      ) : null}
      {uploading ? (
        <UploadPictureDialog initialKind={filter === "ALL" ? PICTURE_KIND.WITHOUT_RATE : filter} onClose={() => setUploading(false)}
          onUploaded={(picture, rateCopy) => {
            setUploading(false);
            actions.push("success", words.uploadedTitle(picture.name), words.uploadedBody);
            if (rateCopy?.made) actions.push("success", words.rateCopyMade(rateCopy.picture.name), "");
            else if (rateCopy) actions.push("error", words.rateCopyNotMade, rateCopy.reason);
            pictures.reload();
          }} />
      ) : null}
    </div>
  );
};
