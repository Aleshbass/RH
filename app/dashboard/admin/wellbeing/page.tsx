'use client'

import { Suspense } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AdminPage, PageHeader, tabsListClass } from '@/components/admin/ui'
import { OverviewTab } from '@/components/wellbeing/OverviewTab'
import { PeopleTab } from '@/components/wellbeing/PeopleTab'
import { CampaignsTab } from '@/components/wellbeing/CampaignsTab'
import { SegmentsTab } from '@/components/wellbeing/SegmentsTab'
import { ContentTab } from '@/components/wellbeing/ContentTab'
import { ProgrammesTab } from '@/components/wellbeing/ProgrammesTab'
import { ScreeningTab } from '@/components/wellbeing/ScreeningTab'
import { SettingsTab } from '@/components/wellbeing/SettingsTab'

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'people', label: 'People' },
  { id: 'campaigns', label: 'Campaigns' },
  { id: 'segments', label: 'Segments' },
  { id: 'content', label: 'Content library' },
  { id: 'programmes', label: 'Programmes & challenges' },
  { id: 'screening', label: 'Screening questions' },
  { id: 'settings', label: 'Settings' },
] as const

type Tab = (typeof TABS)[number]['id']

/**
 * Admin › Joy Wellbeing (convex/wellbeing.ts, convex/wellbeingAdmin.ts): everyday preventive-health
 * support on WhatsApp for people who came to Rehabify directly. Clinic and independent physio
 * patients never get it. Every health message needs a clinician's sign-off before Joy sends it.
 */
function WellbeingAdmin() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const asked = searchParams?.get('tab')
  const tab: Tab = TABS.some((t) => t.id === asked) ? (asked as Tab) : 'overview'
  const setTab = (next: Tab) => {
    const params = new URLSearchParams(searchParams?.toString())
    params.set('tab', next)
    router.replace(`${pathname}?${params.toString()}`, { scroll: false })
  }

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Patients"
        title="Joy Wellbeing"
        description="Everyday health tips, check-ins, weather alerts and short programmes on WhatsApp for people who came to Rehabify directly. Clinic and independent physio patients never get it."
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="space-y-4">
        <TabsList className={tabsListClass}>
          {TABS.map((t) => (
            <TabsTrigger key={t.id} value={t.id}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="overview" className="mt-0">
          <OverviewTab onOpenSettings={() => setTab('settings')} />
        </TabsContent>
        <TabsContent value="people" className="mt-0">
          <PeopleTab />
        </TabsContent>
        <TabsContent value="campaigns" className="mt-0">
          <CampaignsTab />
        </TabsContent>
        <TabsContent value="segments" className="mt-0">
          <SegmentsTab />
        </TabsContent>
        <TabsContent value="content" className="mt-0">
          <ContentTab />
        </TabsContent>
        <TabsContent value="programmes" className="mt-0">
          <ProgrammesTab />
        </TabsContent>
        <TabsContent value="screening" className="mt-0">
          <ScreeningTab />
        </TabsContent>
        <TabsContent value="settings" className="mt-0">
          <SettingsTab />
        </TabsContent>
      </Tabs>
    </AdminPage>
  )
}

export default function AdminWellbeingPage() {
  return (
    <Suspense fallback={null}>
      <WellbeingAdmin />
    </Suspense>
  )
}
