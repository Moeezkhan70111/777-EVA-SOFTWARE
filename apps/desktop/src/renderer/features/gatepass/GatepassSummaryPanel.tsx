import React from "react";
import { ColorSwatch } from "../../components/shared/ColorSwatch";
import { copy } from "../../config/copy";
import { ColourName } from "../colorTranslation/ColourName";
import { partyLine, type PartyFacts } from "../parties/PartyCard";
import { dozensText } from "./gatepassDraft";
import { articleSlug, type GatepassDraft } from "./gatepassDraft";

// The right-hand panel: the Gatepass as it will be created — party, every article with a
// quantity, the colours on it, article totals and the grand total. Reads the same draft as
// the cards, so it can never show a different number.
//
// THE ARTICLE IN TWO LINES (owner, 24 Dec 2026: "the article name got hidden, it turns into an ellipsis"): the article
// itself big on the first line, never cut; its group and size as two small tags under it, so the panel stays narrow.
// No picture here (owner, 24 Dec 2026): the cards on the left already show it.

interface GatepassSummaryPanelProps {
  party: PartyFacts | null;
  draft: GatepassDraft;
  /** Why Create is disabled, shown under the totals; null when the document is ready. */
  blocker: string | null;
  /** Create Gatepass, in the blue totals card under the figures (owner, 26 Dec 2026). */
  action?: React.ReactNode;
}

export const GatepassSummaryPanel: React.FC<GatepassSummaryPanelProps> = ({ party, draft, blocker, action }) => {
  const articles = draft.articles.filter((article) => article.total > 0);

  return (
    <aside className="card gp-card gp-summary" aria-labelledby="gp-summary-title" data-testid="gatepass-summary">
      <div className="gp-summary-head">
        <h2 className="gp-section-title" id="gp-summary-title">
          {copy.gatepass.summaryTitle}
        </h2>
        <span className="gp-summary-party" data-testid="gatepass-summary-party">
          {party ? partyLine(party) : copy.gatepass.noPartySelected}
        </span>
      </div>

      {/* Only this part scrolls; the heading and the totals stay in view. */}
      <div className="gp-summary-body">
        {articles.length === 0 ? (
          <p className="gp-summary-empty">{copy.gatepass.summaryEmpty}</p>
        ) : (
          <ul className="gp-summary-list">
            {articles.map((article) => (
              <li key={article.key} className="gp-summary-article" data-testid={`gatepass-summary-${articleSlug(article)}`}>
                {/* Two rows on one grid: the article with its size beside it and its total, then its group, from the same left edge. */}
                <div className="gp-summary-article-head">
                  <span className="gp-summary-article-line">
                    <span className="gp-summary-article-name">{article.article}</span>
                    <span className="gp-summary-tag gp-summary-tag--size">{article.size}</span>
                  </span>
                  <span className="gp-summary-article-total">
                    <span className="gp-party-meta">{copy.columns.total}</span> <strong>{dozensText(article.total)}</strong>
                  </span>
                  {article.groupName?.trim() ? (
                    <span className="gp-summary-article-tags"><span className="gp-summary-tag">{article.groupName.trim()}</span></span>
                  ) : null}
                </div>
                <ul className="gp-summary-colours">
                  {article.colours
                    .filter((colour) => (colour.check.value ?? 0) > 0)
                    .map((colour) => (
                      <li key={colour.productVariantId}>
                        <span className="gp-colour-name">
                          <ColorSwatch color={colour.colour} />
                          <ColourName colour={colour.colour} />
                        </span>
                        <span className="num">{dozensText(colour.check.value ?? 0)}</span>
                      </li>
                    ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="gp-summary-foot">
        <div>
          <span className="gp-summary-foot-label">{copy.gatepass.totalItems}</span>
          <span className="gp-summary-foot-meta" data-testid="gatepass-summary-counts">
            {copy.gatepass.articlesAndColors(draft.articleCount, draft.colourCount)}
          </span>
        </div>
        <div className="gp-summary-grand">
          <span className="gp-summary-foot-label">{copy.gatepass.grandTotalLabel}</span>
          <strong data-testid="gatepass-summary-total">{dozensText(draft.total)}</strong>
        </div>
        {action ? <div className="gp-summary-action">{action}</div> : null}
      </div>
      {blocker && (
        <p className="gp-summary-hint" data-testid="gatepass-blocker">
          {blocker}
        </p>
      )}
    </aside>
  );
};
