import React, { useEffect, useState } from "react";
import { PICTURE_ARTICLE_MAX, PICTURE_KIND, PICTURE_NAME_MAX } from "@erp/domain";
import { ActionMenu, type ActionMenuGroup, type ActionMenuItem } from "../../components/shared/ActionMenu";
import { copy } from "../../config/copy";
import type { Picture } from "../../types/desktopApi";
import { sizeText } from "./imageFile";
import { pricesOf, sizePriceLines, type SizePriceLine } from "./ratePicture";
import { EditField } from "./InlineEdit";
import { PICTURE_ICONS } from "./PictureIcons";
import type { ArticleInfo } from "./useArticleInfo";
import { PICTURE_ARTICLES_LIST_ID } from "./usePictureArticles";
import { ColourSwatches, KindTabs } from "./ViewerFilterControls";
import { ViewerGallery, type GalleryLayout } from "./ViewerGallery";
import type { ViewerFilter } from "./viewerFilters";

// THE VIEWER'S PANEL (owner's design and gallery brief, 2 Dec 2026): on the right, dark, top to bottom:
//
//   [ EVA SLIPPERS ]                  ⋯  ×      the article's group; Rename / Article / Remove in one menu
//   HUGO                                         the article (or the picture's name), an accent line under it
//   hugo · Colors                                the open picture's name and kind
//   Price by size  1/3 Rs 420 · 7/10 Rs 580 …   every size and its Product List price (16 Dec 2026: no range)
//   ( All 12 | With rate 4 | Colors 5 | Posters 3 )   All and each kind the article has, with their counts
//   Available colours  (All colours) (● BLACK) …  Product Master's colours of the article, named
//   Gallery (12)                       ▦ ☰       larger tiles, each with its kind; scrolls inside the panel
// Full screen is the ⛶ button on the picture.

const words = copy.pictures;

interface ViewerPanelProps {
  picture: Picture;
  /** Every picture of the article; `shown` is what the filters leave. */
  gallery: readonly Picture[];
  shown: readonly Picture[];
  filter: ViewerFilter;
  info: ArticleInfo;
  canWrite: boolean;
  thumbnail: Picture | null;
  onSetThumbnail: (picture: Picture, isThumbnail: boolean) => void;
  onRemakeRate: (picture: Picture) => void;
  onFilter: (filter: ViewerFilter) => void;
  onOpen: (id: string) => void;
  onClose: () => void;
  onRename: (picture: Picture, name: string) => Promise<boolean>;
  onSetArticle: (picture: Picture, article: string) => Promise<boolean>;
  onRemove: (picture: Picture) => void;
  /** Removes every picture of the article, after the page confirms it. */
  onDeleteArticle: (article: string) => void;
  closeRef: React.RefObject<HTMLButtonElement | null>;
}

type Editing = "name" | "article" | null;

/**
 * The ⋯ menu (owner, 16 Dec 2026: "why does a dropdown have subtexts"): one plain label an item, no headings, the
 * everyday actions first and the two removals apart at the foot, in red.
 */
const menuGroups = (props: ViewerPanelProps, onEdit: (editing: Editing) => void): ActionMenuGroup[] => {
  const { picture } = props;
  const items: ActionMenuItem[] = [
    { id: "rename", label: words.rename, icon: PICTURE_ICONS.rename, onSelect: () => onEdit("name") },
    { id: "article", label: picture.article ? words.changeArticle : words.setArticle, icon: PICTURE_ICONS.article, onSelect: () => onEdit("article") },
  ];
  if (picture.isThumbnail) items.push({ id: "thumbnail-clear", label: words.clearThumbnail, icon: PICTURE_ICONS.noThumbnail, onSelect: () => props.onSetThumbnail(picture, false) });
  else if (picture.article) items.push({ id: "thumbnail-set", label: words.setThumbnail, icon: PICTURE_ICONS.thumbnail, onSelect: () => props.onSetThumbnail(picture, true) });
  // The article's thumbnail leaves the gallery once chosen, so it is stopped from any of the article's other pictures.
  const thumbnail = props.thumbnail;
  if (thumbnail && !picture.isThumbnail) items.push({ id: "thumbnail-clear", label: words.clearThumbnail, icon: PICTURE_ICONS.noThumbnail, onSelect: () => props.onSetThumbnail(thumbnail, false) });
  if (picture.kind === PICTURE_KIND.WITHOUT_RATE && picture.article && !picture.isThumbnail) {
    items.push({ id: "remake-rate", label: words.remakeRate, icon: PICTURE_ICONS.remakeRate, onSelect: () => props.onRemakeRate(picture) });
  }
  const removals: ActionMenuItem[] = [{ id: "remove", label: words.remove, icon: PICTURE_ICONS.removeImage, danger: true, onSelect: () => props.onRemove(picture) }];
  const article = picture.article;
  if (article) removals.push({ id: "delete-article", label: words.deleteArticle, icon: PICTURE_ICONS.deleteArticle, danger: true, onSelect: () => props.onDeleteArticle(article) });
  return [{ label: "", items }, { label: "", items: removals }];
};

/** The article's selling price from the Product List, one row a size: the size, then its price. */
const PriceBySize: React.FC<{ lines: readonly SizePriceLine[] }> = ({ lines }) =>
  lines.length === 0 ? null : (
    <section className="pv-prices" aria-label={words.priceBySize}>
      <h3 className="pv-prices-title">{words.priceBySize}</h3>
      <dl className="pv-prices-list">
        {lines.map((line) => (
          <div key={line.size} className="pv-prices-row">
            <dt>{line.size}</dt>
            <dd>{line.price}</dd>
          </div>
        ))}
      </dl>
    </section>
  );

const PanelHead: React.FC<{ props: ViewerPanelProps; onEdit: (editing: Editing) => void }> = ({ props, onEdit }) => {
  const { picture, info, canWrite, onClose, closeRef } = props;
  const actions = menuGroups(props, onEdit);
  return (
    <header className="pv-head">
      <div className="pv-panel-top">
        <span className="pv-chip">{info.groupName ?? words.kind1[picture.kind]}</span>
        <div className="pv-panel-tools">
          {canWrite ? <ActionMenu label={words.moreActions} groups={actions} compact tone="dark" /> : null}
          <button ref={closeRef} type="button" className="pv-round pv-close" aria-label={words.close} title={words.close} onClick={onClose}>×</button>
        </div>
      </div>
      <h2 className="pv-title">{picture.article ?? picture.name}</h2>
      <p className="pv-caption">{picture.article ? `${picture.name} · ${words.kind1[picture.kind]}` : words.kind1[picture.kind]}</p>
      <PriceBySize lines={picture.article ? sizePriceLines(pricesOf(info)) : []} />
    </header>
  );
};

export const ViewerPanel: React.FC<ViewerPanelProps> = (props) => {
  const { picture, gallery, shown, filter, info, onFilter, onOpen } = props;
  const [layout, setLayout] = useState<GalleryLayout>("grid");
  const [editing, setEditing] = useState<Editing>(null);
  useEffect(() => setEditing(null), [picture.id]);
  return (
    <aside className="pv-panel" aria-label={words.details(words.kind1[picture.kind], sizeText(picture.sizeBytes), picture.createdBy ?? "")}>
      <PanelHead props={props} onEdit={setEditing} />
      {editing ? (
        <EditField key={editing} label={editing === "name" ? words.name : words.article} value={editing === "name" ? picture.name : picture.article ?? ""}
          saveText={words.renameSave} cancelText={words.cancel} maxLength={editing === "name" ? PICTURE_NAME_MAX : PICTURE_ARTICLE_MAX}
          list={editing === "article" ? PICTURE_ARTICLES_LIST_ID : undefined} inputId={`pv-edit-${editing}`}
          onSave={(value) => (editing === "name" ? props.onRename(picture, value) : props.onSetArticle(picture, value))} onCancel={() => setEditing(null)} />
      ) : null}
      <KindTabs gallery={gallery} filter={filter} onFilter={onFilter} />
      <ColourSwatches gallery={gallery} filter={filter} colours={info.colours} onFilter={onFilter} />
      <ViewerGallery pictures={shown} currentId={picture.id} layout={layout} onLayout={setLayout} onOpen={onOpen} />
    </aside>
  );
};
