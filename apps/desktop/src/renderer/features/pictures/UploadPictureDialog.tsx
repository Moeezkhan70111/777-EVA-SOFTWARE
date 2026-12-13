import React, { useState } from "react";
import { PICTURE_ARTICLE_MAX, PICTURE_KINDS, pictureArticleProblem, pictureProblem, type PictureKind } from "@erp/domain";
import { Modal } from "../../components/shared/Modal";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import type { Picture } from "../../types/desktopApi";
import { readChosenPicture, type ChosenPicture } from "./imageFile";
import { PictureDropZone } from "./PictureDropZone";
import { PICTURE_ARTICLES_LIST_ID } from "./usePictureArticles";

// UPLOAD A PICTURE: choose the file (its preview shows at once), give it a name (the file's own name is offered), say
// what it is, Upload. The domain's one rule (pictureProblem) says what is wrong in words; the main process checks
// again, keeps the files and writes the record. With an article, it can be the article's thumbnail (owner, 2 Dec 2026):
// the cover of the article's card, shown nowhere else.

const words = copy.pictures;

interface UploadPictureDialogProps {
  /** The kind the page is showing: the likely answer (default effect). */
  initialKind: PictureKind;
  onClose: () => void;
  onUploaded: (picture: Picture) => void;
}

export const UploadPictureDialog: React.FC<UploadPictureDialogProps> = ({ initialKind, onClose, onUploaded }) => {
  const api = useDesktopApi();
  const [chosen, setChosen] = useState<ChosenPicture | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<PictureKind>(initialKind);
  const [article, setArticle] = useState("");
  const [thumbnail, setThumbnail] = useState(false);
  const canBeThumbnail = article.trim() !== "";
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const check = chosen ? pictureProblem({ name, kind, mimeType: chosen.mimeType, sizeBytes: chosen.sizeBytes }) ?? pictureArticleProblem(article) : null;

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    try {
      const picture = await readChosenPicture(file);
      setChosen(picture);
      if (!name.trim()) setName(picture.suggestedName);
    } catch {
      setProblem(words.unreadable);
    }
  };

  const upload = async () => {
    if (!chosen || check || busy) return;
    setBusy(true);
    setProblem(null);
    const reply = await api.addPicture({ name, kind, article, isThumbnail: thumbnail && canBeThumbnail, mimeType: chosen.mimeType, dataUrl: chosen.dataUrl, thumbDataUrl: chosen.thumbDataUrl, width: chosen.width, height: chosen.height })
      .catch(() => ({ accepted: false as const, reason: words.actionFailed }));
    setBusy(false);
    if (reply.accepted) onUploaded(reply.value);
    else setProblem(reply.reason);
  };

  const footer = (
    <button type="button" className="btn btn-primary" disabled={!chosen || Boolean(check) || busy} onClick={() => void upload()}>{busy ? words.saving : words.save}</button>
  );

  return (
    <Modal themed wide title={words.dialogTitle} subtitle={words.dialogSubtitle} onClose={onClose} footer={footer}>
      <div className="pic-upload">
        <PictureDropZone chosen={chosen} onChoose={(file) => void choose(file)} />
        <div className="pic-upload-fields">
          <div className="pic-field">
            <label className="pic-label" htmlFor="picture-name">{words.name}</label>
            <input id="picture-name" className="form-input" value={name} maxLength={80} placeholder={words.namePlaceholder} autoComplete="off"
              onChange={(event) => setName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void upload(); }} />
          </div>
          <div className="pic-field">
            <label className="pic-label" htmlFor="picture-article">{words.articleOptional}</label>
            <input id="picture-article" className="form-input" value={article} maxLength={PICTURE_ARTICLE_MAX} placeholder={words.articlePlaceholder} autoComplete="off"
              list={PICTURE_ARTICLES_LIST_ID} aria-describedby="picture-article-hint" onChange={(event) => setArticle(event.target.value)} />
            <span id="picture-article-hint" className="pic-hint">{words.articleHint}</span>
          </div>
          <fieldset className="pic-field pic-fieldset">
            <legend className="pic-label">{words.kind}</legend>
            <div className="pic-filters">
              {PICTURE_KINDS.map((option) => (
                <label key={option} className={option === kind ? "pic-filter is-on" : "pic-filter"}>
                  <input className="sr-only" type="radio" name="picture-kind" value={option} checked={option === kind} onChange={() => setKind(option)} />
                  {words.kind1[option]}
                </label>
              ))}
            </div>
          </fieldset>
          <div className={canBeThumbnail ? "pic-switch-row" : "pic-switch-row is-off"}>
            <label className="pic-switch">
              <input type="checkbox" checked={thumbnail && canBeThumbnail} disabled={!canBeThumbnail} aria-describedby="picture-thumbnail-hint"
                onChange={(event) => setThumbnail(event.target.checked)} />
              <span>{words.useAsThumbnail}</span>
            </label>
            <span id="picture-thumbnail-hint" className="pic-hint">{canBeThumbnail ? words.thumbnailHint : words.thumbnailNeedsArticle}</span>
          </div>
          {chosen && check ? <p className="pic-problem">⚠ {check}</p> : null}
          {problem ? <p className="pic-problem" role="alert">⚠ {problem}</p> : null}
        </div>
      </div>
    </Modal>
  );
};
