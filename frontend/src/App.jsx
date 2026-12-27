import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import AuthProvider from './auth/AuthProvider.jsx'
import FoodPosterOnly from './components/FoodPosterOnly.jsx'
import FoodRequesterOnly from './components/FoodRequesterOnly.jsx'
import HostOnly from './components/HostOnly.jsx'
import Navbar from './components/Navbar.jsx'
import BottomTabs from './components/BottomTabs.jsx'
import FestiveBackdrop from './components/FestiveBackdrop.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import EditEventPage from './pages/EditEventPage.jsx'
import EditFoodRequestPage from './pages/EditFoodRequestPage.jsx'
import EventDetailsPage from './pages/EventDetailsPage.jsx'
import EventReportPage from './pages/EventReportPage.jsx'
import ConsolidatedReportPage from './pages/ConsolidatedReportPage.jsx'
import FoodRequestDetailsPage from './pages/FoodRequestDetailsPage.jsx'
import GuestListPage from './pages/GuestListPage.jsx'
import HomePage from './pages/HomePage.jsx'
import LoginPage from './pages/LoginPage.jsx'
import MyEventsPage from './pages/MyEventsPage.jsx'
import MyFoodListingsPage from './pages/MyFoodListingsPage.jsx'
import EditFoodListingPage from './pages/EditFoodListingPage.jsx'
import NewEventPage from './pages/NewEventPage.jsx'
import NewFoodListingPage from './pages/NewFoodListingPage.jsx'
import NewFoodRequestPage from './pages/NewFoodRequestPage.jsx'
import NotFoundPage from './pages/NotFoundPage.jsx'
import RegisterPage from './pages/RegisterPage.jsx'
import PlansPage from './pages/PlansPage.jsx'
import InvitationEditorPage from './pages/InvitationEditorPage.jsx'
import InvitationPage from './pages/InvitationPage.jsx'
import VendorOnly from './components/VendorOnly.jsx'
import VendorDashboardPage from './pages/VendorDashboardPage.jsx'
import NewProviderPage from './pages/NewProviderPage.jsx'
import EditProviderPage from './pages/EditProviderPage.jsx'
import ProviderProfilePage from './pages/ProviderProfilePage.jsx'
import VendorsPage from './pages/VendorsPage.jsx'
import ProviderSearchPage from './pages/ProviderSearchPage.jsx'
import MyPackagesPage from './pages/MyPackagesPage.jsx'
import PackageEditorPage from './pages/PackageEditorPage.jsx'
import BusinessDocumentsPage from './pages/BusinessDocumentsPage.jsx'
import RoleOnly from './components/RoleOnly.jsx'
import HistoryOnly from './components/HistoryOnly.jsx'
import AdminDashboardPage from './pages/AdminDashboardPage.jsx'
import AdminReviewPage from './pages/AdminReviewPage.jsx'
import OutcomeRequestsPage from './pages/OutcomeRequestsPage.jsx'
import CollectorDashboardPage from './pages/CollectorDashboardPage.jsx'
import DonorImpactPage from './pages/DonorImpactPage.jsx'
import CollectorSetupPage from './pages/CollectorSetupPage.jsx'
import CoordinatorProofPage from './pages/CoordinatorProofPage.jsx'
import VendorAvailabilityPage from './pages/VendorAvailabilityPage.jsx'
import TelegramSettingsPage from './pages/TelegramSettingsPage.jsx'
import ProfilePage from './pages/ProfilePage.jsx'
import PickupDashboardPage from './pages/PickupDashboardPage.jsx'
import PickupTrackingPage from './pages/PickupTrackingPage.jsx'
import PaymentResultPage from './pages/PaymentResultPage.jsx'
import FoodHistoryPage from './pages/FoodHistoryPage.jsx'
import FoodOutcomePage from './pages/FoodOutcomePage.jsx'
import HostQuotationsPage from './pages/HostQuotationsPage.jsx'
import RequestQuotationPage from './pages/RequestQuotationPage.jsx'
import VendorQuotationsPage from './pages/VendorQuotationsPage.jsx'
import HostBookingsPage from './pages/HostBookingsPage.jsx'
import BookingDetailsPage from './pages/BookingDetailsPage.jsx'
import VendorBookingsPage from './pages/VendorBookingsPage.jsx'

// Add each page here. Keep one file per page in src/pages/.
export default function App() {
  // A new key on each page change replays the short fade-in (see .page-enter in index.css).
  const { pathname } = useLocation()
  return (
    <AuthProvider>
      <FestiveBackdrop />
      <div className="flex min-h-screen flex-col">
        <Navbar />
        <div key={pathname} className="page-enter flex-1">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            {/* Plans overview (#70): where the Upgrade links go until #80 builds the purchase pages. */}
            <Route path="/plans" element={<PlansPage />} />
            <Route path="/invite/:token" element={<InvitationPage />} />
            {/* The shared checkout's result pages (#78). The page itself asks for login if needed. */}
            <Route path="/payment/success" element={<PaymentResultPage result="success" />} />
            <Route path="/payment/failed" element={<PaymentResultPage result="failed" />} />
            <Route path="/payment/cancelled" element={<PaymentResultPage result="cancelled" />} />
            {/* Collector accounts (#82): the one-time password setup link a coordinator sends. */}
            <Route path="/collector/setup/:token" element={<CollectorSetupPage />} />
            {/* After login the backend sends each role to /dashboard/<role>. */}
            <Route path="/dashboard/host" element={<HostOnly><MyEventsPage /></HostOnly>} />
            <Route path="/dashboard/vendor" element={<VendorOnly><VendorDashboardPage /></VendorOnly>} />
            <Route path="/dashboard/collector" element={<RoleOnly role="collector"><CollectorDashboardPage /></RoleOnly>} />
            <Route path="/dashboard/admin" element={<RoleOnly role="admin"><AdminDashboardPage /></RoleOnly>} />
            <Route path="/dashboard/:role" element={<DashboardPage />} />
            {/* Events (#9): hosts only. */}
            <Route path="/events/new" element={<HostOnly><NewEventPage /></HostOnly>} />
            <Route path="/events/:id" element={<HostOnly><EventDetailsPage /></HostOnly>} />
            <Route path="/events/:id/edit" element={<HostOnly><EditEventPage /></HostOnly>} />
        <Route path="/events/:id/invitation" element={<HostOnly><InvitationEditorPage /></HostOnly>} />
        <Route path="/events/:id/guests" element={<HostOnly><GuestListPage /></HostOnly>} />
            <Route path="/events/:id/report" element={<HostOnly><EventReportPage /></HostOnly>} />
            <Route path="/reports" element={<HostOnly><ConsolidatedReportPage /></HostOnly>} />
            {/* Surplus food (#24): donors and hosts only. */}
            <Route path="/food/new" element={<FoodPosterOnly><NewFoodListingPage /></FoodPosterOnly>} />
            {/* Vendor profiles (#16): vendors edit their own; anyone views approved ones. */}
            <Route path="/vendor/profile/new" element={<VendorOnly><NewProviderPage /></VendorOnly>} />
            <Route path="/vendor/profile/edit" element={<VendorOnly><EditProviderPage /></VendorOnly>} />
            {/* Business documents (#19): private, the vendor's own. */}
            <Route path="/vendor/documents" element={<VendorOnly><BusinessDocumentsPage /></VendorOnly>} />
            <Route path="/vendor/availability" element={<VendorOnly><VendorAvailabilityPage /></VendorOnly>} />
            <Route path="/vendors" element={<VendorsPage />} />
            {/* Provider search for an event (#98): hosts only. */}
            <Route path="/vendors/search" element={<HostOnly><ProviderSearchPage /></HostOnly>} />
            {/* A vendor's profile: /vendors/<slug>. /providers/<id> is the older address; it still
                opens and moves to the readable one. */}
            <Route path="/vendors/:id" element={<ProviderProfilePage />} />
            <Route path="/providers/:id" element={<ProviderProfilePage />} />
            {/* Packages (#17): vendors manage their own. */}
            <Route path="/vendor/packages" element={<VendorOnly><MyPackagesPage /></VendorOnly>} />
            <Route path="/vendor/packages/new" element={<VendorOnly><PackageEditorPage /></VendorOnly>} />
            <Route path="/vendor/packages/:packageId/edit" element={<VendorOnly><PackageEditorPage /></VendorOnly>} />
            {/* Provider quotations (#101) */}
            <Route path="/quotations" element={<HostOnly><HostQuotationsPage /></HostOnly>} />
            <Route path="/quotations/new" element={<HostOnly><RequestQuotationPage /></HostOnly>} />
            <Route path="/vendor/quotations" element={<VendorOnly><VendorQuotationsPage /></VendorOnly>} />
            {/* Bookings (#101): hosts and vendors see their own; the server answers 404 for anyone else's. */}
            <Route path="/bookings" element={<HostOnly><HostBookingsPage /></HostOnly>} />
            <Route path="/bookings/:id" element={<RoleOnly><BookingDetailsPage /></RoleOnly>} />
            <Route path="/vendor/bookings" element={<VendorOnly><VendorBookingsPage /></VendorOnly>} />
            {/* Verification (#20): admins review; coordinators upload their proof. */}
            <Route path="/admin/review/:id" element={<RoleOnly role="admin"><AdminReviewPage /></RoleOnly>} />
            {/* Outcome requests (#99, Round 6): admins review corrections and destination changes. */}
            <Route path="/admin/outcome-requests" element={<RoleOnly role="admin"><OutcomeRequestsPage /></RoleOnly>} />
            <Route path="/coordinator/proof" element={<RoleOnly role="coordinator"><CoordinatorProofPage /></RoleOnly>} />
            <Route path="/food/mine" element={<FoodPosterOnly><MyFoodListingsPage /></FoodPosterOnly>} />
            <Route path="/food/:id/edit" element={<FoodPosterOnly><EditFoodListingPage /></FoodPosterOnly>} />
            {/* Food requests (#26): approved coordinators only. */}
            {/* An approved coordinator's dashboard IS their requests list (DashboardPage), so the old address redirects there. */}
            <Route path="/food/requests" element={<Navigate to="/dashboard/coordinator" replace />} />
            <Route path="/food/requests/new" element={<FoodRequesterOnly><NewFoodRequestPage /></FoodRequesterOnly>} />
            <Route path="/food/requests/:id" element={<FoodRequesterOnly><FoodRequestDetailsPage /></FoodRequesterOnly>} />
            <Route path="/food/requests/:id/edit" element={<FoodRequesterOnly><EditFoodRequestPage /></FoodRequesterOnly>} />
            {/* Food history (#99, Round 5): the API scopes it by role. The old donor address redirects. */}
            <Route path="/history" element={<HistoryOnly><FoodHistoryPage /></HistoryOnly>} />
            <Route path="/history/:pickupId" element={<HistoryOnly><FoodOutcomePage /></HistoryOnly>} />
            <Route path="/donor/history" element={<Navigate to="/history" replace />} />
            <Route path="/donor/impact" element={<RoleOnly role="donor"><DonorImpactPage /></RoleOnly>} />
            <Route path="/profile" element={<RoleOnly><ProfilePage /></RoleOnly>} />
            <Route path="/settings" element={<Navigate to="/settings/telegram" replace />} />
            <Route path="/settings/telegram" element={<RoleOnly><TelegramSettingsPage /></RoleOnly>} />
            <Route path="/pickups" element={<FoodRequesterOnly><PickupDashboardPage /></FoodRequesterOnly>} />
            <Route path="/pickups/:id" element={<FoodRequesterOnly><PickupTrackingPage /></FoodRequesterOnly>} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </div>
        <BottomTabs />
      </div>
    </AuthProvider>
  )
}
