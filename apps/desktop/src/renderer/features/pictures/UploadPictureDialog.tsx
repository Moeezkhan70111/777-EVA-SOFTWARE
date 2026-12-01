import React, { useRef, useState } from "react";
import { PICTURE_ARTICLE_MAX, PICTURE_KINDS, pictureArticleProblem, pictureProblem, type PictureKind } from "@erp/domain";
import { Modal } from "../../components/shared/Modal";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import type { Picture } from "../../types/desktopApi";
import { readChosenPicture, sizeText, type ChosenPicture } from "./imageFile";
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
  const input = useRef<HTMLInputElement>(null);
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
        <div className="pic-upload-drop">
          {chosen ? <img src={chosen.thumbDataUrl} alt="" /> : null}
          <input ref={input} id="picture-file" className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void choose(event.target.files?.[0])} />
          <button type="button" className="btn btn-secondary" onClick={() => input.current?.click()}>{chosen ? words.changeFile : words.chooseFile}</button>
          <span className="field-help">{chosen ? `${chosen.width} × ${chosen.height} · ${sizeText(chosen.sizeBytes)}` : words.fileHint}</span>
        </div>
        <div className="pic-upload-fields">
          <div className="form-field">
            <label htmlFor="picture-name">{words.name}</label>
            <input id="picture-name" className="form-input" value={name} maxLength={80} placeholder={words.namePlaceholder} autoComplete="off"
              onChange={(event) => setName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void upload(); }} />
          </div>
          <div className="form-field">
            <label htmlFor="picture-article">{words.articleOptional}</label>
            <input id="picture-article" className="form-input" value={article} maxLength={PICTURE_ARTICLE_MAX} placeholder={words.articlePlaceholder} autoComplete="off"
              list={PICTURE_ARTICLES_LIST_ID} aria-describedby="picture-article-hint" onChange={(event) => setArticle(event.target.value)} />
            <span id="picture-article-hint" className="field-help">{words.articleHint}</span>
          </div>
          <div className="form-field pic-thumb-field">
            <label className={thumbnail && canBeThumbnail ? "pic-kind-option is-on" : "pic-kind-option"}>
              <input type="checkbox" checked={thumbnail && canBeThumbnail} disabled={!canBeThumbnail} aria-describedby="picture-thumbnail-hint"
                onChange={(event) => setThumbnail(event.target.checked)} />
              {words.useAsThumbnail}
            </label>
            <span id="picture-thumbnail-hint" className="field-help">{canBeThumbnail ? words.thumbnailHint : words.thumbnailNeedsArticle}</span>
          </div>
          <fieldset className="pic-kind-pick">
            <legend>{words.kind}</legend>
            {PICTURE_KINDS.map((option) => (
              <label key={option} className={option === kind ? "pic-kind-option is-on" : "pic-kind-option"}>
                <input type="radio" name="picture-kind" value={option} checked={option === kind} onChange={() => setKind(option)} />
                {words.kind1[option]}
              </label>
            ))}
          </fieldset>
          {chosen && check ? <p className="field-help">⚠ {check}</p> : null}
          {problem ? <p className="error-message" role="alert">⚠ {problem}</p> : null}
        </div>
      </div>
    </Modal>
  );
};
