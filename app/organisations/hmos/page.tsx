import type { Metadata } from "next";
import HmoPage from "@/components/organisations/HmoPage";
import { OrganizationSchema, ServiceSchema } from "@/components/seo/StructuredData";
import { pageMetadata } from "@/lib/seo/utils";

export const metadata: Metadata = pageMetadata({
  title: "Rehabify Care for HMOs: Rehabilitation Your Members Can Start Today",
  description:
    "Partner with Rehabify: verified member links, a video-guided physiotherapy check built on clinician-approved rules, licensed physiotherapists when needed, and live outcomes for your scheme.",
  path: "/organisations/hmos",
});

export default function HmosRoute() {
  return (
    <>
      <OrganizationSchema />
      <ServiceSchema
        name="Rehabify Care for HMOs"
        description="Video-guided, rules-based rehabilitation for HMO members in Nigeria, with escalation to licensed physiotherapists and urgent care."
        serviceType="Digital rehabilitation"
      />
      <HmoPage />
    </>
  );
}
