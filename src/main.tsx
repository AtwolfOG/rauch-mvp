import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router'
import './index.css'
import Dashboard from './dashboard.tsx'
import Layout from './layout.tsx'
import Patients from './patients.tsx'
import Consultation from './consultation.tsx'
import Results from './results.tsx'
import Schedule from './schedule.tsx'
import Notification from './notification.tsx'
import Draft from './draft.tsx'
import { ConsultationProvider } from './lib/consultationContext.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConsultationProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Layout />}>
            <Route index element={<Dashboard />} />
            <Route path="/patients" element={<Patients />} />
            <Route path="/patients/consultation" element={<Consultation />} />
            <Route path="/results" element={<Results />} />
            <Route path="/drafts" element={<Draft />} />
            <Route path="/schedule" element={<Schedule />} />
            <Route path="/notifications" element={<Notification />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </ConsultationProvider>
  </StrictMode>,
)
