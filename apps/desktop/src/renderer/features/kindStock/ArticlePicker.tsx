import React from "react";
import { SearchableCombobox, type SearchableComboboxOption } from "../../components/shared/SearchableCombobox";
import { copy } from "../../config/copy";
import { NAV_ICONS } from "../navigation/NavIcons";
import type { StockSheet } from "./stockSheet";
import { sheetTotalText } from "./stockSheetPrint";

// Dana Stock's article filter (owner, 17 Dec 2026): the shared searchable picker (R1), in Carton Stock's series look
// (.cs-series). Every article on the sheet, as it is headed there, says which kinds it holds and what it holds in all;
// "All articles" says the same for the whole store. The articles come from the data, never from the code.

const text = copy.kindStock;

const optionFor = (value: string, label: string, kinds: readonly string[], figure: string): SearchableComboboxOption => ({
  value,
  label,
  detail: kinds.join(" · "),
  badge: figure,
});

interface ArticlePickerProps {
  /** The whole store's sheet: the filter offers every article, whatever is picked. */
  sheet: StockSheet;
  value: string;
  onChange: (article: string) => void;
}

export const ArticlePicker: React.FC<ArticlePickerProps> = ({ sheet, value, onChange }) => {
  const showUnit = sheet.totals.length > 1;
  const options = [
    optionFor("", text.allArticles, sheet.kindTotals.map((kind) => kind.title), sheetTotalText(sheet.totals, showUnit)),
    ...sheet.sections.map((section) =>
      optionFor(section.banner, section.banner, section.tables.map((table) => table.title), sheetTotalText(section.totals, showUnit))
    ),
  ];
  return (
    <div className="cs-series">
      <SearchableCombobox
        ariaLabel={text.articleLabel}
        placeholder={text.allArticles}
        searchPlaceholder={text.articleSearch}
        emptyLabel={text.articleNone}
        icon={NAV_ICONS.dana}
        value={value}
        options={options}
        onChange={onChange}
      />
    </div>
  );
};
