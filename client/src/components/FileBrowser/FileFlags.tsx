import classnames from 'classnames';
import { _t } from '@silverstripe/admin';
import './FileFlags.css';

type FileFlagsProps = {
  file?: { hasRestrictedAccess: boolean; isTrackedFormUpload: boolean };
};

/** The icons of restricted access and of a form upload, each with its text */
const FileFlags = ({ file }: FileFlagsProps) => {
  if (!file?.hasRestrictedAccess && !file?.isTrackedFormUpload) {
    return null;
  }
  const flags: { icon: string; text: string }[] = [];
  if (file.hasRestrictedAccess) {
    flags.push({
      icon: 'font-icon-user-lock',
      text: _t('SilverStripe\\Admin\\FileStatusIcon.ACCESS_RESTRICTED', 'Restricted access'),
    });
  }
  if (file.isTrackedFormUpload) {
    flags.push(
      file.hasRestrictedAccess
        ? {
            icon: 'font-icon-address-card',
            text: _t(
              'SilverStripe\\Admin\\FileStatusIcon.TRACKED_FORM_UPLOAD_RESTRICTED',
              'Form submission',
            ),
          }
        : {
            icon: 'font-icon-address-card-warning',
            text: _t(
              'SilverStripe\\Admin\\FileStatusIcon.TRACKED_FORM_UPLOAD_UNRESTRICTED',
              'Form submission, unrestricted access',
            ),
          },
    );
  }

  return (
    <span className="file-flags">
      {flags.map(({ icon, text }) => (
        <span
          key={icon}
          className={classnames('file-flags__icon', icon)}
          role="img"
          aria-label={text}
          title={text}
        />
      ))}
    </span>
  );
};

export default FileFlags;
