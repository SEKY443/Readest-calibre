import React from 'react';
import { useTranslation } from '@/hooks/useTranslation';
import { isCalibreDriveSupported } from '@/services/calibre/calibreDriveConnect';
import CalibreDriveForm from './integrations/CalibreDriveForm';

/** The only integration this build keeps: browsing a Calibre library in Google Drive. */
const IntegrationsPanel: React.FC = () => {
  const _ = useTranslation();

  return (
    <div className='my-4 w-full'>
      <div className='mb-6 px-4'>
        <h2 className='mb-1.5 text-lg font-semibold tracking-tight'>
          {_('Calibre on Google Drive')}
        </h2>
        <p className='text-base-content/70 leading-relaxed'>
          {_('Browse a Calibre library stored in your Google Drive and download books.')}
        </p>
      </div>
      {isCalibreDriveSupported() ? (
        <CalibreDriveForm />
      ) : (
        <p className='text-base-content/70 text-sm'>
          {_('Calibre on Google Drive is available in the Android and desktop apps.')}
        </p>
      )}
    </div>
  );
};

export default IntegrationsPanel;
