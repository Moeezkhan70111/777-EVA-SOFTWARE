import { useEffect, useState } from "react";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import type { PictureArticleInfo } from "../../types/desktopApi";

/** Product Master's group, colours and size prices of an article. */
export type ArticleInfo = PictureArticleInfo;

const NONE: ArticleInfo = { groupName: null, colours: [], prices: [] };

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
