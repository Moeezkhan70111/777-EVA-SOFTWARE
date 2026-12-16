import React, { useRef } from "react";
import { ConfirmDialog } from "../../components/shared/ConfirmDialog";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useNotifications } from "../../state/NotificationsContext";
import type { Picture } from "../../types/desktopApi";

// THE VIEWER'S TWO REMOVALS (owner, 16 Dec 2026), confirmed in the app's own dialog, never the browser's:
//   Remove image     the open picture only.
//   Delete article   every picture of its article: colours, posters, thumbnail and rate copies.
// Either marks the pictures removed on every computer; their records are kept, as every record's history is.

const words = copy.pictures;

export type PictureRemoval =
  | { kind: "image"; picture: Picture }
  | { kind: "article"; article: string; pictures: readonly Picture[] };

interface RemovePicturesDialogProps {
  removal: PictureRemoval;
  /** done: the pictures were removed; false: the person changed their mind. */
  onClose: (done: boolean) => void;
}

export const RemovePicturesDialog: React.FC<RemovePicturesDialogProps> = ({ removal, onClose }) => {
  const api = useDesktopApi();
  const { push } = useNotifications();
  const pictures = removal.kind === "image" ? [removal.picture] : removal.pictures;
  // A ref, not a variable: the success notice re-renders this component before the dialog closes.
  const done = useRef(false);

  const removeAll = async (): Promise<string | null> => {
    let removed = 0;
    let reason: string | null = null;
    for (const picture of pictures) {
      const reply = await api.removePicture(picture.id).catch(() => ({ accepted: false as const, reason: words.actionFailed }));
      if (reply.accepted) removed += 1;
      else reason = reply.reason;
    }
    if (removed === pictures.length) {
      done.current = true;
      const title = removal.kind === "image" ? words.removedTitle(removal.picture.name) : words.articleDeletedTitle(removal.article, removed);
      push("success", title, "");
      return null;
    }
    return removal.kind === "image" ? reason ?? words.actionFailed : words.articleDeletePartly(removed, pictures.length);
  };

  return removal.kind === "image" ? (
    <ConfirmDialog
      title={words.confirmRemoveTitle}
      facts={[{ label: words.factPicture, value: removal.picture.name }]}
      explain={words.confirmRemoveExplain}
      confirmLabel={words.remove}
      onConfirm={removeAll}
      onClose={() => onClose(done.current)}
    />
  ) : (
    <ConfirmDialog
      title={words.confirmDeleteTitle(removal.article)}
      facts={[
        { label: words.factArticle, value: removal.article },
        { label: words.factPictures, value: String(pictures.length) },
      ]}
      explain={words.confirmDeleteExplain}
      confirmLabel={words.deleteConfirm}
      onConfirm={removeAll}
      onClose={() => onClose(done.current)}
    />
  );
};
