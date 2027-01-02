import { _t, inject, sectionRoute, useDocumentTitle, useQueryClient } from '@silverstripe/admin';
import type { ApiRecord } from '@silverstripe/admin';
import { useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import {
  Link,
  useNavigate,
  useSearchParams,
  type NavigateOptions,
  type To,
} from 'react-router-dom';
import FileBrowser from '../components/FileBrowser/FileBrowser';
import { FOLDER_CLASS, isFolderMeta, type RenderFileLink } from '../components/FileBrowser/types';
import FilePanel from '../components/FilePanel/FilePanel';
import NewFolderPanel from '../components/FilePanel/NewFolderPanel';
import { buildFilePath, readFileRoute, type FileRoute } from '../lib/fileRoute';
import { isSearchOn, useUrlGalleryState } from '../lib/galleryState';
import { useCreatableTypes, useFile, getFileKey } from '../lib/useFile';
import { useFileBatchActions } from '../lib/useFileBatchActions';
import { useFileView } from '../lib/useFileView';
import { getFolderAddress, useUploadEnd, useUploads } from '../lib/uploadQueue';
import './FilesSection.css';

/** The props the shell passes to a section file (specs/admin-shell.md, "The menu") */
type FilesSectionProps = {
  section: { title: string };
  resources: unknown[];
  sectionPath: string;
  view: string | null;
  id: string | null;
  subPath: string[];
};

/** An address that is none of the section's */
const NotFound = ({ sectionTitle }: { sectionTitle: string }) => {
  useDocumentTitle(sectionTitle);
  return (
    <>
      <h1>{sectionTitle}</h1>
      <p>{_t('Admin.SHELL_NOT_FOUND', 'This page could not be found.')}</p>
    </>
  );
};

type FolderHeadingProps = { route: FileRoute; sectionTitle: string; isSearch: boolean };

/** The heading of the folder or the search, and the title of the document for the folder or the open record */
const FolderHeading = ({ route, sectionTitle, isSearch }: FolderHeadingProps) => {
  const { folderId, openId } = route;
  const isTopLevel = folderId === 0;
  const { data: folder, error } = useFile(isTopLevel ? null : folderId);
  const { data: openRecord } = useFile(openId);
  const title = openRecord?.meta.title ?? folder?.meta.title;
  useDocumentTitle(
    title === undefined
      ? sectionTitle
      : inject(_t('Admin.RECORD_TITLE', '{heading} - {resource}'), {
          heading: title,
          resource: sectionTitle,
        }),
  );

  // Data first, because a later read that fails must not replace the screen
  if (!isTopLevel && !folder) {
    // The gallery shows the message of the failure, or that it loads
    return error ? <h1>{sectionTitle}</h1> : null;
  }
  if (isSearch) {
    return <h1>{_t('AssetAdmin.SEARCHRESULTS', 'Search results')}</h1>;
  }
  return <h1>{folder ? folder.meta.title : sectionTitle}</h1>;
};

/** A link to a file keeps the query of the gallery, a link to another folder only its order and view */
const toLinkSearch = (searchParams: URLSearchParams, kind: 'folder' | 'file'): string => {
  const next = new URLSearchParams(searchParams);
  // Belongs to the form of the open panel
  next.delete('tab');
  if (kind === 'folder') {
    [...next.keys()]
      .filter((key) => key !== 'sort' && key !== 'view')
      .forEach((key) => next.delete(key));
  }
  const search = next.toString();
  return search === '' ? '' : `?${search}`;
};

// The router does not see `tab`, so to follow the link of the open record would count as leaving it
const stayOnForm = (event: MouseEvent) => {
  // A click that opens a new tab or window stays with the browser
  if (event.button === 0 && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) {
    event.preventDefault();
  }
};

/** The link to the form of a new folder, for a user who may create one in the folder on show */
const AddFolderLink = ({ folderId, to }: { folderId: number; to: To }) => {
  const { data: types } = useCreatableTypes(folderId);
  return types?.items.some(({ className }) => className === FOLDER_CLASS) ? (
    <Link className="btn btn-secondary" to={to}>
      {_t('AssetAdmin.ADD_NEW_FOLDER_BUTTON', 'Add new folder')}
    </Link>
  ) : null;
};

type FolderScreenProps = { route: FileRoute; section: { title: string }; sectionPath: string };

const FolderScreen = ({ route, section, sectionPath }: FolderScreenProps) => {
  const state = useUrlGalleryState();
  const [view, setView] = useFileView();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const isSearch = isSearchOn(state);
  const uploads = useUploads();
  const renderLink: RenderFileLink = (target, { className, children, label, isCurrent }) => {
    const to: FileRoute =
      target.kind === 'folder'
        ? { folderId: target.id, openId: null, isCreating: false }
        : { folderId: route.folderId, openId: target.id, isCreating: false };
    return (
      <Link
        className={className}
        aria-label={label}
        aria-current={isCurrent ? 'true' : undefined}
        onClick={target.kind === 'file' && target.id === route.openId ? stayOnForm : undefined}
        to={{
          pathname: buildFilePath(sectionRoute(sectionPath), to),
          search: toLinkSearch(searchParams, target.kind),
        }}
      >
        {children}
      </Link>
    );
  };

  const renderClose = (children: ReactNode) => (
    <Link
      to={{
        pathname: buildFilePath(sectionRoute(sectionPath), {
          ...route,
          openId: null,
          isCreating: false,
        }),
        search: toLinkSearch(searchParams, 'file'),
      }}
    >
      {children}
    </Link>
  );

  // A change of the address that the section makes itself, with the query a link there would have
  const goTo = (target: FileRoute, kind: 'folder' | 'file', options?: NavigateOptions) => {
    void navigate(
      {
        pathname: buildFilePath(sectionRoute(sectionPath), target),
        // Not the router's copy, which can be older than the click that started the change
        search: toLinkSearch(new URLSearchParams(window.location.search), kind),
      },
      options,
    );
  };

  const galleryRef = useRef<HTMLDivElement>(null);
  const leaveArchived = (record: ApiRecord) => {
    // Only a focus that goes with the panel moves, because the user can type beside it during the request
    const active = document.activeElement;
    if (active === document.body || active?.closest('.file-panel')) {
      galleryRef.current?.focus();
    }
    const isFolderOnShow = record.ID === route.folderId;
    goTo(
      {
        folderId: isFolderOnShow ? Number(record.ParentID ?? 0) : route.folderId,
        openId: null,
        isCreating: false,
      },
      isFolderOnShow ? 'folder' : 'file',
      { replace: true },
    );
  };

  const queryClient = useQueryClient();
  // Set after each commit, because what is open when a batch is answered decides, not what was
  const leaveRemoved = useRef<(removed: number[]) => void>(() => undefined);
  useLayoutEffect(() => {
    leaveRemoved.current = (removed) => {
      // The folders above a record and the record, from the top, as far as they were read
      const readChain = (id: number) => [
        ...(queryClient
          .getQueryData<ApiRecord>(getFileKey(id))
          ?.meta.ancestors?.map(({ ID }) => ID) ?? []),
        id,
      ];
      const isGone = (id: number) => removed.includes(id);
      const isOpenGone = route.openId !== null && readChain(route.openId).some(isGone);
      const chain = route.folderId === 0 ? [] : readChain(route.folderId);
      const lost = chain.findIndex(isGone);
      if (!isOpenGone && lost < 0) {
        return;
      }
      goTo(
        {
          folderId: lost < 0 ? route.folderId : (chain[lost - 1] ?? 0),
          openId: isOpenGone ? null : route.openId,
          isCreating: lost < 0 && route.isCreating,
        },
        lost < 0 ? 'file' : 'folder',
        // An archived record has nothing to save to, and a kept one keeps its form
        { replace: true, state: { skipsUnsavedGuard: true } },
      );
    };
    return () => {
      // The user left the section
      leaveRemoved.current = () => undefined;
    };
  });
  const bulkActions = useFileBatchActions({
    folderId: route.folderId,
    isSearching: isSearch,
    onChanged: (_name, answer) => leaveRemoved.current(answer.removed),
  });

  // An uploaded file takes the place of nothing else that the user is doing
  useUploadEnd((last) => {
    const isFree = route.openId === null && !route.isCreating && !isSearch;
    if (last && isFree && last.address === getFolderAddress(route.folderId)) {
      goTo({ folderId: route.folderId, openId: last.id, isCreating: false }, 'file');
    }
  });

  return (
    <>
      <FolderHeading route={route} sectionTitle={section.title} isSearch={isSearch} />
      <div className="files-section__panes">
        <div className="files-section__gallery" ref={galleryRef} tabIndex={-1}>
          <FileBrowser
            folderId={route.folderId}
            state={state}
            view={view}
            onChangeView={setView}
            openId={route.openId}
            renderLink={renderLink}
            uploads={uploads}
            bulkActions={bulkActions}
            toolbar={
              isSearch ? undefined : (
                <AddFolderLink
                  folderId={route.folderId}
                  to={{
                    pathname: buildFilePath(sectionRoute(sectionPath), {
                      folderId: route.folderId,
                      openId: null,
                      isCreating: true,
                    }),
                    search: toLinkSearch(searchParams, 'file'),
                  }}
                />
              )
            }
          />
        </div>
        {route.openId !== null && (
          <FilePanel
            // Another record starts a form of its own
            key={route.openId}
            id={route.openId}
            folderId={route.folderId}
            isSearching={isSearch}
            renderClose={renderClose}
            onArchived={leaveArchived}
            onMoved={(folderId) =>
              goTo({ folderId, openId: route.openId, isCreating: false }, 'folder', {
                replace: true,
              })
            }
          />
        )}
        {route.isCreating && (
          <NewFolderPanel
            folderId={route.folderId}
            renderClose={renderClose}
            // At once, so the sent form is not there to be saved a second time
            onCreated={(id) =>
              goTo({ folderId: id, openId: id, isCreating: false }, 'folder', { flushSync: true })
            }
          />
        )}
      </div>
    </>
  );
};

const FilesSection = ({ section, sectionPath, view, id, subPath }: FilesSectionProps) => {
  const route = readFileRoute(view, id, subPath);
  // The top level has no record, and the gallery and the heading share this read
  const { data: folder } = useFile(route?.folderId || null);
  const isNoFolder = folder ? !isFolderMeta(folder.meta) : false;
  return (
    <div className="files-section">
      {route === null || isNoFolder ? (
        <NotFound sectionTitle={section.title} />
      ) : (
        <FolderScreen route={route} section={section} sectionPath={sectionPath} />
      )}
    </div>
  );
};

export default FilesSection;
