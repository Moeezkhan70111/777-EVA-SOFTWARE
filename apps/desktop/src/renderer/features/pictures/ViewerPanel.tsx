import React, { useEffect, useState } from "react";
import { PICTURE_ARTICLE_MAX, PICTURE_NAME_MAX } from "@erp/domain";
import { ActionMenu } from "../../components/shared/ActionMenu";
import { copy } from "../../config/copy";
import type { Picture } from "../../types/desktopApi";
import { sizeText } from "./imageFile";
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
//   ( All 12 | Posters 3 )                       the two tabs, with their counts
//   Available colours  (All colours) ● ● ●       Product Master's colours of the article
//   Gallery (12)                       ▦ ☰       scrolls inside the panel, however many pictures
//   [ View in full screen ]                      always in view at the foot

const words = copy.pictures;

interface ViewerPanelProps {
  picture: Picture;
  /** Every picture of the article; `shown` is what the filters leave. */
  gallery: readonly Picture[];
  shown: readonly Picture[];
  filter: ViewerFilter;
  info: ArticleInfo;
  canWrite: boolean;
  onFilter: (filter: ViewerFilter) => void;
  onOpen: (id: string) => void;
  onFullScreen: () => void;
  onClose: () => void;
  onRename: (picture: Picture, name: string) => Promise<boolean>;
  onSetArticle: (picture: Picture, article: string) => Promise<boolean>;
  onRemove: (picture: Picture) => void;
  closeRef: React.RefObject<HTMLButtonElement | null>;
}

type Editing = "name" | "article" | null;

const PanelHead: React.FC<{ props: ViewerPanelProps; onEdit: (editing: Editing) => void }> = ({ props, onEdit }) => {
  const { picture, info, canWrite, onClose, closeRef } = props;
  const actions = [{ label: words.title, items: [
    { id: "rename", label: words.rename, onSelect: () => onEdit("name") },
    { id: "article", label: picture.article ? words.changeArticle : words.setArticle, onSelect: () => onEdit("article") },
    { id: "remove", label: words.remove, onSelect: () => props.onRemove(picture) },
  ] }];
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
      {picture.article ? <p className="pv-caption">{picture.name}</p> : null}
    </header>
  );
};

export const ViewerPanel: React.FC<ViewerPanelProps> = (props) => {
  const { picture, gallery, shown, filter, info, onFilter, onOpen, onFullScreen } = props;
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
      <button type="button" className="pv-btn pv-btn--wide" onClick={onFullScreen}>{words.fullScreen}</button>
    </aside>
  );
};
