import { Route, Routes } from 'react-router-dom'
import AuthProvider from './auth/AuthProvider.jsx'
import FoodPosterOnly from './components/FoodPosterOnly.jsx'
import HostOnly from './components/HostOnly.jsx'
import Navbar from './components/Navbar.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import EditEventPage from './pages/EditEventPage.jsx'
import EventDetailsPage from './pages/EventDetailsPage.jsx'
import HomePage from './pages/HomePage.jsx'
import LoginPage from './pages/LoginPage.jsx'
import MyEventsPage from './pages/MyEventsPage.jsx'
import NewEventPage from './pages/NewEventPage.jsx'
import NewFoodListingPage from './pages/NewFoodListingPage.jsx'
import NotFoundPage from './pages/NotFoundPage.jsx'
import RegisterPage from './pages/RegisterPage.jsx'
import InvitationPage from './pages/InvitationPage.jsx'
import VendorOnly from './components/VendorOnly.jsx'
import VendorDashboardPage from './pages/VendorDashboardPage.jsx'
import NewProviderPage from './pages/NewProviderPage.jsx'
import EditProviderPage from './pages/EditProviderPage.jsx'
import ProviderProfilePage from './pages/ProviderProfilePage.jsx'
import BusinessDocumentsPage from './pages/BusinessDocumentsPage.jsx'
import RoleOnly from './components/RoleOnly.jsx'
import AdminDashboardPage from './pages/AdminDashboardPage.jsx'
import AdminReviewPage from './pages/AdminReviewPage.jsx'
import CoordinatorProofPage from './pages/CoordinatorProofPage.jsx'
import VendorAvailabilityPage from './pages/VendorAvailabilityPage.jsx'

// Add each page here. Keep one file per page in src/pages/.
export default function App() {
  return (
    <AuthProvider>
      <div className="flex min-h-screen flex-col">
        <Navbar />
        <div className="flex-1">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/invite/:token" element={<InvitationPage />} />
            {/* After login the backend sends each role to /dashboard/<role>. */}
            <Route path="/dashboard/host" element={<HostOnly><MyEventsPage /></HostOnly>} />
            <Route path="/dashboard/vendor" element={<VendorOnly><VendorDashboardPage /></VendorOnly>} />
            <Route path="/dashboard/admin" element={<RoleOnly role="admin"><AdminDashboardPage /></RoleOnly>} />
            <Route path="/dashboard/:role" element={<DashboardPage />} />
            {/* Events (#9): hosts only. */}
            <Route path="/events/new" element={<HostOnly><NewEventPage /></HostOnly>} />
            <Route path="/events/:id" element={<HostOnly><EventDetailsPage /></HostOnly>} />
            <Route path="/events/:id/edit" element={<HostOnly><EditEventPage /></HostOnly>} />
            {/* Surplus food (#24): donors and hosts only. */}
            <Route path="/food/new" element={<FoodPosterOnly><NewFoodListingPage /></FoodPosterOnly>} />
            {/* Vendor profiles (#16): vendors edit their own; anyone views approved ones. */}
            <Route path="/vendor/profile/new" element={<VendorOnly><NewProviderPage /></VendorOnly>} />
            <Route path="/vendor/profile/edit" element={<VendorOnly><EditProviderPage /></VendorOnly>} />
            {/* Business documents (#19): private, the vendor's own. */}
            <Route path="/vendor/documents" element={<VendorOnly><BusinessDocumentsPage /></VendorOnly>} />
            <Route path="/vendor/availability" element={<VendorOnly><VendorAvailabilityPage /></VendorOnly>} />
            <Route path="/providers/:id" element={<ProviderProfilePage />} />
            {/* Verification (#20): admins review; coordinators upload their proof. */}
            <Route path="/admin/review/:id" element={<RoleOnly role="admin"><AdminReviewPage /></RoleOnly>} />
            <Route path="/coordinator/proof" element={<RoleOnly role="coordinator"><CoordinatorProofPage /></RoleOnly>} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </div>
      </div>
    </AuthProvider>
  )
}
