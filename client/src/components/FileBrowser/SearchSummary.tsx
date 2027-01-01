import { _t, inject, useApiRoot } from '@silverstripe/admin';
import type { GalleryState } from '../../lib/galleryState';

type SearchSummaryProps = {
  state: GalleryState;
  /** The title of the folder that limits the search, `null` for no limit */
  limitTitle: string | null;
};

const describeDays = (from: string, to: string): string | null => {
  if (from !== '' && to !== '') {
    return inject(
      _t(
        'AssetAdmin.SEARCHRESULTSMESSAGEEDITEDBETWEEN',
        "last edited between '{lastEditedFrom}' and '{lastEditedTo}'",
      ),
      { lastEditedFrom: from, lastEditedTo: to },
    );
  }
  if (from !== '') {
    return inject(
      _t('AssetAdmin.SEARCHRESULTSMESSAGEEDITEDFROM', "last edited from '{lastEditedFrom}'"),
      { lastEditedFrom: from },
    );
  }
  return to === ''
    ? null
    : inject(_t('AssetAdmin.SEARCHRESULTSMESSAGEEDITEDTO', "last edited before '{lastEditedTo}'"), {
        lastEditedTo: to,
      });
};

const joinParts = (parts: string[]): string => {
  if (parts.length < 2) {
    return parts.join('');
  }
  const first = parts.slice(0, -1).join(`${_t('AssetAdmin.JOIN', ',')} `);
  return `${first} ${_t('AssetAdmin.JOINLAST', 'and')} ${parts[parts.length - 1]}`;
};

/** The line that names what a search holds */
const SearchSummary = ({ state, limitTitle }: SearchSummaryProps) => {
  const types = useApiRoot().modules.assets?.resources.files.filterOptions?.FileType ?? [];
  const typeTitle = types.find(({ value }) => value === state.type)?.title ?? state.type;
  // Each part is filled in on its own, so a text of the user is never read as a placeholder
  const parts = [
    state.q === ''
      ? null
      : inject(_t('AssetAdmin.SEARCHRESULTSMESSAGEKEYWORDS', "with keywords '{name}'"), {
          name: state.q,
        }),
    describeDays(state.from, state.to),
    state.type === ''
      ? null
      : inject(_t('AssetAdmin.SEARCHRESULTSMESSAGECATEGORY', "categorised as '{appCategory}'"), {
          appCategory: typeTitle.toLowerCase(),
        }),
    limitTitle === null
      ? null
      : inject(_t('AssetAdmin.SEARCHRESULTSMESSAGELIMIT', "limited to the folder '{folder}'"), {
          folder: limitTitle,
        }),
  ].filter((part) => part !== null);

  return (
    <p>
      {inject(_t('AssetAdmin.SEARCHRESULTSMESSAGE', 'Search results {parts}'), {
        parts: joinParts(parts),
      })}
    </p>
  );
};

export default SearchSummary;
