import React from "react";
import { ColorSwatch } from "../../components/shared/ColorSwatch";
import { copy } from "../../config/copy";
import type { Picture } from "../../types/desktopApi";
import { colourCounts, tabCounts, type ViewerFilter } from "./viewerFilters";

// The viewer panel's two filters (owner's gallery brief, 2 Dec 2026; 14 Dec 2026): All and each kind the article has
// (With rate, Colors, Posters) as one segmented control, and the article's colours from Product Master as named chips
// with All colours first. A colour no picture is named with is shown but cannot be chosen. Every swatch is named (title and accessible name) and the chosen colour is written in the
// heading, so colour is never the only cue (R18).

const words = copy.pictures;

interface FilterProps {
  gallery: readonly Picture[];
  filter: ViewerFilter;
  onFilter: (filter: ViewerFilter) => void;
}

export const KindTabs: React.FC<FilterProps> = ({ gallery, filter, onFilter }) => (
  <div className="pv-tabs" role="radiogroup" aria-label={words.filters}>
    {tabCounts(gallery, filter.colour).filter(({ tab, count }) => tab === "ALL" || count > 0 || filter.tab === tab).map(({ tab, count }) => (
      <button key={tab} type="button" role="radio" aria-checked={filter.tab === tab} className={filter.tab === tab ? "is-on" : undefined}
        disabled={count === 0 && filter.tab !== tab} onClick={() => onFilter({ ...filter, tab })}>
        {words.kinds[tab]} <span>{count}</span>
      </button>
    ))}
  </div>
);

export const ColourSwatches: React.FC<FilterProps & { colours: readonly string[] }> = ({ gallery, filter, colours, onFilter }) => {
  if (colours.length === 0) return null;
  const choose = (colour: string | null) => onFilter({ ...filter, colour });
  return (
    <section className="pv-colours" aria-label={words.colours}>
      <h3>{words.colours}{filter.colour ? <span className="pv-colours-on">{filter.colour}</span> : null}</h3>
      <div className="pv-swatches" role="radiogroup" aria-label={words.colours}>
        <button type="button" role="radio" aria-checked={filter.colour === null} className="pv-all-colours" onClick={() => choose(null)}>
          {words.allColours}
        </button>
        {colourCounts(gallery, filter.tab, colours).map(({ colour, count }) => (
          <button key={colour} type="button" role="radio" aria-checked={filter.colour === colour} className="pv-colour-chip"
            aria-label={count > 0 ? words.colourOption(colour, count) : words.colourNone(colour)} title={count > 0 ? words.colourOption(colour, count) : words.colourNone(colour)}
            disabled={count === 0} onClick={() => choose(colour)}>
            <ColorSwatch color={colour} className="pv-swatch" />
            <span aria-hidden="true">{colour}</span>
          </button>
        ))}
      </div>
    </section>
  );
};
