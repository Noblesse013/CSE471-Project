import { Route, Routes } from 'react-router-dom'
import AuthProvider from './auth/AuthProvider.jsx'
import HostOnly from './components/HostOnly.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import EditEventPage from './pages/EditEventPage.jsx'
import EventDetailsPage from './pages/EventDetailsPage.jsx'
import HomePage from './pages/HomePage.jsx'
import LoginPage from './pages/LoginPage.jsx'
import MyEventsPage from './pages/MyEventsPage.jsx'
import NewEventPage from './pages/NewEventPage.jsx'
import NotFoundPage from './pages/NotFoundPage.jsx'
import RegisterPage from './pages/RegisterPage.jsx'
import InvitationPage from './pages/InvitationPage.jsx'

// Add each page here. Keep one file per page in src/pages/.
export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/invite/:token" element={<InvitationPage />} />
        {/* After login the backend sends each role to /dashboard/<role>. */}
        <Route path="/dashboard/host" element={<HostOnly><MyEventsPage /></HostOnly>} />
        <Route path="/dashboard/:role" element={<DashboardPage />} />
        {/* Events (#9): hosts only. */}
        <Route path="/events/new" element={<HostOnly><NewEventPage /></HostOnly>} />
        <Route path="/events/:id" element={<HostOnly><EventDetailsPage /></HostOnly>} />
        <Route path="/events/:id/edit" element={<HostOnly><EditEventPage /></HostOnly>} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </AuthProvider>
  )
}
