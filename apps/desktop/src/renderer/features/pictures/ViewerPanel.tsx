import React, { useEffect, useState } from "react";
import { PICTURE_ARTICLE_MAX, PICTURE_KIND, PICTURE_NAME_MAX } from "@erp/domain";
import { ActionMenu, type ActionMenuItem } from "../../components/shared/ActionMenu";
import { copy } from "../../config/copy";
import type { Picture } from "../../types/desktopApi";
import { sizeText } from "./imageFile";
import { pricesOf, sizePriceLines, type SizePriceLine } from "./ratePicture";
import { EditField } from "./InlineEdit";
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
  closeRef: React.RefObject<HTMLButtonElement | null>;
}

type Editing = "name" | "article" | null;

/**
 * The thumbnail's menu items (owner, 2 Dec 2026): make this picture the article's thumbnail (it then leads the gallery),
 * or stop using the article's thumbnail (it comes back as an ordinary picture). A picture of no article has neither.
 */
const thumbnailActions = (picture: Picture, thumbnail: Picture | null, onSet: (picture: Picture, isThumbnail: boolean) => void): ActionMenuItem[] => {
  if (picture.isThumbnail) return [{ id: "thumbnail-clear", label: words.clearThumbnail, onSelect: () => onSet(picture, false) }];
  if (!picture.article) return [];
  const items: ActionMenuItem[] = [{ id: "thumbnail-set", label: words.setThumbnail, hint: words.setThumbnailHint, onSelect: () => onSet(picture, true) }];
  if (thumbnail) items.push({ id: "thumbnail-clear", label: words.clearThumbnail, hint: words.clearThumbnailHint, onSelect: () => onSet(thumbnail, false) });
  return items;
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
  const actions = [
    { label: words.title, items: [
      { id: "rename", label: words.rename, onSelect: () => onEdit("name") },
      { id: "article", label: picture.article ? words.changeArticle : words.setArticle, onSelect: () => onEdit("article") },
      { id: "remove", label: words.remove, onSelect: () => props.onRemove(picture) },
      ...(picture.kind === PICTURE_KIND.WITHOUT_RATE && picture.article
        ? [{ id: "remake-rate", label: words.remakeRate, hint: words.remakeRateHint, onSelect: () => props.onRemakeRate(picture) }]
        : []),
    ] },
    { label: words.thumbnailGroup, items: thumbnailActions(picture, props.thumbnail, props.onSetThumbnail) },
  ];
  return (
    <header className="pv-head">
      <div className="pv-panel-top">
        <span className="pv-chip">{info.groupName ?? words.kind1[picture.kind]}</span>
        <div className="pv-panel-tools">
          {canWrite ? <ActionMenu label={words.moreActions} groups={actions} compact /> : null}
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
