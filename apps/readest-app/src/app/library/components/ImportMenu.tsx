import clsx from 'clsx';
import { LuBookMarked } from 'react-icons/lu';
import { IoFileTray } from 'react-icons/io5';
import { useTranslation } from '@/hooks/useTranslation';
import MenuItem from '@/components/MenuItem';
import Menu from '@/components/Menu';

export interface ImportMenuProps {
  menuClassName?: string;
  setIsDropdownOpen?: (open: boolean) => void;
  onImportBooksFromFiles: () => void;
  /** Absent where Calibre library is unavailable (web). */
  onImportFromCalibre?: () => void;
}

const ImportMenu: React.FC<ImportMenuProps> = ({
  menuClassName,
  setIsDropdownOpen,
  onImportBooksFromFiles,
  onImportFromCalibre,
}) => {
  const _ = useTranslation();

  const handleImportFromFiles = () => {
    onImportBooksFromFiles();
    setIsDropdownOpen?.(false);
  };

  const handleImportFromCalibre = () => {
    onImportFromCalibre?.();
    setIsDropdownOpen?.(false);
  };

  return (
    <Menu
      className={clsx(
        'dropdown-content bg-base-100 rounded-box relative! z-[1] mt-3 p-2 shadow-sm',
        menuClassName,
      )}
      onCancel={() => setIsDropdownOpen?.(false)}
    >
      <MenuItem
        label={_('From Local File')}
        Icon={<IoFileTray className='h-5 w-5' />}
        onClick={handleImportFromFiles}
      />
      {onImportFromCalibre && (
        <MenuItem
          label={_('From Calibre')}
          Icon={<LuBookMarked className='h-5 w-5' />}
          onClick={handleImportFromCalibre}
        />
      )}
    </Menu>
  );
};

export default ImportMenu;
