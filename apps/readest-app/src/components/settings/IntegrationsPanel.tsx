import React from 'react';
import { useTranslation } from '@/hooks/useTranslation';
import { isCalibreSupported } from '@/services/calibre/calibreDriveConnect';
import CalibreForm from './integrations/CalibreForm';

/** The only integration this build keeps: browsing a Calibre library in Google Drive. */
const IntegrationsPanel: React.FC = () => {
  const _ = useTranslation();

  return (
    <div className='my-4 w-full'>
      <div className='mb-6 px-4'>
        <h2 className='mb-1.5 text-lg font-semibold tracking-tight'>{_('Calibre library')}</h2>
        <p className='text-base-content/70 leading-relaxed'>
          {_('Browse a Calibre library on Google Drive or a WebDAV server and download books.')}
        </p>
      </div>
      {isCalibreSupported() ? (
        <CalibreForm />
      ) : (
        <p className='text-base-content/70 text-sm'>
          {_('Calibre library is available in the Android and desktop apps.')}
        </p>
      )}
    </div>
  );
};

export default IntegrationsPanel;
