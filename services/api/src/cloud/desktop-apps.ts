// Only operator-controlled literals may become shell commands in cloud-init.
export const desktopApps = {
  'libreoffice-writer': {
    name: 'LibreOffice Writer', command: '/usr/bin/libreoffice --writer --norestore --nologo',
    description: 'Draft documents in a temporary Ubuntu workspace.',
  },
  'libreoffice-calc': {
    name: 'LibreOffice Calc', command: '/usr/bin/libreoffice --calc --norestore --nologo',
    description: 'Build spreadsheets and charts in a temporary Ubuntu workspace.',
  },
  'libreoffice-impress': {
    name: 'LibreOffice Impress', command: '/usr/bin/libreoffice --impress --norestore --nologo',
    description: 'Create presentations in a temporary Ubuntu workspace.',
  },
  'libreoffice-draw': {
    name: 'LibreOffice Draw', command: '/usr/bin/libreoffice --draw --norestore --nologo',
    description: 'Sketch diagrams in a temporary Ubuntu workspace.',
  },
  gimp: {
    name: 'GIMP', command: '/usr/bin/gimp',
    description: 'Edit images in a temporary Ubuntu workspace.',
  },
  krita: {
    name: 'Krita', command: '/usr/bin/krita',
    description: 'Paint and illustrate in a temporary Ubuntu workspace.',
  },
} as const;

export type DesktopProfile = keyof typeof desktopApps;
export type ApplicationProfile = DesktopProfile | 'web-browser';

export function isDesktopProfile(value: unknown): value is DesktopProfile {
  return typeof value === 'string' && Object.hasOwn(desktopApps, value);
}
