import { useEffect, useState } from "react";
import { useDesktopApi } from "../../hooks/useDesktopApi";

export interface ArticleInfo {
  /** The article's product group in Product Master, e.g. EVA SLIPPERS; null when it has none. */
  groupName: string | null;
  /** The article's live colours in Product Master. */
  colours: string[];
}

const NONE: ArticleInfo = { groupName: null, colours: [] };

/** Product Master's group and colours of an article, for the picture viewer's panel. A picture of no article has none. */
export const useArticleInfo = (article: string | null): ArticleInfo => {
  const api = useDesktopApi();
  const [info, setInfo] = useState<ArticleInfo>(NONE);
  useEffect(() => {
    let alive = true;
    setInfo(NONE);
    if (article) void api.getPictureArticleInfo(article).then((reply) => { if (alive && reply.accepted) setInfo(reply.value); }, () => undefined);
    return () => { alive = false; };
  }, [api, article]);
  return info;
};
