import { AboutClinicTabs } from '@/components/clinic/AboutClinicTabs'

/** One of the "About my clinic" pages: tabs to the other two above the page. */
export default function AboutClinicSectionLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="mx-auto mb-4 w-full max-w-6xl">
        <AboutClinicTabs />
      </div>
      {children}
    </>
  )
}
