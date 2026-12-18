import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { RequirePortal, useSession } from './lib/auth';
import Candidate from './pages/candidate/Candidate';
import Assets from './pages/company/Assets';
import Audit from './pages/company/Audit';
import Payroll from './pages/company/Payroll';
import Email from './pages/company/Email';
import MyPayslips from './pages/shared/Payslips';
import AttendanceDay from './pages/company/AttendanceDay';
import Automations from './pages/company/Automations';
import CompanyHome from './pages/company/CompanyHome';
import Onboarding from './pages/company/Onboarding';
import OrgChart from './pages/company/OrgChart';
import EmployeeHome from './pages/employee/EmployeeHome';
import Leave from './pages/employee/Leave';
import MyAttendance from './pages/employee/MyAttendance';
import Joining from './pages/joining/Joining';
import Login from './pages/Login';
import { PlatformCosts, PlatformOrgs } from './pages/platform/Platform';
import { CareersJob, CareersList } from './pages/public/Careers';
import Landing from './pages/public/Landing';
import Assistant from './pages/shared/Assistant';
import CompanyCosts from './pages/shared/Costs';
import { HelpdeskQueue, HelpRedirect, MyHelp } from './pages/shared/Helpdesk';
import { JobPipeline, JobsList } from './pages/shared/Hiring';
import LeaveApprovals from './pages/shared/LeaveApprovals';
import People from './pages/shared/People';

function Portal({ portal }: { portal: string }) {
  return (
    <RequirePortal portal={portal}>
      <Layout portal={portal} />
    </RequirePortal>
  );
}

function CompanyHiring() {
  const { data: s } = useSession();
  return <JobsList base="/company/hiring" canCreate={s?.role === 'company_admin' || s?.role === 'hr'} />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/careers/:slug" element={<CareersList />} />
      <Route path="/careers/:slug/:jobId" element={<CareersJob />} />

      <Route path="/company" element={<Portal portal="/company" />}>
        <Route index element={<CompanyHome />} />
        <Route path="people" element={<People />} />
        <Route path="org-chart" element={<OrgChart />} />
        <Route path="attendance" element={<AttendanceDay />} />
        <Route path="leave" element={<LeaveApprovals />} />
        <Route path="hiring" element={<CompanyHiring />} />
        <Route path="hiring/:id" element={<JobPipeline base="/company/hiring" />} />
        <Route path="onboarding" element={<Onboarding />} />
        <Route path="assets" element={<Assets />} />
        <Route path="helpdesk" element={<HelpdeskQueue />} />
        <Route path="automations" element={<Automations />} />
        <Route path="payroll" element={<Payroll />} />
        <Route path="payslips" element={<MyPayslips />} />
        <Route path="costs" element={<CompanyCosts />} />
        <Route path="assistant" element={<Assistant />} />
        <Route path="email" element={<Email />} />
        <Route path="audit" element={<Audit />} />
      </Route>

      <Route path="/employee" element={<Portal portal="/employee" />}>
        <Route index element={<EmployeeHome />} />
        <Route path="approvals" element={<LeaveApprovals scope="team" />} />
        <Route path="team" element={<AttendanceDay scope="team" />} />
        <Route path="hiring" element={<JobsList base="/employee/hiring" />} />
        <Route path="hiring/:id" element={<JobPipeline base="/employee/hiring" />} />
        <Route path="leave" element={<Leave />} />
        <Route path="attendance" element={<MyAttendance />} />
        <Route path="directory" element={<People title="Directory" />} />
        <Route path="help" element={<MyHelp />} />
        <Route path="payslips" element={<MyPayslips />} />
        <Route path="assistant" element={<Assistant />} />
      </Route>

      <Route path="/joining" element={<Portal portal="/joining" />}>
        <Route index element={<Joining />} />
        <Route path="help" element={<MyHelp />} />
        <Route path="assistant" element={<Assistant />} />
      </Route>

      <Route path="/candidate" element={<Portal portal="/candidate" />}>
        <Route index element={<Candidate />} />
      </Route>

      <Route path="/platform" element={<Portal portal="/platform" />}>
        <Route index element={<PlatformOrgs />} />
        <Route path="costs" element={<PlatformCosts />} />
      </Route>

      <Route path="/help" element={<HelpRedirect />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
