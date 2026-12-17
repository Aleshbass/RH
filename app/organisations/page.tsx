import type { Metadata } from "next";
import OrganisationsPage from "@/components/organisations/OrganisationsPage";
import { OrganizationSchema, ServiceSchema } from "@/components/seo/StructuredData";
import { pageMetadata } from "@/lib/seo/utils";

export const metadata: Metadata = pageMetadata({
  title: "Rehabify Care for Organisations: Digital Rehabilitation for Your Members",
  description:
    "Give the people you look after a guided physiotherapy check on their own phone, then the right care: a home programme, a licensed physiotherapist or urgent help. For HMOs, hospitals, employers and more.",
  path: "/organisations",
});

export default function OrganisationsRoute() {
  return (
    <>
      <OrganizationSchema />
      <ServiceSchema
        name="Rehabify Care for organisations"
        description="A video-guided, rules-based rehabilitation pathway with licensed physiotherapists, for HMOs and other organisations in Nigeria."
        serviceType="Digital rehabilitation"
      />
      <OrganisationsPage />
    </>
  );
}
