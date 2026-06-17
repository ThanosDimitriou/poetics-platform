import { createBrowserRouter, Navigate } from 'react-router-dom';
import { App } from '@/app/App';
import { DevicePage } from '@/features/device-management/DevicePage';
import { PodControlPage } from '@/features/pod-control/PodControlPage';
import { SetupRequestsPage } from '@/features/setup-requests/SetupRequestsPage';
import { SettingsPage } from '@/features/settings/SettingsPage';

export const router = createBrowserRouter([
  {
    path: '/',
    element: <App />,
    children: [
      { index: true, element: <Navigate to="/pods" replace /> },
      { path: '/pods', element: <PodControlPage /> },
      { path: '/devices', element: <DevicePage /> },
      { path: '/setup-requests', element: <SetupRequestsPage /> },
      { path: '/settings', element: <SettingsPage /> }
    ]
  }
]);