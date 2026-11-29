import { useEffect, useState } from "react";
import { useDesktopApi } from "../../hooks/useDesktopApi";

// The ERP's articles, offered when a picture's article is chosen (recognition over recall). Read once; an article not
// in the list can still be typed. An empty list is no failure: the box simply offers nothing.

export const usePictureArticles = (): string[] => {
  const api = useDesktopApi();
  const [articles, setArticles] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    void api.listPictureArticles().then(
      (reply) => { if (alive && reply.accepted) setArticles(reply.value); },
      () => undefined
    );
    return () => { alive = false; };
  }, [api]);
  return articles;
};

/** The article list for an <input list>, one id per page so two boxes can share it. */
export const PICTURE_ARTICLES_LIST_ID = "picture-articles";
