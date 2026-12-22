import React, { useState } from "react";
import { PICTURE_KIND, PICTURE_NAME_MAX, cleanPictureArticle, pictureArticleProblem, pictureProblem, type PictureKind } from "@erp/domain";
import { Modal } from "../../components/shared/Modal";
import { SearchableCombobox, type SearchableComboboxOption } from "../../components/shared/SearchableCombobox";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import type { Picture } from "../../types/desktopApi";
import { readChosenPicture, type ChosenPicture } from "./imageFile";
import { PictureDropZone } from "./PictureDropZone";
import { addRateCopy, type RateCopyOutcome } from "./ratePicture";
import { PICTURE_ICONS } from "./PictureIcons";

// UPLOAD A PICTURE: choose the file (its preview shows at once), say which article and what it is, Upload. There is no
// name field (owner, 16 Dec 2026): the name is the article and what the picture is — SK6_THUMBNAIL, SK6_COLORS,
// SK6_POSTER — with _2, _3 … when the article already has one, so each priced copy ("… RATE") stays tied to its own
// picture. A picture of no article keeps its file's own name. Any picture can be renamed later from the viewer.
// "With rate" is not offered: the price comes from the Product List, drawn on a Colors picture's copy for you. The domain's one rule (pictureProblem) says what is wrong in words; the main process checks
// again, keeps the files and writes the record. With an article, it can be the article's thumbnail (owner, 2 Dec 2026):
// the cover of the article's card, shown nowhere else.
//
// A Colors picture with an article gets a priced copy, kept under With rate (ratePicture.ts, owner 14 Dec 2026).

const words = copy.pictures;

interface UploadPictureDialogProps {
  /** The ERP's articles: the article is chosen from these, and must be (owner, 22 Dec 2026). */
  articles: readonly string[];
  /** The kind the page is showing: the likely answer (default effect). */
  initialKind: PictureKind;
  onClose: () => void;
  /** rateCopy: what became of a Colors picture's priced copy; null when the picture is not one. */
  onUploaded: (picture: Picture, rateCopy: RateCopyOutcome | null) => void;
}

/** What a picture is, as its name says it (owner, 16 Dec 2026). */
const NAME_PART: Record<"THUMBNAIL" | PictureKind, string> = {
  THUMBNAIL: "THUMBNAIL",
  [PICTURE_KIND.WITHOUT_RATE]: "COLORS",
  [PICTURE_KIND.POSTER]: "POSTER",
  [PICTURE_KIND.WITH_RATE]: "RATE",
};

/** The kinds a person uploads: Colors and Poster. A priced copy is made, never uploaded. */
const UPLOAD_KINDS: readonly PictureKind[] = [PICTURE_KIND.WITHOUT_RATE, PICTURE_KIND.POSTER];

/** ARTICLE_KIND, or the file's own name for a picture of no article. */
const baseName = (chosen: ChosenPicture, article: string, isThumbnail: boolean, kind: PictureKind): string => {
  const shown = cleanPictureArticle(article);
  const name = shown ? `${shown}_${NAME_PART[isThumbnail ? "THUMBNAIL" : kind]}` : chosen.suggestedName.trim() || words.defaultName;
  return name.slice(0, PICTURE_NAME_MAX).trim();
};

/** The base name, or with _2, _3 … when a picture already has it. If the list cannot be read, the base name. */
const freeName = async (api: ReturnType<typeof useDesktopApi>, base: string): Promise<string> => {
  const listed = await api.listPictures({ search: base }).catch(() => null);
  if (!listed || !listed.accepted) return base;
  const taken = new Set(listed.value.map((picture) => picture.name.toUpperCase()));
  let name = base;
  for (let n = 2; taken.has(name.toUpperCase()); n += 1) name = `${base}_${n}`;
  return name;
};

/** What the picture is, and what a Colors picture's priced copy needs. Not asked of a thumbnail. */
const KindChoice: React.FC<{ kind: PictureKind; makesRateCopy: boolean; onChange: (kind: PictureKind) => void }> = ({ kind, makesRateCopy, onChange }) => (
  <>
    <fieldset className="pic-field pic-fieldset">
      <legend className="pic-label">{words.kind}</legend>
      <div className="pic-filters">
        {UPLOAD_KINDS.map((option) => (
          <label key={option} className={option === kind ? "pic-filter is-on" : "pic-filter"}>
            <input className="sr-only" type="radio" name="picture-kind" value={option} checked={option === kind} onChange={() => onChange(option)} />
            {words.kind1[option]}
          </label>
        ))}
      </div>
    </fieldset>
    {kind === PICTURE_KIND.WITHOUT_RATE && !makesRateCopy ? <p className="pic-hint">{words.rateCopyNeedsArticle}</p> : null}
  </>
);

/** The article menu's rows: the article, with the tag icon of the Pictures icon family. */
const articleOptions = (articles: readonly string[]): SearchableComboboxOption[] =>
  articles.map((article) => ({ value: article, label: article, icon: PICTURE_ICONS.article }));

/** The article to choose, from the ERP's list. Required: Upload waits for it, and the hint says so. */
const ArticleField: React.FC<{ articles: readonly string[]; article: string; hint: string; onChange: (article: string) => void }> = ({ articles, article, hint, onChange }) => (
  <div className="pic-field">
    <label className="pic-label" htmlFor="picture-article">
      {words.article}<span className="pic-required" aria-hidden="true"> *</span><span className="sr-only">{words.required}</span>
    </label>
    <SearchableCombobox id="picture-article" value={article} options={articleOptions(articles)} placeholder={words.articleChoose} dropdown menu required
      ariaLabel={words.article} emptyLabel={words.noArticles} onChange={onChange} />
    {hint ? <span id="picture-article-hint" className={article ? "pic-hint" : "pic-hint pic-hint--needed"}>{hint}</span> : null}
  </div>
);

export const UploadPictureDialog: React.FC<UploadPictureDialogProps> = ({ articles, initialKind, onClose, onUploaded }) => {
  const api = useDesktopApi();
  const [chosen, setChosen] = useState<ChosenPicture | null>(null);
  const [kind, setKind] = useState<PictureKind>(UPLOAD_KINDS.includes(initialKind) ? initialKind : PICTURE_KIND.WITHOUT_RATE);
  const [article, setArticle] = useState("");
  const [thumbnail, setThumbnail] = useState(false);
  const canBeThumbnail = article.trim() !== "";
  const isThumbnail = thumbnail && canBeThumbnail;
  // A thumbnail is only the cover of its article's card, so it is not asked what it is (owner, 14 Dec 2026): it is kept
  // as a picture of the article's colours, and gets no priced copy.
  const savedKind: PictureKind = isThumbnail ? PICTURE_KIND.WITHOUT_RATE : kind;
  const makesRateCopy = !isThumbnail && kind === PICTURE_KIND.WITHOUT_RATE && canBeThumbnail;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const name = chosen ? baseName(chosen, article, isThumbnail, savedKind) : "";
  const check = chosen ? pictureProblem({ name, kind: savedKind, mimeType: chosen.mimeType, sizeBytes: chosen.sizeBytes }) ?? pictureArticleProblem(article) : null;
  // Required (owner, 22 Dec 2026): no picture goes in without its article.
  const missingArticle = article.trim() === "";
  // Only what the person needs now (owner, 22 Dec 2026: the explanations went): what is missing, or the name it gets.
  const articleHint = missingArticle ? words.articleNeeded : chosen ? words.savedAs(name) : "";

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    try {
      const picture = await readChosenPicture(file);
      setChosen(picture);
    } catch {
      setProblem(words.unreadable);
    }
  };

  const upload = async () => {
    if (!chosen || check || missingArticle || busy) return;
    setBusy(true);
    setProblem(null);
    const kept = await freeName(api, name);
    const reply = await api.addPicture({ name: kept, kind: savedKind, article, isThumbnail, mimeType: chosen.mimeType, dataUrl: chosen.dataUrl, thumbDataUrl: chosen.thumbDataUrl, width: chosen.width, height: chosen.height })
      .catch(() => ({ accepted: false as const, reason: words.actionFailed }));
    if (!reply.accepted) {
      setBusy(false);
      setProblem(reply.reason);
      return;
    }
    const rateCopy = makesRateCopy ? await addRateCopy(api, { name: kept, article, dataUrl: chosen.dataUrl }) : null;
    setBusy(false);
    onUploaded(reply.value, rateCopy);
  };

  const footer = (
    <button type="button" className="btn btn-primary" disabled={!chosen || Boolean(check) || missingArticle || busy} onClick={() => void upload()}>{busy ? words.saving : words.save}</button>
  );

  return (
    <Modal themed wide title={words.dialogTitle} onClose={onClose} footer={footer}>
      <div className="pic-upload">
        <PictureDropZone chosen={chosen} onChoose={(file) => void choose(file)} />
        <div className="pic-upload-fields">
          <ArticleField articles={articles} article={article} hint={articleHint} onChange={setArticle} />
          <div className={canBeThumbnail ? "pic-switch-row" : "pic-switch-row is-off"}>
            <label className="pic-switch">
              <input type="checkbox" checked={isThumbnail} disabled={!canBeThumbnail} aria-describedby={canBeThumbnail ? undefined : "picture-thumbnail-hint"}
                onChange={(event) => setThumbnail(event.target.checked)} />
              <span>{words.useAsThumbnail}</span>
            </label>
            {canBeThumbnail ? null : <span id="picture-thumbnail-hint" className="pic-hint">{words.thumbnailNeedsArticle}</span>}
          </div>
          {isThumbnail ? null : <KindChoice kind={kind} makesRateCopy={makesRateCopy} onChange={setKind} />}
          {chosen && check ? <p className="pic-problem">⚠ {check}</p> : null}
          {problem ? <p className="pic-problem" role="alert">⚠ {problem}</p> : null}
        </div>
      </div>
    </Modal>
  );
};
