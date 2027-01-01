import { BrowserRouter, Routes, Route, Navigate } from 'react-router'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import CostingHub from './pages/costing/CostingHub'
import WeeklyPurchaseRates from './pages/costing/WeeklyPurchaseRates'
import SizeWiseCost from './pages/costing/SizeWiseCost'
import MaterialCycles from './pages/costing/MaterialCycles'
import CostSimulator from './pages/costing/CostSimulator'
import CostDoctor from './pages/costing/CostDoctor'
import AskAI from './pages/costing/AskAI'
import CostSettings from './pages/costing/CostSettings'
import AcidCycles from './pages/costing/AcidCycles'
import CostCompletenessCenter from './pages/costing/CostCompletenessCenter'
import UnmappedExpenses from './pages/costing/UnmappedExpenses'
import PricingCenter from './pages/costing/PricingCenter'
import ProtectedRoute from './components/ProtectedRoute'
import AdminRoute from './components/AdminRoute'
import ModuleRoute from './components/ModuleRoute'
import SuperAdminRoute from './components/SuperAdminRoute'
import Login from './pages/auth/Login'
import Register from './pages/auth/Register'
import Pending from './pages/auth/Pending'
import Dashboard from './pages/Dashboard'
import UserPanel from './pages/admin/UserPanel'
import EntrySelector from './pages/entry/EntrySelector'
import CashbookForm from './pages/entry/CashbookForm'
import CashbookList from './pages/entry/CashbookList'
import ProductionForm from './pages/entry/ProductionForm'
import ProductionEntryBatch from './pages/entry/ProductionEntryBatch'
import SmartSalesForm from './pages/entry/SmartSalesForm'
import SmartPurchaseForm from './pages/entry/SmartPurchaseForm'
import MaterialPurchaseMultiForm from './pages/entry/MaterialPurchaseMultiForm'
import BhattiForm from './pages/entry/BhattiForm'
import PhysicalCountForm from './pages/entry/PhysicalCountForm'
import ProductStock from './pages/stock/ProductStock'
import MaterialStock from './pages/stock/MaterialStock'
import ProductionLog from './pages/stock/ProductionLog'
import SupplierList from './pages/ledger/SupplierList'
import SupplierDetail from './pages/ledger/SupplierDetail'
import SupplierPrint from './pages/ledger/SupplierPrint'
import CustomerList from './pages/ledger/CustomerList'
import CustomerDetail from './pages/ledger/CustomerDetail'
import PendingRatesList from './pages/ledger/PendingRatesList'
import LoanList from './pages/ledger/LoanList'
import LoanDetail from './pages/ledger/LoanDetail'
import InvestorList from './pages/ledger/InvestorList'
import InvestorDetail from './pages/ledger/InvestorDetail'
import AssetRegister from './pages/reports/AssetRegister'
import PLReport from './pages/reports/PLReport'
import ProductionReport from './pages/reports/ProductionReport'
import PayrollReport from './pages/reports/PayrollReport'
import CashbookReport from './pages/entry/CashbookReport'
import MonthlyMeetingReport from './pages/reports/MonthlyMeetingReport'
import BooksClosedAdmin from './pages/admin/BooksClosedAdmin'
import PendingRatesAdmin from './pages/admin/PendingRatesAdmin'
import TransactionsAdmin from './pages/admin/TransactionsAdmin'
import LoanAdmin from './pages/admin/LoanAdmin'
import AssetAdmin from './pages/admin/AssetAdmin'
import AttendanceForm from './pages/entry/AttendanceForm'
import OutsideLabourForm from './pages/entry/OutsideLabourForm'
import TripForm from './pages/entry/TripForm'
import WorkerList from './pages/ledger/WorkerList'
import WorkerDetail from './pages/ledger/WorkerDetail'
import OutsideLabourList from './pages/ledger/OutsideLabourList'
import OutsideLabourDetail from './pages/ledger/OutsideLabourDetail'
import DriverList from './pages/ledger/DriverList'
import DriverDetail from './pages/ledger/DriverDetail'
import BhattiOwnerList from './pages/ledger/BhattiOwnerList'
import BhattiOwnerDetail from './pages/ledger/BhattiOwnerDetail'
import CategoryLedger from './pages/ledger/CategoryLedger'
import BackupExport from './pages/admin/BackupExport'
import BackupCenter from './pages/admin/BackupCenter'
import ImportWizard from './pages/admin/ImportWizard'
import MasterIndex from './pages/admin/master/MasterIndex'
import ProductMaster from './pages/admin/master/ProductMaster'
import MaterialMaster from './pages/admin/master/MaterialMaster'
import ExpenseMaster from './pages/admin/master/ExpenseMaster'
import PartyMaster from './pages/admin/master/PartyMaster'
import WorkerMaster from './pages/admin/master/WorkerMaster'
import AccountMaster from './pages/admin/master/AccountMaster'
import CostCenterMaster from './pages/admin/master/CostCenterMaster'
import OfflineScreen from './components/OfflineScreen'
import InstallPrompt from './components/InstallPrompt'
import HelpCenter from './pages/help/HelpCenter'
import ConsumptionStandards from './pages/admin/ConsumptionStandards'
import DocumentCenter from './pages/admin/DocumentCenter'
import SalesReturnForm from './pages/entry/SalesReturnForm'
import PurchaseReturnForm from './pages/entry/PurchaseReturnForm'
import ReturnsList from './pages/returns/ReturnsList'
import AuditLog from './pages/admin/AuditLog'
import ApprovalCenter from './pages/admin/ApprovalCenter'
import IntegrityCheck from './pages/admin/IntegrityCheck'
import VersionHistory from './pages/admin/VersionHistory'
import HelpDetail from './pages/help/HelpDetail'
import OrderList from './pages/orders/OrderList'
import OrderNew from './pages/orders/OrderNew'
import OrderDetail from './pages/orders/OrderDetail'
import OrderEdit from './pages/orders/OrderEdit'
import TaskList from './pages/tasks/TaskList'
import TaskCalendar from './pages/tasks/TaskCalendar'
import TaskNew from './pages/tasks/TaskNew'
import TaskDetail from './pages/tasks/TaskDetail'
import TaskEdit from './pages/tasks/TaskEdit'
import AdminTaskList from './pages/admin/tasks/AdminTaskList'
import DailyAttendance from './pages/entry/DailyAttendance'
import WageBill from './pages/payroll/WageBill'
import FinanceHub from './pages/finance/FinanceHub'
import FinanceInvestorList from './pages/finance/InvestorList'
import FinanceInvestorDetail from './pages/finance/InvestorDetail'
import FinanceInvestorForm from './pages/finance/InvestorForm'
import FinanceWeeklyBills from './pages/finance/WeeklyBillsScreen'
import FinanceLoanList from './pages/finance/LoanList'
import FinanceLoanDetail from './pages/finance/LoanDetail'
import FinanceLoanForm from './pages/finance/LoanForm'
import FactoryClosure from './pages/finance/FactoryClosure'
import ElectricityHub from './pages/electricity/ElectricityHub'
import NewReading from './pages/electricity/NewReading'
import ReadingHistory from './pages/electricity/ReadingHistory'
import TariffSettings from './pages/electricity/TariffSettings'
import MonthlyBills from './pages/electricity/MonthlyBills'
import CapacityStandards from './pages/electricity/CapacityStandards'

// Must be inside AuthProvider to call useAuth
function RootRedirect() {
  const { user, profile, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-blue-50">
        <div className="w-8 h-8 border-4 border-blue-700 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (!user) return <Navigate to="/login" replace />
  if (!profile || profile.status !== 'active') return <Navigate to="/pending" replace />
  return <Navigate to="/dashboard" replace />
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          {/* Public */}
          <Route path="/"         element={<RootRedirect />} />
          <Route path="/login"    element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/pending"  element={<Pending />} />

          {/* App */}
          <Route path="/dashboard"      element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
          <Route path="/entry" element={<ProtectedRoute><ModuleRoute modules={['cashbook','production','workers_payroll','outside_labour','trips','bhatti','stock']}><EntrySelector /></ModuleRoute></ProtectedRoute>} />
          <Route path="/entry/cashbook"          element={<ProtectedRoute><ModuleRoute modules="cashbook"><CashbookForm /></ModuleRoute></ProtectedRoute>} />
          <Route path="/entry/production"        element={<ProtectedRoute><ModuleRoute modules="production"><ProductionEntryBatch /></ModuleRoute></ProtectedRoute>} />
          <Route path="/entry/production-legacy" element={<ProtectedRoute><ModuleRoute modules="production"><ProductionForm /></ModuleRoute></ProtectedRoute>} />
          <Route path="/entry/purchase-multi"    element={<Navigate to="/entry/purchase" replace />} />
          <Route path="/entry/purchase"          element={<ProtectedRoute><ModuleRoute modules={['cashbook','suppliers']}><SmartPurchaseForm /></ModuleRoute></ProtectedRoute>} />
          <Route path="/entry/material-purchase-multi" element={<ProtectedRoute><ModuleRoute modules={['cashbook','stock']}><MaterialPurchaseMultiForm /></ModuleRoute></ProtectedRoute>} />
          <Route path="/entry/sale-multi"        element={<Navigate to="/entry/sales" replace />} />
          <Route path="/entry/sales"             element={<ProtectedRoute><ModuleRoute modules={['cashbook','customers']}><SmartSalesForm /></ModuleRoute></ProtectedRoute>} />
          <Route path="/entry/bhatti"            element={<ProtectedRoute><ModuleRoute modules="bhatti"><BhattiForm /></ModuleRoute></ProtectedRoute>} />
          <Route path="/entry/physical-count"    element={<ProtectedRoute><ModuleRoute modules="stock"><PhysicalCountForm /></ModuleRoute></ProtectedRoute>} />
          <Route path="/entry/attendance"        element={<ProtectedRoute><ModuleRoute modules="workers_payroll"><AttendanceForm /></ModuleRoute></ProtectedRoute>} />
          <Route path="/entry/daily-attendance"  element={<ProtectedRoute><ModuleRoute modules="workers_payroll"><DailyAttendance /></ModuleRoute></ProtectedRoute>} />
          <Route path="/entry/outside-labour"    element={<ProtectedRoute><ModuleRoute modules="outside_labour"><OutsideLabourForm /></ModuleRoute></ProtectedRoute>} />
          <Route path="/entry/trip"              element={<ProtectedRoute><ModuleRoute modules="trips"><TripForm /></ModuleRoute></ProtectedRoute>} />
          <Route path="/entry/sales-return"      element={<ProtectedRoute><ModuleRoute modules={['cashbook','customers']}><SalesReturnForm /></ModuleRoute></ProtectedRoute>} />
          <Route path="/entry/purchase-return"   element={<ProtectedRoute><ModuleRoute modules={['cashbook','suppliers']}><PurchaseReturnForm /></ModuleRoute></ProtectedRoute>} />
          <Route path="/returns"                 element={<ProtectedRoute><ModuleRoute modules={['cashbook','customers','suppliers']}><ReturnsList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/cashbook"         element={<ProtectedRoute><ModuleRoute modules="cashbook"><CashbookList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/cashbook-report"  element={<ProtectedRoute><ModuleRoute modules="cashbook"><CashbookReport /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/suppliers"        element={<ProtectedRoute><ModuleRoute modules="suppliers"><SupplierList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/supplier/:id"       element={<ProtectedRoute><ModuleRoute modules="suppliers"><SupplierDetail /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/supplier/:id/print" element={<ProtectedRoute><ModuleRoute modules="suppliers"><SupplierPrint /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/customers"        element={<ProtectedRoute><ModuleRoute modules="customers"><CustomerList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/customer/:id"     element={<ProtectedRoute><ModuleRoute modules="customers"><CustomerDetail /></ModuleRoute></ProtectedRoute>} />
          <Route path="/stock/pending-rates"     element={<ProtectedRoute><ModuleRoute modules="cashbook"><PendingRatesList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/loans"            element={<ProtectedRoute><ModuleRoute modules="loans"><LoanList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/loan/:id"         element={<ProtectedRoute><ModuleRoute modules="loans"><LoanDetail /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/investors"        element={<ProtectedRoute><ModuleRoute modules="loans"><InvestorList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/investor/:id"     element={<ProtectedRoute><ModuleRoute modules="loans"><InvestorDetail /></ModuleRoute></ProtectedRoute>} />
          <Route path="/stock/products"          element={<ProtectedRoute><ModuleRoute modules={['stock','production','bhatti']}><ProductStock /></ModuleRoute></ProtectedRoute>} />
          <Route path="/stock/materials"         element={<ProtectedRoute><ModuleRoute modules="stock"><MaterialStock /></ModuleRoute></ProtectedRoute>} />
          <Route path="/stock/production"        element={<ProtectedRoute><ModuleRoute modules={['production','stock']}><ProductionLog /></ModuleRoute></ProtectedRoute>} />
          <Route path="/reports/assets"          element={<ProtectedRoute><ModuleRoute modules="assets"><AssetRegister /></ModuleRoute></ProtectedRoute>} />
          <Route path="/reports/pl"              element={<ProtectedRoute><ModuleRoute modules="reports"><PLReport /></ModuleRoute></ProtectedRoute>} />
          <Route path="/reports/monthly-meeting" element={<ProtectedRoute><ModuleRoute modules={['reports','cashbook']}><MonthlyMeetingReport /></ModuleRoute></ProtectedRoute>} />
          <Route path="/reports/production"      element={<ProtectedRoute><ModuleRoute modules={['reports','production']}><ProductionReport /></ModuleRoute></ProtectedRoute>} />
          <Route path="/reports/payroll"         element={<ProtectedRoute><ModuleRoute modules={['reports','workers_payroll']}><PayrollReport /></ModuleRoute></ProtectedRoute>} />
          <Route path="/payroll/wage-bill"       element={<ProtectedRoute><ModuleRoute modules="workers_payroll"><WageBill /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/workers"          element={<ProtectedRoute><ModuleRoute modules="workers_payroll"><WorkerList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/worker/:id"       element={<ProtectedRoute><ModuleRoute modules="workers_payroll"><WorkerDetail /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/outside-labour"     element={<ProtectedRoute><ModuleRoute modules="outside_labour"><OutsideLabourList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/outside-labour/:id" element={<ProtectedRoute><ModuleRoute modules="outside_labour"><OutsideLabourDetail /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/drivers"          element={<ProtectedRoute><ModuleRoute modules="trips"><DriverList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/driver/:id"       element={<ProtectedRoute><ModuleRoute modules="trips"><DriverDetail /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/bhatti-owners"    element={<ProtectedRoute><ModuleRoute modules="bhatti"><BhattiOwnerList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/bhatti/:id"       element={<ProtectedRoute><ModuleRoute modules="bhatti"><BhattiOwnerDetail /></ModuleRoute></ProtectedRoute>} />
          <Route path="/ledger/category/:expenseItemId" element={<ProtectedRoute><ModuleRoute modules="cashbook"><CategoryLedger /></ModuleRoute></ProtectedRoute>} />

          {/* Admin */}
          <Route path="/admin/approvals"    element={<AdminRoute><ApprovalCenter /></AdminRoute>} />
          <Route path="/admin/loans"        element={<AdminRoute><LoanAdmin /></AdminRoute>} />
          <Route path="/admin/assets"       element={<AdminRoute><AssetAdmin /></AdminRoute>} />
          <Route path="/admin/users"        element={<AdminRoute><UserPanel /></AdminRoute>} />
          <Route path="/admin/transactions" element={<AdminRoute><TransactionsAdmin /></AdminRoute>} />
          <Route path="/admin/audit-log"    element={<AdminRoute><AuditLog /></AdminRoute>} />
          <Route path="/admin/integrity"    element={<AdminRoute><IntegrityCheck /></AdminRoute>} />
          <Route path="/admin/version"      element={<AdminRoute><VersionHistory /></AdminRoute>} />
          <Route path="/admin/books-closed"    element={<AdminRoute><BooksClosedAdmin /></AdminRoute>} />
          <Route path="/admin/pending-rates"  element={<AdminRoute><PendingRatesAdmin /></AdminRoute>} />
          <Route path="/admin/backup"        element={<AdminRoute><BackupExport /></AdminRoute>} />
          <Route path="/admin/backup-center" element={<AdminRoute><BackupCenter /></AdminRoute>} />
          <Route path="/admin/import"       element={<AdminRoute><ImportWizard /></AdminRoute>} />
          <Route path="/admin/master"             element={<AdminRoute><MasterIndex /></AdminRoute>} />
          <Route path="/admin/master/products"    element={<AdminRoute><ProductMaster /></AdminRoute>} />
          <Route path="/admin/master/materials"   element={<AdminRoute><MaterialMaster /></AdminRoute>} />
          <Route path="/admin/master/expenses"    element={<AdminRoute><ExpenseMaster /></AdminRoute>} />
          <Route path="/admin/master/parties"     element={<AdminRoute><PartyMaster /></AdminRoute>} />
          <Route path="/admin/master/workers"     element={<AdminRoute><WorkerMaster /></AdminRoute>} />
          <Route path="/admin/master/accounts"    element={<AdminRoute><AccountMaster /></AdminRoute>} />
          <Route path="/admin/master/cost-centers" element={<AdminRoute><CostCenterMaster /></AdminRoute>} />
          <Route path="/admin/consumption-standards" element={<AdminRoute><ConsumptionStandards /></AdminRoute>} />
          <Route path="/admin/documents"            element={<AdminRoute><DocumentCenter /></AdminRoute>} />

          <Route path="/orders"           element={<ProtectedRoute><ModuleRoute modules="customers"><OrderList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/orders/new"      element={<ProtectedRoute><ModuleRoute modules="customers"><OrderNew /></ModuleRoute></ProtectedRoute>} />
          <Route path="/orders/:id"      element={<ProtectedRoute><ModuleRoute modules="customers"><OrderDetail /></ModuleRoute></ProtectedRoute>} />
          <Route path="/orders/:id/edit" element={<ProtectedRoute><ModuleRoute modules="customers"><OrderEdit /></ModuleRoute></ProtectedRoute>} />

          <Route path="/tasks"              element={<ProtectedRoute><TaskList /></ProtectedRoute>} />
          <Route path="/tasks/calendar"     element={<ProtectedRoute><TaskCalendar /></ProtectedRoute>} />
          <Route path="/tasks/new"          element={<ProtectedRoute><TaskNew /></ProtectedRoute>} />
          <Route path="/tasks/:id/edit"     element={<ProtectedRoute><TaskEdit /></ProtectedRoute>} />
          <Route path="/tasks/:id"          element={<ProtectedRoute><TaskDetail /></ProtectedRoute>} />
          <Route path="/admin/tasks"        element={<AdminRoute><AdminTaskList /></AdminRoute>} />

          {/* Finance module */}
          <Route path="/finance"                   element={<ProtectedRoute><ModuleRoute modules="loans"><FinanceHub /></ModuleRoute></ProtectedRoute>} />
          <Route path="/finance/investors"         element={<ProtectedRoute><ModuleRoute modules="loans"><FinanceInvestorList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/finance/investor/new"      element={<ProtectedRoute><ModuleRoute modules="loans"><FinanceInvestorForm /></ModuleRoute></ProtectedRoute>} />
          <Route path="/finance/investor/:id"      element={<ProtectedRoute><ModuleRoute modules="loans"><FinanceInvestorDetail /></ModuleRoute></ProtectedRoute>} />
          <Route path="/finance/investor/:id/edit" element={<ProtectedRoute><ModuleRoute modules="loans"><FinanceInvestorForm /></ModuleRoute></ProtectedRoute>} />
          <Route path="/finance/weekly-bills"      element={<ProtectedRoute><ModuleRoute modules="loans"><FinanceWeeklyBills /></ModuleRoute></ProtectedRoute>} />
          <Route path="/finance/loans"             element={<ProtectedRoute><ModuleRoute modules="loans"><FinanceLoanList /></ModuleRoute></ProtectedRoute>} />
          <Route path="/finance/loan/new"          element={<ProtectedRoute><ModuleRoute modules="loans"><FinanceLoanForm /></ModuleRoute></ProtectedRoute>} />
          <Route path="/finance/loan/:id"          element={<ProtectedRoute><ModuleRoute modules="loans"><FinanceLoanDetail /></ModuleRoute></ProtectedRoute>} />
          <Route path="/finance/factory-closure"   element={<ProtectedRoute><ModuleRoute modules="loans"><FactoryClosure /></ModuleRoute></ProtectedRoute>} />

          {/* Costing module — AI Production Cost & Factory Intelligence */}
          <Route path="/costing"               element={<ProtectedRoute><CostingHub /></ProtectedRoute>} />
          <Route path="/costing/purchase-rates" element={<ProtectedRoute><WeeklyPurchaseRates /></ProtectedRoute>} />
          <Route path="/costing/size-wise"     element={<ProtectedRoute><SizeWiseCost /></ProtectedRoute>} />
          <Route path="/costing/material-cycles" element={<ProtectedRoute><MaterialCycles /></ProtectedRoute>} />
          <Route path="/costing/simulator"     element={<ProtectedRoute><CostSimulator /></ProtectedRoute>} />
          <Route path="/costing/doctor"        element={<ProtectedRoute><CostDoctor /></ProtectedRoute>} />
          <Route path="/costing/ask-ai"        element={<ProtectedRoute><AskAI /></ProtectedRoute>} />
          <Route path="/costing/settings"      element={<ProtectedRoute><SuperAdminRoute><CostSettings /></SuperAdminRoute></ProtectedRoute>} />
          <Route path="/costing/acid-cycles"    element={<ProtectedRoute><AcidCycles /></ProtectedRoute>} />
          <Route path="/costing/completeness"  element={<ProtectedRoute><CostCompletenessCenter /></ProtectedRoute>} />
          <Route path="/costing/unmapped"      element={<ProtectedRoute><UnmappedExpenses /></ProtectedRoute>} />
          <Route path="/costing/pricing"       element={<ProtectedRoute><PricingCenter /></ProtectedRoute>} />

          {/* Electricity module */}
          <Route path="/electricity"              element={<ProtectedRoute><ElectricityHub /></ProtectedRoute>} />
          <Route path="/electricity/new-reading"  element={<ProtectedRoute><NewReading /></ProtectedRoute>} />
          <Route path="/electricity/readings"     element={<ProtectedRoute><ReadingHistory /></ProtectedRoute>} />
          <Route path="/electricity/tariffs"      element={<ProtectedRoute><TariffSettings /></ProtectedRoute>} />
          <Route path="/electricity/bills"        element={<ProtectedRoute><MonthlyBills /></ProtectedRoute>} />
          <Route path="/electricity/capacity-standards" element={<ProtectedRoute><CapacityStandards /></ProtectedRoute>} />

          <Route path="/help"          element={<ProtectedRoute><SuperAdminRoute><HelpCenter /></SuperAdminRoute></ProtectedRoute>} />
          <Route path="/help/:topicId" element={<ProtectedRoute><SuperAdminRoute><HelpDetail /></SuperAdminRoute></ProtectedRoute>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <OfflineScreen />
        <InstallPrompt />
      </AuthProvider>
    </BrowserRouter>
  )
}
