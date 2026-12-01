import React, { useEffect, useState } from "react";
import { PICTURE_ARTICLE_MAX, PICTURE_NAME_MAX, type PictureKind } from "@erp/domain";
import { ActionMenu } from "../../components/shared/ActionMenu";
import { ColorSwatch } from "../../components/shared/ColorSwatch";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import type { Picture } from "../../types/desktopApi";
import { sizeText } from "./imageFile";
import { EditField } from "./InlineEdit";
import { PICTURE_ARTICLES_LIST_ID } from "./usePictureArticles";
import { ViewerGallery, type GalleryLayout } from "./ViewerGallery";

// THE VIEWER'S PANEL (owner's design, 2 Dec 2026): on the right, dark, top to bottom:
//
//   [ EVR GENTS ]                     ⋯  ×      the article's group as a chip; Rename / Article / Remove in one menu
//   HUGO                                         the article (or the picture's name), large, an accent line under it
//   HUGO SIDE · With rate · 194 KB               the open picture
//   ( All 12 )( With rate 5 )( Posters 3 )       the gallery's kinds, with their counts
//   Available colours  ● ● ● ●  All colours      Product Master's colours of the article
//   Gallery (12)                       ▦ ☰       the article's pictures, as a grid or a list
//   [ ⛶ View in full screen ]

const words = copy.pictures;
export type KindTab = PictureKind | "ALL";
const SHOWN_COLOURS = 6;

const useArticleInfo = (article: string | null) => {
  const api = useDesktopApi();
  const [info, setInfo] = useState<{ groupName: string | null; colours: string[] }>({ groupName: null, colours: [] });
  useEffect(() => {
    let alive = true;
    setInfo({ groupName: null, colours: [] });
    if (article) void api.getPictureArticleInfo(article).then((reply) => { if (alive && reply.accepted) setInfo(reply.value); }, () => undefined);
    return () => { alive = false; };
  }, [api, article]);
  return info;
};

const Colours: React.FC<{ colours: readonly string[] }> = ({ colours }) => {
  const [all, setAll] = useState(false);
  if (colours.length === 0) return null;
  const shown = all ? colours : colours.slice(0, SHOWN_COLOURS);
  return (
    <section className="pv-colours" aria-label={words.colours}>
      <h3>{words.colours}</h3>
      <ul>
        {shown.map((colour) => <li key={colour} title={colour}><ColorSwatch color={colour} className="pv-swatch" /><span>{colour}</span></li>)}
        {colours.length > SHOWN_COLOURS ? (
          <li><button type="button" className="pv-all-colours" onClick={() => setAll(!all)}>{all ? words.fewerColours : words.allColours(colours.length)}</button></li>
        ) : null}
      </ul>
    </section>
  );
};

interface ViewerPanelProps {
  picture: Picture;
  gallery: readonly Picture[];
  tab: KindTab;
  tabs: ReadonlyArray<{ tab: KindTab; count: number }>;
  canWrite: boolean;
  onTab: (tab: KindTab) => void;
  onOpen: (id: string) => void;
  onFullScreen: () => void;
  onClose: () => void;
  onRename: (picture: Picture, name: string) => Promise<boolean>;
  onSetArticle: (picture: Picture, article: string) => Promise<boolean>;
  onRemove: (picture: Picture) => void;
  closeRef: React.RefObject<HTMLButtonElement | null>;
}

export const ViewerPanel: React.FC<ViewerPanelProps> = (props) => {
  const { picture, gallery, tab, tabs, canWrite, onTab, onOpen, onFullScreen, onClose, closeRef } = props;
  const info = useArticleInfo(picture.article);
  const [layout, setLayout] = useState<GalleryLayout>("grid");
  const [editing, setEditing] = useState<"name" | "article" | null>(null);
  useEffect(() => setEditing(null), [picture.id]);
  const actions = [{ label: words.title, items: [
    { id: "rename", label: words.rename, onSelect: () => setEditing("name") },
    { id: "article", label: picture.article ? words.changeArticle : words.setArticle, onSelect: () => setEditing("article") },
    { id: "remove", label: words.remove, onSelect: () => props.onRemove(picture) },
  ] }];
  return (
    <aside className="pv-panel" aria-label={words.details(words.kind1[picture.kind], sizeText(picture.sizeBytes), picture.createdBy ?? "")}>
      <div className="pv-panel-top">
        <span className="pv-chip">{info.groupName ?? words.kind1[picture.kind]}</span>
        <div className="pv-panel-tools">
          {canWrite ? <ActionMenu label={words.moreActions} groups={actions} /> : null}
          <button ref={closeRef} type="button" className="pv-round pv-close" aria-label={words.close} title={words.close} onClick={onClose}>×</button>
        </div>
      </div>
      <h2 className="pv-title">{picture.article ?? picture.name}</h2>
      <p className="pv-caption">{picture.article ? `${picture.name} · ` : ""}{words.kind1[picture.kind]} · {sizeText(picture.sizeBytes)}{picture.createdBy ? ` · ${words.addedBy(picture.createdBy)}` : ""}</p>
      {editing ? (
        <EditField key={editing} label={editing === "name" ? words.name : words.article} value={editing === "name" ? picture.name : picture.article ?? ""}
          saveText={words.renameSave} cancelText={words.cancel} maxLength={editing === "name" ? PICTURE_NAME_MAX : PICTURE_ARTICLE_MAX}
          list={editing === "article" ? PICTURE_ARTICLES_LIST_ID : undefined} inputId={`pv-edit-${editing}`}
          onSave={(value) => (editing === "name" ? props.onRename(picture, value) : props.onSetArticle(picture, value))} onCancel={() => setEditing(null)} />
      ) : null}
      {tabs.length > 1 ? (
        <div className="pv-tabs" role="radiogroup" aria-label={words.filters}>
          {tabs.map(({ tab: option, count }) => (
            <button key={option} type="button" role="radio" aria-checked={tab === option} className={tab === option ? "is-on" : undefined} onClick={() => onTab(option)}>
              {words.kinds[option]} <span>{count}</span>
            </button>
          ))}
        </div>
      ) : null}
      <Colours colours={info.colours} />
      <ViewerGallery pictures={gallery} currentId={picture.id} layout={layout} onLayout={setLayout} onOpen={onOpen} />
      <button type="button" className="pv-btn pv-btn--wide" onClick={onFullScreen}>{words.fullScreen}</button>
    </aside>
  );
};
