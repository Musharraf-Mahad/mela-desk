import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { CompanySettingsProvider } from './context/CompanySettingsContext';
import { AppRoutes } from './routes/AppRoutes';

export default function App() {
  return (
    <BrowserRouter>
      <CompanySettingsProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </CompanySettingsProvider>
    </BrowserRouter>
  );
}
