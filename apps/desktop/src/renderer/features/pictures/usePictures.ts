import { useCallback, useEffect, useRef, useState } from "react";
import { copy } from "../../config/copy";
import { useDataChanged } from "../../hooks/useDataChanged";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { DATA_KIND } from "../../../shared/dataChange";
import type { Picture, PictureKind } from "../../types/desktopApi";

// The pictures the page shows: read for the search and the kind chosen, again whenever they change, and again when a
// picture is added, renamed or removed here or arrives from another computer (DATA_KIND.PICTURES).

const CHANGES = [DATA_KIND.PICTURES];

export interface PicturesState {
  /** null until the first answer. */
  readonly rows: Picture[] | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly reload: () => void;
}

export const usePictures = (search: string, kind: PictureKind | null): PicturesState => {
  const api = useDesktopApi();
  const [rows, setRows] = useState<Picture[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(0);

  const reload = useCallback(() => {
    const ask = ++asked.current;
    setLoading(true);
    void api.listPictures({ search, kind }).then(
      (reply) => {
        if (ask !== asked.current) return;
        setLoading(false);
        if (reply.accepted) { setRows(reply.value); setError(null); } else setError(reply.reason);
      },
      () => { if (ask === asked.current) { setLoading(false); setError(copy.pictures.failed); } }
    );
  }, [api, search, kind]);

  useEffect(() => { reload(); }, [reload]);
  useDataChanged(CHANGES, () => reload());

  return { rows, loading, error, reload };
};

/** One picture's thumbnail or full file, fetched when shown; null while it is still on its way to this computer. */
/** enabled false: nothing is read yet (a gallery thumbnail scrolled out of sight). */
/**
 * The file belongs to the picture it was read for: while another picture's is still showing, this one answers null, so a
 * screen that moves from one picture to the next never takes the last one's file for the new one (owner, 14 Dec 2026: the
 * Colors picture showed the With rate picture, because its background cut-out was made from the previous file).
 */
export const usePictureImage = (id: string, size: "thumb" | "full", enabled = true): { src: string | null; loaded: boolean } => {
  const api = useDesktopApi();
  const [state, setState] = useState<{ id: string; src: string | null; loaded: boolean }>({ id, src: null, loaded: false });
  const [round, setRound] = useState(0);
  useDataChanged(CHANGES, () => setRound((value) => value + 1));
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    // A re-read of the same picture keeps its file in view until the new answer comes.
    setState((current) => (current.id === id ? { ...current, loaded: current.src !== null } : { id, src: null, loaded: false }));
    void api.getPictureImage(id, size).then(
      (reply) => { if (alive) setState({ id, src: reply.accepted ? reply.value : null, loaded: true }); },
      () => { if (alive) setState({ id, src: null, loaded: true }); }
    );
    return () => { alive = false; };
  }, [api, id, size, round, enabled]);
  return state.id === id ? { src: state.src, loaded: state.loaded } : { src: null, loaded: false };
};
