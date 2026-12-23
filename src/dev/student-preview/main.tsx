import React from 'react';
import { createRoot } from 'react-dom/client';
import { StudentDashboard } from '../../student/learning';

if (import.meta.env.DEV && location.hostname === '127.0.0.1') {
  const root = createRoot(document.getElementById('root')!);
  root.render(<StudentDashboard/>);
  import.meta.hot?.dispose(() => root.unmount());
}
